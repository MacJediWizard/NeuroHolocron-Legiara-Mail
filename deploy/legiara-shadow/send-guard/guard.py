"""Shadow-mode stand-in for the API's SMTP server: nothing it accepts leaves the host.

Accepts recipients only at the configured agent domains and files one copy per recipient
straight into the catch-all INBOX over IMAP, stamped with Delivered-To as a real delivery
would be. Any other recipient gets 550, so a send to the outside fails loudly at the API.
It accepts any SMTP login because it has nothing to protect: it can only deliver inward.
"""

import asyncio
import imaplib
import logging
import os
import ssl
import time

from aiosmtpd.controller import Controller
from aiosmtpd.smtp import SMTP, AuthResult

DOMAINS = {
    d.strip().lower()
    for d in (os.environ["DOMAIN"] + "," + os.environ.get("EXTRA_DOMAINS", "")).split(",")
    if d.strip()
}
IMAP_HOST = os.environ["IMAP_HOST"]
IMAP_PORT = int(os.environ["IMAP_PORT"])
IMAP_TLS = os.environ.get("IMAP_TLS", "true") == "true"
IMAP_VERIFY = os.environ.get("IMAP_TLS_REJECT_UNAUTHORIZED", "true") == "true"
IMAP_USER = os.environ["IMAP_USER"]
IMAP_PASS = os.environ["IMAP_PASS"]
MAX_BYTES = 10 * 1024 * 1024
MAX_SESSIONS = 4
MAX_RECIPIENTS = 50

log = logging.getLogger("send-guard")


def imap_append(copies: list[bytes]) -> None:
    context = ssl.create_default_context()
    if not IMAP_VERIFY:
        context.check_hostname = False
        context.verify_mode = ssl.CERT_NONE
    if IMAP_TLS:
        client = imaplib.IMAP4_SSL(IMAP_HOST, IMAP_PORT, ssl_context=context, timeout=30)
    else:
        client = imaplib.IMAP4(IMAP_HOST, IMAP_PORT, timeout=30)
        client.starttls(ssl_context=context)
    try:
        client.login(IMAP_USER, IMAP_PASS)
        for copy in copies:
            status, _ = client.append("INBOX", None, imaplib.Time2Internaldate(time.time()), copy)
            if status != "OK":
                raise imaplib.IMAP4.error(f"APPEND answered {status}")
    finally:
        try:
            client.logout()
        except (OSError, imaplib.IMAP4.error):
            pass


class Handler:
    async def handle_RCPT(self, server, session, envelope, address, rcpt_options):
        if address.rsplit("@", 1)[-1].lower() not in DOMAINS:
            log.warning("blocked a send to an outside domain")
            return "550 5.7.1 Shadow mode: only agent addresses can receive mail"
        if len(envelope.rcpt_tos) >= MAX_RECIPIENTS:
            return "452 4.5.3 Too many recipients"
        envelope.rcpt_tos.append(address)
        return "250 OK"

    async def handle_DATA(self, server, session, envelope):
        body = envelope.original_content
        copies = [f"Delivered-To: {r.lower()}\r\n".encode() + body for r in envelope.rcpt_tos]
        try:
            await asyncio.to_thread(imap_append, copies)
        except (OSError, imaplib.IMAP4.error) as error:
            log.warning("IMAP append failed: %s", error)
            return "451 4.3.0 Try again later"
        log.info("filed %d internal copy(ies)", len(copies))
        return "250 OK"


def accept_any_login(server, session, envelope, mechanism, auth_data):
    return AuthResult(success=True)


class LimitedSMTP(SMTP):
    active = 0

    def connection_made(self, transport):
        if LimitedSMTP.active >= MAX_SESSIONS:
            transport.write(b"421 4.3.2 Too busy, try again later\r\n")
            transport.close()
            return
        LimitedSMTP.active += 1
        self._counted = True
        super().connection_made(transport)

    def connection_lost(self, error):
        if getattr(self, "_counted", False):
            LimitedSMTP.active -= 1
            self._counted = False
            super().connection_lost(error)


class LimitedController(Controller):
    def factory(self):
        return LimitedSMTP(self.handler, **self.SMTP_kwargs)


async def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    logging.getLogger("mail.log").setLevel(logging.WARNING)
    controller = LimitedController(
        Handler(),
        hostname="0.0.0.0",
        port=2525,
        data_size_limit=MAX_BYTES,
        decode_data=False,
        authenticator=accept_any_login,
        auth_require_tls=False,
    )
    controller.start()
    log.info("shadow mode: delivering only to %s", ", ".join(sorted(DOMAINS)))
    await asyncio.Event().wait()


if __name__ == "__main__":
    asyncio.run(main())
