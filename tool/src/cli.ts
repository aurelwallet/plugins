#!/usr/bin/env node
import { existsSync, mkdirSync } from "node:fs";
import { relative, resolve } from "node:path";
import { parseArgs } from "node:util";

import { checkFolder, testFolder } from "./check.ts";
import { openFolder } from "./folder.ts";
import { packFolder } from "./pack.ts";

const USAGE = `Usage: aurel-plugin <command> [folder]

Commands, on the plugin in [folder] (default: here):
  check   the manifest, the recipes compiling, the two agreeing, the stacks
  test    the checks, then every fixture
  pack    the checks and fixtures, then <id>-<version>.aurelplugin

Options:
  --out <dir>   where pack writes the file (default: here)`;

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { out: { type: "string" }, help: { type: "boolean", short: "h" } },
});
const [command, folder = "."] = positionals;

if (values.help || !command) {
  console.log(USAGE);
  process.exit(values.help ? 0 : 1);
}

const plugin = openFolder(resolve(folder));
if (!plugin) process.exit(1);

switch (command) {
  case "check":
    process.exitCode = checkFolder(plugin) ? 0 : 1;
    break;
  case "test":
    process.exitCode = testFolder(plugin) ? 0 : 1;
    break;
  case "pack": {
    const out = resolve(values.out ?? ".");
    if (!existsSync(out)) mkdirSync(out, { recursive: true });
    const path = packFolder(plugin, out);
    if (path) console.log(`Packed ${relative(process.cwd(), path)}`);
    process.exitCode = path ? 0 : 1;
    break;
  }
  default:
    console.error(`Unknown command ${command}\n\n${USAGE}`);
    process.exitCode = 1;
}
