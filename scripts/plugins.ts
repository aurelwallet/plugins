import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { CompiledFile } from "@aurelwallet/helltext";
import {
  compileFolder,
  pluginFixtures as fixturesIn,
  readManifest as manifestIn,
  openFolder,
  type PluginFolder,
} from "@aurelwallet/plugin";
import type { PluginManifest } from "@aurelwallet/plugin-kit";

// Aurel's plugins, each a folder in plugins/ named for its id.

export const ROOT = join(import.meta.dirname, "..");

export function folder(id: string): string {
  return join(ROOT, "plugins", id);
}

export function pluginIds(): string[] {
  return readdirSync(join(ROOT, "plugins"), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((id) => existsSync(join(folder(id), `${id}.hell`)))
    .sort();
}

// The plugin in plugins/<id>, or null, after printing why, if its folder
// isn't named for its id.
export function plugin(id: string): PluginFolder | null {
  const opened = openFolder(folder(id));
  if (opened && opened.id !== id) {
    console.error(
      `${id}/plugin.json id: is ${opened.id}, but the folder is ${id}`,
    );
    return null;
  }
  return opened;
}

export function compilePlugin(id: string): CompiledFile | null {
  const found = plugin(id);
  return found && compileFolder(found);
}

export function readManifest(id: string): PluginManifest | null {
  const found = plugin(id);
  return found && manifestIn(found);
}

export function pluginFixtures<T>(id: string): T[] {
  const found = plugin(id);
  return found ? fixturesIn<T>(found) : [];
}
