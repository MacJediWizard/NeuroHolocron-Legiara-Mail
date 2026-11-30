## Fork

This repository is OpenAgentEmail (`upstream` remote) published under the brand in
`fork/brand.json`. Never hand-edit a file that comes from upstream: the fork layer is only `fork/`,
`.claude/CLAUDE.md`, `docs/fork.md` and `.github/workflows/fork-*`. Brand text comes from
`node fork/brand.mjs`. Pull upstream with `fork/sync.sh`. A change needed in upstream code goes
upstream as a pull request from the unbranded fork. Details: `docs/fork.md`.
