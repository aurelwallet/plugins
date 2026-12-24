import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { testFolder } from "./check.ts";
import { rawManifest, type PluginFolder } from "./folder.ts";

// A plugin file's format. A phone refuses a format it doesn't know.
export const PLUGIN_FILE_FORMAT = 1;

export type PluginFile = {
  aurelPlugin: typeof PLUGIN_FILE_FORMAT;
  manifest: Record<string, unknown>;
  source: string;
};

// Tests the plugin, then writes `<id>-<version>.aurelplugin` into `out`:
// the manifest as written and the joined recipes. Fixtures stay out. Gives
// the file's path, or null if a check or fixture failed.
export function packFolder(plugin: PluginFolder, out: string): string | null {
  const tested = testFolder(plugin);
  const manifest = tested && rawManifest(plugin.dir);
  if (!tested || !manifest) return null;
  const file: PluginFile = {
    aurelPlugin: PLUGIN_FILE_FORMAT,
    manifest,
    source: tested.source,
  };
  const path = join(
    out,
    `${tested.manifest.id}-${tested.manifest.version}.aurelplugin`,
  );
  writeFileSync(path, `${JSON.stringify(file)}\n`);
  return path;
}
