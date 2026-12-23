# Aurel plugins

The plugins [Aurel](https://aurelwallet.com) reads bank and mobile money
messages with. Each plugin is a folder in `plugins/`, with its manifest
(`plugin.json`), its recipes in [HellText](https://github.com/aurelwallet/helltext)
(`<id>.hell`, and folders of more recipes), and real messages with what
each must produce (`fixtures.json`).

Learn HellText at [aurelwallet.com/docs](https://aurelwallet.com/docs), and
try recipes in the [plugin playground](https://aurelwallet.com/playground).

## Working on it

You need Node 26 and pnpm.

```sh
pnpm install
pnpm test        # every plugin's manifest, recipes and fixtures
pnpm fuzz        # every plugin on messages made from its fixtures
pnpm build       # each plugin compiled to dist/<id>.json
```

`pnpm plugin:publish <id>` publishes a plugin to a local Aurel server: copy
`.env.example` to `.env.local` first. A plugin reaches users when a
change to it, with its version raised, is pushed to `main`.

## Licence

MIT. See `LICENSE`.
