// Generates this repository from upstream: every upstream file at the commit in fork/UPSTREAM,
// with the brand in fork/brand.json applied. Nothing upstream is edited by hand.
//   node fork/brand.mjs          write the branded files into the working tree
//   node fork/brand.mjs --check  exit 1 if any tracked file differs from what would be generated
// Needs git history containing that commit, plus bun (to recompute the pinned UI hashes).
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, symlinkSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const at = (file) => path.join(root, file);
const brand = JSON.parse(readFileSync(at('fork/brand.json'), 'utf8'));
const ref = readFileSync(at('fork/UPSTREAM'), 'utf8').trim();
const readmeHead = readFileSync(at('fork/readme-head.md'), 'utf8');
const NAME = brand.productName;
const REPO = `https://github.com/${brand.sourceRepo}`;
const DOMAIN = brand.sampleDomain;
const re = (s) => s.replaceAll('.', '\\.');

// Left exactly as upstream has them: credit and history, hashed or signed fixtures, binaries, and
// env templates (never opened by this script).
const SKIP = [
  /(^|\/)CHANGELOG[^/]*$/, /(^|\/)LICENSE$/, /(^|\/)NOTICE$/, /(^|\/)\.env[^/]*$/,
  /(^|\/)[^/]*\.lock$/, /package-lock\.json$/, /vectors\.v1\.json$/,
  /\.(png|jpe?g|gif|ico|svg|woff2?|mp4|pdf)$/i, /^\.github\/workflows\//,
];

// Identifiers, not brand text: package names, env vars, code symbols, i18n keys, wire and signing
// labels, message markers already stored in mail, paths, and discovery URLs.
const KEEP = new RegExp([
  '@openagentemail/[a-z]+', 'OPENAGENTEMAIL_[A-Z_]+', '/var/lib/openagentemail',
  '<!-- openagent\\\\{0,2}\\.email (?:task result|approval snapshot) -->',
  '(?<=<!-- )openagent\\\\{0,2}\\.email(?= (?:task result|approval snapshot))',
  'OpenAgentEmailClient\\w*', 'registerOpenAgentEmailTools',
  'openagent-federation', `Based on ${brand.upstreamName}`,
].join('|'), 'g');

const REWRITES = [
  // Links. Upstream issue and pull request numbers mean nothing in this repository.
  [/\[([^\]]+)\]\(https:\/\/github\.com\/openagentemail\/openagentemail\/(?:issues|pull)\/\d+\)/g, '$1'],
  [/https:\/\/github\.com\/openagentemail\/openagentemail\/(?:issues|pull)\/(\d+)/g, 'upstream #$1'],
  [/https:\/\/github\.com\/openagentemail\/(?:openagentemail|website)/g, REPO],
  [/(?<![@\w./-])openagentemail\/openagentemail(?![\w/])/g, brand.sourceRepo],
  [/https:\/\/openagent\.email\/docs\/reference\/api\/?/g, `${REPO}/blob/main/docs/api.md`],
  [/https:\/\/openagent\.email\/docs\/reference\/mcp-clients\/?/g, `${REPO}/blob/main/docs/mcp-clients.md`],
  [/https:\/\/openagent\.email\/docs\/guides\/(security|dns-setup|deliverability)\/?/g, `${REPO}/blob/main/docs/$1.md`],
  [/https:\/\/openagent\.email\/docs(?=['"`])/g, `${REPO}/blob/main/docs`],
  [/https:\/\/openagent\.email\/docs(?:\/[a-z-]+)*\/?/g, `${REPO}/blob/main/docs/operator-guide.md`],
  [/https:\/\/openagent\.email(?![\w/.])/g, REPO],
  // Sample addresses and hosts; a bare mention in a sentence is the product name.
  [/(?<=[@/.])openagent(\\*)\.email/g, DOMAIN.replaceAll('.', '$1.')],
  [/(?<=['"`])openagent\.email(?=['"`])/g, DOMAIN],
  [/openagent\\+\.email/g, re(DOMAIN)],
  [/openagent\.email(?=[ ,.:;)'"`<]|$)(?!\.\w)/g, NAME],
  [/openagent\.email/g, DOMAIN],
  // Shown to people: MCP server name, OAuth consent resource, Compose project, clone folder.
  [/(\b(?:MCP_SERVER_INFO = \{ name|resourceName): ")openagentemail(?=")/g, `$1${brand.slug}`],
  [/(\b(?:serverInfo\??\.name|resource_name)\b[^\n]{0,40}?["'])openagentemail(?=["'])/g, `$1${brand.slug}`],
  [/(?<=^|')name: openagentemail(?=$|')/gm, `name: ${brand.slug}`],
  [/\bopenagentemail_(?=api-data)/g, `${brand.slug}_`],
  [/((?:project name|Compose project) is `|^ +`)openagentemail(?=`)/gm, `$1${brand.slug}`],
  [/^cd openagentemail$/gm, `cd ${brand.sourceRepo.split('/')[1]}`],
  [/`openagentemail\/website`/g, `[this repository](${REPO})`],
  // Product name.
  [/OpenAgent\\\.email/g, NAME],
  [/OpenAgent(?:\.email|[ -]Email|Email\b| Mail\b)/g, NAME],
  [/\bOpenAgent\b/g, NAME],
  // Names an operator or user reads: container names and the MCP entry the dashboard suggests.
  [/\bopenagent-email\b/g, brand.slug],
  [/\bopenagent_email\b/g, brand.slug.replaceAll('-', '_')],
  [/\bopenagent-(?=(?:demo-)?(?:api|mailserver|ntfy|provision|certbot)\b)/g, `${brand.containerPrefix}-`],
];

// Upstream's mark becomes an L monogram, in the UI and in the test that pins it.
const MARK = [
  [/(\\n|\n)  <path d=\\?"M20\.9 10q[^\n]*?\/>(?=\\n|\n)/g, ''],
  [/<path d=(\\?")M11\.1 10q[^>]*?\/>/g, '<path d=$1M12 9v14h9$1 fill=$1none$1 stroke=$1#fbbf24$1 stroke-width=$13$1 stroke-linecap=$1round$1 stroke-linejoin=$1round$1/>'],
  [/(\\n|\n)  <path d=\\?"M5\.8 15\.8[^>]*?\/>/g, ''],
];

// Fixtures that spell the name in a form the rules cannot see.
const FIXTURES = {
  'packages/mcp/src/main.ts': [[/^  name: "openagentemail",$/m, `  name: "${brand.slug}",`]],
  'examples/webhook-wake/test/r20-gate.test.ts': [[/\/openagentemail\\\/issues\\\/177\//g, '/#177/']],
  // Not branding: an upstream test fix carried here until upstream has it, then a no-op to delete (docs/fork.md).
  'packages/api/test/wait-task-generation.test.ts': [[
    /    await expect\(\n(      )(waitForMessage\(ADDR, \{ taskId: TASK_ID, taskStates: \['completed', 'failed'\] \}, 2\),\n)    \)\.resolves\.toMatchObject/,
    "    // Awaited before expect(): Bun runs `.resolves` in a nested event loop that can stall setImmediate.\n    expect(\n$1await $2    ).toMatchObject",
  ]],
};

// Apache-2.0 4(b): each changed file says so. Formats without comments are listed in docs/fork.md.
const NOTICE = `Modified by ${brand.operatorName} from ${brand.upstreamName}; see docs/fork.md.`;
function notice(file, text) {
  if (file === '.gitignore') return text.replace('# Fork', `# ${NOTICE}`);
  const line = /\.(ts|tsx|js|mjs|cjs)$/.test(file) ? `// ${NOTICE}`
    : /\.(sh|py|ya?ml|service|toml|conf)$/.test(file) || /(^|\/)Dockerfile$/.test(file) ? `# ${NOTICE}`
    : /\.md$/.test(file) ? `<!-- ${NOTICE} -->` : null;
  if (!line) return text;
  // First line, but after a shebang, and after YAML front matter in Markdown.
  const lead = /^(?:#!|# *(?:syntax|escape|check)=)[^\n]*\n/.exec(text)?.[0] ?? (/\.md$/.test(file) ? /^---\n[\s\S]*?\n---\n/.exec(text)?.[0] : null) ?? '';
  return `${lead}${line}\n${text.slice(lead.length)}`;
}

function readme(file, text) {
  if (!/^README(\.zh-CN)?\.md$/.test(file)) return text;
  if (file === 'README.md') text = readmeHead + text.slice(text.search(/^## /m));
  return text
    .replace(/^ *<a href="[^"]*"><img[^\n]*(?:logo-400|actions\/workflows|npm\/v)[^\n]*\n/gm, '')
    .replace(/^<p align="center">\n<\/p>\n\n?/gm, '')
    .replace(/^<details>\n<summary>(?:(?!<\/details>)[\s\S])*?docs\/images\/(?:(?!<\/details>)[\s\S])*?<\/details>\n\n?/gm, '')
    .replace(/^\[?!\[[^\n]*docs\/(?:assets\/251|images)\/[^\n]*\n\n?/gm, '')
    .replace(/^\[[^\n]*demo-handoff\.mp4\)[^\n]*(?:\n(?!\n)[^\n]*)*\n\n?/gm, '')
    .replace(/^These are real product screenshots(?:[^\n]*\n)+?\n/gm, '')
    .replace(/^.*npmjs\.com\/package\/@openagentemail[^\n]*\n/gm, '')
    .replace(/(^## License\n)[\s\S]*$/m, `$1\n${NAME} is licensed under [Apache-2.0](LICENSE). Based on ${brand.upstreamName}; modified by ${brand.operatorName}\n`);
}

function rebrand(file, source) {
  if (SKIP.some((p) => p.test(file))) return source;
  let text = readme(file, source);
  for (const [p, v] of FIXTURES[file] ?? []) text = text.replace(p, v);
  const kept = [];
  text = text.replace(KEEP, (m) => `\u0001${kept.push(m) - 1}\u0002`);
  const rules = [...REWRITES, ...MARK];
  if (file.endsWith('.md') && file !== 'Progress.md') rules.push([/(?<![\w$`/<-])OAE(?![\w`/>-])/g, NAME]);
  for (const [p, v] of rules) text = text.replace(p, v);
  text = text.replace(/\u0001(\d+)\u0002/g, (_, i) => kept[i]);
  if (file === '.gitignore') text += '\n# Fork\n.claude/skills/\n';
  return text;
}

const git = (...args) => execFileSync('git', args, { cwd: root, maxBuffer: 1 << 30 });
const files = git('ls-tree', '-r', '--name-only', '-z', ref).toString().split('\0')
  .filter((f) => f && !/(^|\/)\.env[^/]*$/.test(f));

// Upstream pins sha256 of the built UI strings in tests, so both versions are built and swapped.
const PROBE = `const m = await import('./packages/api/src/ui/assets.ts');
for (const k of ['UI_JS', 'UI_CSS', 'UI_HTML']) console.log(new Bun.CryptoHasher('sha256').update(m[k]).digest('hex'));`;
function uiHashes(dir) {
  for (const p of ['node_modules', 'packages/api/node_modules']) {
    if (existsSync(at(p)) && !existsSync(path.join(dir, p))) symlinkSync(at(p), path.join(dir, p));
  }
  return execFileSync('bun', ['-e', PROBE], { cwd: dir }).toString().trim().split('\n');
}

const work = mkdtempSync(path.join(tmpdir(), 'legiara-brand-'));
const stale = [];
let changed = 0;
try {
  execFileSync('tar', ['-x', '-C', work], { input: git('archive', ref, '--', '.', ':(exclude,glob)**/.env*'), maxBuffer: 1 << 30 });
  const before = uiHashes(work);
  const out = new Map();
  for (const file of files) {
    const bytes = readFileSync(path.join(work, file));
    if (bytes.subarray(0, 8192).includes(0)) { out.set(file, bytes); continue; }
    const source = bytes.toString('utf8');
    let text = rebrand(file, source);
    if (text !== source) { changed++; text = notice(file, text); }
    out.set(file, text === source ? bytes : Buffer.from(text));
    if (text !== source) writeFileSync(path.join(work, file), text);
  }
  const after = uiHashes(work);
  for (const [file, bytes] of out) {
    if (!/^packages\/api\/test\/.*\.ts$/.test(file)) continue;
    const source = bytes.toString('utf8');
    let text = before.reduce((t, hash, i) => t.replaceAll(hash, after[i]), source);
    if (text === source) continue;
    if (!text.startsWith(`// ${NOTICE}`)) text = notice(file, text);
    out.set(file, Buffer.from(text));
  }
  for (const [file, bytes] of out) {
    const have = existsSync(at(file)) ? readFileSync(at(file)) : null;
    if (have?.equals(bytes)) continue;
    stale.push(file);
    if (!process.argv.includes('--check')) writeFileSync(at(file), bytes);
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}

if (process.argv.includes('--check')) {
  // Anything tracked that is neither upstream's nor the fork layer was added by hand.
  const layer = /^(fork\/|\.claude\/CLAUDE\.md$|docs\/fork\.md$|\.github\/workflows\/fork-)/;
  const known = new Set(files);
  const extra = git('ls-files', '-z').toString().split('\0')
    .filter((f) => f && !known.has(f) && !layer.test(f) && !/(^|\/)\.env[^/]*$/.test(f));
  if (stale.length || extra.length) {
    if (stale.length) console.error(`Differs from upstream plus brand:\n  ${stale.join('\n  ')}`);
    if (extra.length) console.error(`Not from upstream or the fork layer:\n  ${extra.join('\n  ')}`);
    console.error('Change fork/, then run: node fork/brand.mjs');
    process.exit(1);
  }
  console.log(`Brand is current (upstream ${ref.slice(0, 9)}, ${changed} branded files).`);
} else console.log(`Wrote ${stale.length} files (upstream ${ref.slice(0, 9)}).`);
