# Shadow-mode deploy (receive and internal only)

Runs the API-only stack against an existing Mailcow server so that agents get addresses, read
inbound mail and hand tasks to each other, while nothing can be sent off the host.

Two independent locks:

1. **This overlay.** `compose.shadow.yaml` pins the API's SMTP to `send-guard`, whatever `.env`
   says, and turns off the archive BCC, webhooks and forwarding. The guard accepts recipients only
   at `DOMAIN`/`EXTRA_DOMAINS`, files each copy straight into the catch-all INBOX over IMAP with a
   `Delivered-To` stamp, and answers `550` for anything else. A send to the outside fails at the
   API instead of leaving.
2. **Mailcow.** The catch-all mailbox has SMTP access switched off, so its password cannot send
   even if it ends up somewhere else.

Use a domain that is only for agents, never a cold-sending domain.

## 1. DNS for the agent domain

```text
agents.example.com.        MX   10 mail.example.com.
agents.example.com.        TXT  "v=spf1 -all"
_dmarc.agents.example.com. TXT  "v=DMARC1; p=reject"
```

`-all` and `p=reject` say nothing sends as this domain, so spoofed mail claiming to be an agent is
rejected elsewhere. Add no DKIM key for it.

## 2. Mailcow

1. **Mail Setup → Domains**: add `agents.example.com`.
2. **Mailboxes**: add `catchall@agents.example.com` with a long random password.
3. Edit that mailbox. Under allowed protocols, keep **IMAP** and switch off **SMTP**, **POP3** and
   **Sieve**.
4. **Aliases**: add `@agents.example.com`, with goto `catchall@agents.example.com`.

## 3. Configure and start

```bash
git clone https://github.com/macjediwizard/neuroholocron-legiara-mail /opt/legiara-mail
cd /opt/legiara-mail
cp .env.api-only.example .env && chmod 600 .env
```

In `.env`, set:

```env
DOMAIN=agents.example.com
API_KEYS=<openssl rand -hex 32>
TASK_SIGNING_SECRET=<openssl rand -hex 32>
IMAP_HOST=mail.example.com
IMAP_PORT=993
IMAP_TLS=true
IMAP_TLS_REJECT_UNAUTHORIZED=true
IMAP_USER=catchall@agents.example.com
IMAP_PASS=<the mailbox password>
# Required by the base file; the overlay replaces them with the guard.
SMTP_HOST=send-guard
SMTP_PORT=2525
SMTP_USER=shadow
SMTP_PASS=shadow
COMPOSE_PROJECT_NAME=legiara-mail
COMPOSE_FILE=compose.api-only.yaml:deploy/legiara-shadow/compose.shadow.yaml
```

```bash
docker compose up -d --build
docker compose exec api printenv SMTP_HOST SMTP_PORT ALWAYS_BCC WEBHOOKS_ENABLED
# send-guard / 2525 / (empty) / false
```

The API listens on `127.0.0.1:3100`. Put it behind the reverse proxy over HTTPS, for example
`https://agentmail.example.com`, and set `MCP_PUBLIC_URL` to that origin.

## 4. Check both locks

From a normal mailbox, send to `test@agents.example.com`. It appears in `/ui` (log in with an
admin key). Then create two identities, send from one to the other (it arrives), and send from one
to any outside address. That send must fail with
`550 5.7.1 Shadow mode: only agent addresses can receive mail`, and
`docker compose logs send-guard` shows `blocked a send to an outside domain`.

## 5. Connect Legiara bots

Give each bot its own identity and identity token (never an admin key), then add the instance's
`/mcp` endpoint to the bot as a remote MCP server with that token as its Bearer credential. Create
read-only identities with `scopes: ["read:messages"]` for bots that only need to read mail. See
`docs/mcp-clients.md` and `docs/first-task-handoff.md`.

## Leaving shadow mode

Sending to the outside means replacing the guard with a real SMTP path, a reviewed change to this
overlay plus SMTP access on a mailbox in Mailcow. Nothing in `.env` alone can do it.
