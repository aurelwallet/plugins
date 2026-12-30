import { mkdirSync } from "node:fs";
import { join, relative } from "node:path";
import { packFolder } from "@aurelwallet/plugin";

import { allPluginIds, plugin, ROOT } from "./plugins.ts";

// Packs the plugins named, or every one, into dist/, to open on a phone
// in Developer mode.
const out = join(ROOT, "dist");
mkdirSync(out, { recursive: true });
const ids = process.argv.length > 2 ? process.argv.slice(2) : allPluginIds();
let failed = false;
for (const id of ids) {
  const found = plugin(id);
  const path = found && packFolder(found, out);
  if (path) console.log(`Packed ${relative(ROOT, path)}`);
  else failed = true;
}
process.exitCode = failed ? 1 : 0;
