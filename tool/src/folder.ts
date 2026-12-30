import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { compile, formatError, type CompiledFile } from "@aurelwallet/helltext";
import {
  compareVersions,
  manifestSchema,
  type PluginManifest,
} from "@aurelwallet/plugin-kit";

// A plugin is a folder with `plugin.json`, its manifest, `<id>.hell`, its
// recipes, and `fixtures.json`, real messages and what each must produce.
// Recipes can also be split into folders, each with its own `.hell` files
// and `fixtures.json`. A server plugin (`kind: "server"`) is only its
// `plugin.json`: Aurel's server reads for it.

// The server's MIN_APP_VERSION: no app older than this gets plugins.
export const OLDEST_APP = "1.8.0";

export type PluginFolder = {
  dir: string;
  id: string;
  // How errors name the folder.
  label: string;
  server: boolean;
};

// What a server plugin's recipes compile to: none.
export const NO_RECIPES: CompiledFile = {
  language: 2,
  defaults: {},
  defines: {},
  recipes: [],
};

export function openFolder(dir: string): PluginFolder | null {
  const label = basename(dir);
  const path = join(dir, "plugin.json");
  if (!existsSync(path)) {
    console.error(`${label}: no plugin.json here`);
    return null;
  }
  const raw = rawManifest(dir);
  if (typeof raw?.id !== "string") {
    console.error(`${label}/plugin.json id: missing`);
    return null;
  }
  const server = raw.kind === "server";
  const hasRecipes = existsSync(join(dir, `${raw.id}.hell`));
  if (server && hasRecipes) {
    console.error(
      `${label}: a server plugin has no recipes, so no ${raw.id}.hell`,
    );
    return null;
  }
  if (!server && !hasRecipes) {
    console.error(`${label}: no ${raw.id}.hell, the plugin's first recipes`);
    return null;
  }
  return { dir, id: raw.id, label, server };
}

export function rawManifest(dir: string): Record<string, unknown> | null {
  try {
    return JSON.parse(readFileSync(join(dir, "plugin.json"), "utf8"));
  } catch (error) {
    console.error(`${basename(dir)}/plugin.json: ${(error as Error).message}`);
    return null;
  }
}

function groups(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name !== "node_modules")
    .map((entry) => entry.name)
    .sort();
}

function hellFiles(dir: string): string[] {
  return readdirSync(dir)
    .filter((name) => name.endsWith(".hell"))
    .sort();
}

type Part = { path: string; text: string };

function parts({ dir, id }: PluginFolder): Part[] {
  const read = (path: string) => ({
    path,
    text: readFileSync(join(dir, path), "utf8"),
  });
  return [
    read(`${id}.hell`),
    ...groups(dir).flatMap((group) =>
      hellFiles(join(dir, group)).map((name) => read(join(group, name))),
    ),
  ];
}

// The recipes as one source, as the server stores it: `<id>.hell` first,
// then each folder's files in order, under a comment naming each. Recipes
// are tried in this order.
function joined(list: Part[]): {
  source: string;
  where: (line: number) => { path: string; line: number };
} {
  const starts: { path: string; first: number }[] = [];
  let source = "";
  let lines = 0;
  for (const [index, part] of list.entries()) {
    const text = part.text.endsWith("\n") ? part.text : `${part.text}\n`;
    if (index > 0) {
      source += `\n# ${part.path}\n`;
      lines += 2;
    }
    starts.push({ path: part.path, first: lines + 1 });
    source += text;
    lines += text.split("\n").length - 1;
  }
  return {
    source,
    where: (line) => {
      const start = starts.findLast((s) => s.first <= line) ?? starts[0];
      return { path: start.path, line: line - start.first + 1 };
    },
  };
}

export function pluginSource(plugin: PluginFolder): string {
  return plugin.server ? "" : joined(parts(plugin)).source;
}

// Compiles the recipes, or prints why they don't and gives null.
export function compileFolder(plugin: PluginFolder): CompiledFile | null {
  if (plugin.server) return NO_RECIPES;
  const { source, where } = joined(parts(plugin));
  const result = compile(source);
  if (result.ok) return result.file;
  for (const error of result.errors) {
    const at = where(error.line);
    console.error(
      `${plugin.label}/${at.path} ${formatError({ ...error, line: at.line })}`,
    );
  }
  return null;
}

export function pluginFixtures<T>({ dir }: PluginFolder): T[] {
  return ["", ...groups(dir)]
    .map((group) => join(dir, group, "fixtures.json"))
    .filter((path) => existsSync(path))
    .flatMap((path) => JSON.parse(readFileSync(path, "utf8")) as T[]);
}

// The manifest, or prints why it's wrong and gives null.
export function readManifest(plugin: PluginFolder): PluginManifest | null {
  const raw = rawManifest(plugin.dir);
  if (!raw) return null;
  const where = `${plugin.label}/plugin.json`;
  if (
    typeof raw.minAppVersion === "string" &&
    compareVersions(raw.minAppVersion, OLDEST_APP) < 0
  ) {
    console.error(
      `${where} minAppVersion: must be ${OLDEST_APP} or later, the oldest app that gets plugins`,
    );
    return null;
  }
  const parsed = manifestSchema.safeParse(raw);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      console.error(
        `${where} ${issue.path.join(".") || "(root)"}: ${issue.message}`,
      );
    }
    return null;
  }
  return parsed.data;
}

// The abilities of the plugins beside this one, the folders next to it
// that are plugins too, and its own: what its stacks are checked against.
export function abilitiesBeside(
  plugin: PluginFolder,
  manifest: PluginManifest,
): Map<string, string[]> {
  const abilities = new Map<string, string[]>();
  const parent = dirname(plugin.dir);
  for (const name of groups(parent)) {
    const dir = join(parent, name);
    if (dir === plugin.dir || !existsSync(join(dir, "plugin.json"))) continue;
    const raw = rawManifest(dir) as {
      id?: unknown;
      abilities?: { id?: unknown }[];
    } | null;
    if (typeof raw?.id !== "string") continue;
    abilities.set(
      raw.id,
      (raw.abilities ?? []).map((ability) => String(ability.id)),
    );
  }
  abilities.set(
    manifest.id,
    manifest.abilities.map((ability) => ability.id),
  );
  return abilities;
}
