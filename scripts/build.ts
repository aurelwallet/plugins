import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { compilePlugin, pluginIds, ROOT } from "./plugins.ts";

// Compiles every plugin's recipes to dist/<id>.json.
let failed = false;
mkdirSync(join(ROOT, "dist"), { recursive: true });
for (const id of pluginIds()) {
  const file = compilePlugin(id);
  if (!file) {
    failed = true;
    continue;
  }
  writeFileSync(join(ROOT, "dist", `${id}.json`), `${JSON.stringify(file)}\n`);
  console.log(`${id}: ${file.recipes.length} recipes`);
}
process.exitCode = failed ? 1 : 0;
