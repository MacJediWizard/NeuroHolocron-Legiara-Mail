# Fork

Legiara Mail is [OpenAgentEmail](https://github.com/openagentemail/openagentemail) (Apache-2.0) at
the commit in `fork/UPSTREAM`, with the brand in `fork/brand.json` applied by `fork/brand.mjs`. Every
changed file that allows comments carries a notice. Changed JSON files, which cannot, are those
`git diff --name-only $(cat fork/UPSTREAM) -- '*.json'` lists.

Rebranded: UI, docs, notifications, container and Compose names, MCP server name, links, logo mark.

Left as upstream's: `@openagentemail/*`, `OPENAGENTEMAIL_*`, `OAE*`, `X-OA-*`, `oa_` tokens, storage
paths, signing and wire labels, message markers, code symbols, signed fixtures, `.env*` templates,
changelog and license, upstream's own workflows, binary images.

## Pulling upstream

```bash
fork/sync.sh     # takes upstream's tree, re-applies brand, stages a merge
# run the tests, then
git commit
```

Upstream's tree always wins, so there are no conflicts to resolve. If tests fail on a name, add a rule
to `fork/brand.mjs`. `node fork/brand.mjs --check` fails on any hand edit of an upstream file.

## Sending changes upstream

Pull requests go from the unbranded fork, on a `contrib/*` branch cut from upstream's `main`. Never
send branding.

Carried until upstream has it: one test fix in `packages/api/test/wait-task-generation.test.ts`
(`FIXTURES` in `fork/brand.mjs`). It awaits the call before `expect`, because Bun's `.resolves` can stall
`setImmediate`. Delete the rule once it stops matching.
