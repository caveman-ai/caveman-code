# Caveman Code CLI (`@caveman-ai/code`)

Terminal interface (`caveman-code`) that drives the same local daemon
(`packages/runtime`), workspaces, git worktrees, MCP servers, and session
journal as the Caveman Code desktop app.

## Install & run

Download [Caveman Code for macOS](https://caveman.so/download) and install the bundled CLI under **Settings → General** (the standalone `@caveman-ai/code` npm package is not published yet), or run from a source checkout:

```bash
caveman-code --help
caveman-code chat
```

Entrypoint: `bin/caveman-code.mjs`. Ships `LICENSE`, `NOTICE`, and
`THIRD_PARTY_NOTICES.md` inside the published npm package.
