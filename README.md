# Aurel plugins

The plugins [Aurel](https://aurelwallet.com) uses to find transactions in
bank and mobile money messages. Turn one on in the app, and Aurel finds
those transactions for you.

| Plugin            | Folder              | Reads                                  |
| ----------------- | ------------------- | -------------------------------------- |
| Co-operative Bank | `plugins/coop`      | Texts and notifications on the phone   |
| Equity Bank       | `plugins/equity`    | Texts and notifications on the phone   |
| I&M Bank          | `plugins/iandm`     | Texts and notifications on the phone   |
| KCB Bank          | `plugins/kcb`       | Texts and notifications on the phone   |
| NCBA Bank         | `plugins/ncba`      | Texts and notifications on the phone   |
| Safaricom         | `plugins/safaricom` | Texts and notifications on the phone   |
| Email Inboxes     | `plugins/email`     | Emails forwarded to Aurel, on a server |

## How a plugin is laid out

Each plugin is a folder in `plugins/`:

- `plugin.json`, its manifest: its name, version, where its messages come
  from and what it can read.
- `<id>.hell`, its recipes in [HellText](https://github.com/aurelwallet/helltext).
  A plugin can split more recipes into folders, like `safaricom/till`.
- `fixtures.json` next to each set of recipes: real messages, with what
  each one must produce.

A server plugin (`"kind": "server"`), like Email Inboxes, is only its
`plugin.json`. Aurel's server reads for it, so it has no recipes or
fixtures.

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

`pnpm plugin:pack <id>` packs just one plugin. The packed file is what
publishing sends to Aurel.

### Fixing a message a plugin misreads

1. Add the message to the `fixtures.json` beside the recipe that should
   read it, with what it must produce. Replace names, account numbers,
   phone numbers and references with made-up ones.
2. Run `pnpm test` and see it fail.
3. Change the recipe until every fixture passes.
4. Raise the plugin's `version` in `plugin.json`, and set `releaseNotes`
   to what changed in this version only.

## The developer tool

`tool/` is `@aurelwallet/plugin`, the same checks for any plugin folder,
in this repository or not:

```sh
aurel-plugin check [folder]  # the manifest, the recipes, the stacks
aurel-plugin test [folder]   # the checks, then every fixture
aurel-plugin pack [folder]   # the checks and fixtures, then the plugin file
```

It's not on npm yet.

## Publishing

Aurel's team publishes the plugins. A plugin reaches users when a change
to it, with its version raised, is merged to `main`. A plugin that changed
without a higher version isn't published, and the run fails.

`pnpm plugin:publish <id>` is for Aurel's team too. It needs an Aurel
server and that server's publish key, in `.env.local`.

## Contributing

Issues and pull requests are welcome. Never paste a real message with your
own details in an issue. Replace names, numbers and references first.

## Licence

MIT. See `LICENSE`.
