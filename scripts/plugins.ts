import { existsSync, readdirSync, readFileSync } from "node:fs";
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

function folders(): string[] {
  return readdirSync(join(ROOT, "plugins"), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

// The plugins with recipes, which phones run.
export function pluginIds(): string[] {
  return folders().filter((id) => existsSync(join(folder(id), `${id}.hell`)));
}

// The plugins Aurel's server reads for (kind: "server"), with no recipes.
export function serverPluginIds(): string[] {
  return folders().filter((id) => {
    const path = join(folder(id), "plugin.json");
    if (!existsSync(path)) return false;
    try {
      return JSON.parse(readFileSync(path, "utf8")).kind === "server";
    } catch {
      return false;
    }
  });
}

// Every plugin, to check, pack and publish.
export function allPluginIds(): string[] {
  return [...pluginIds(), ...serverPluginIds()].sort();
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
