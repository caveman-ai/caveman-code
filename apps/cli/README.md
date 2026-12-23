# Caveman Code CLI (`@caveman-ai/code`)

This package holds the `caveman-code` entry point for a standalone npm
release. Today it parses a command name and reports it; it does not start or
attach to a runtime. The working `caveman-code` command is the one the Caveman
Code desktop app installs under **Settings → General**, which runs the bundled
`packages/runtime` (see [`docs/cli.mdx`](../../docs/cli.mdx)):

```bash
caveman-code
caveman-code attach [session]
caveman-code mcp [--name <label>] [--at-most read|supervised]
```

Entrypoint: `bin/caveman-code.mjs`. Ships `LICENSE`, `NOTICE`, and
`THIRD_PARTY_NOTICES.md` inside the npm package.
