import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { PluginManifest } from "@aurelwallet/plugin-kit";

import { testFolder } from "./check.ts";
import { rawManifest, type PluginFolder } from "./folder.ts";

// A plugin file's format. A phone refuses a format it doesn't know.
export const PLUGIN_FILE_FORMAT = 1;

export type PluginFile = {
  aurelPlugin: typeof PLUGIN_FILE_FORMAT;
  manifest: Record<string, unknown>;
  source: string;
};

// Tests the plugin, then gives its file's text: the manifest as written
// and the joined recipes. Fixtures stay out. Null if a check or fixture
// failed.
export function packText(
  plugin: PluginFolder,
): { text: string; manifest: PluginManifest } | null {
  const tested = testFolder(plugin);
  const manifest = tested && rawManifest(plugin.dir);
  if (!tested || !manifest) return null;
  const file: PluginFile = {
    aurelPlugin: PLUGIN_FILE_FORMAT,
    manifest,
    source: tested.source,
  };
  return { text: `${JSON.stringify(file)}\n`, manifest: tested.manifest };
}

// Writes the file as `<id>-<version>.aurelplugin` into `out`. Gives its
// path, or null if a check or fixture failed.
export function packFolder(plugin: PluginFolder, out: string): string | null {
  const packed = packText(plugin);
  if (!packed) return null;
  const path = join(
    out,
    `${packed.manifest.id}-${packed.manifest.version}.aurelplugin`,
  );
  writeFileSync(path, packed.text);
  return path;
}
