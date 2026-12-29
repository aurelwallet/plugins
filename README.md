# Aurel plugins

The plugins [Aurel](https://aurelwallet.com) reads bank and mobile money
messages with. Each plugin is a folder in `plugins/`, with its manifest
(`plugin.json`), its recipes in [HellText](https://github.com/aurelwallet/helltext)
(`<id>.hell`, and folders of more recipes), and real messages with what
each must produce (`fixtures.json`). A server plugin (`"kind": "server"`),
like Email, is only its `plugin.json`: Aurel's server reads for it, so it
has no recipes or fixtures.

Learn HellText at [aurelwallet.com/docs](https://aurelwallet.com/docs), and
try recipes in the [plugin playground](https://aurelwallet.com/playground).

## Working on it

You need Node 26 and pnpm.

```sh
pnpm install
pnpm test        # every plugin's manifest, recipes and fixtures
pnpm fuzz        # every plugin on messages made from its fixtures
pnpm build       # each plugin compiled to dist/<id>.json
pnpm plugin:pack # each plugin packed to dist/<id>-<version>.aurelplugin
```

A plugin file opens in Aurel in Developer mode, to try a plugin on your own
phone before it's published. `pnpm plugin:pack <id>` packs just one.

## The developer tool

`tool/` is `@aurelwallet/plugin`, the same checks for any plugin folder,
in this repository or not:

```sh
aurel-plugin check [folder]  # the manifest, the recipes, the stacks
aurel-plugin test [folder]   # the checks, then every fixture
aurel-plugin pack [folder]   # the checks and fixtures, then the plugin file
```

It's not on npm yet.

`pnpm plugin:publish <id>` publishes a plugin to a local Aurel server: copy
`.env.example` to `.env.local` first. A plugin reaches users when a
change to it, with its version raised, is pushed to `main`.

## Licence

MIT. See `LICENSE`.
