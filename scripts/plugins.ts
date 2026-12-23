import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { compile, formatError, type CompiledFile } from "@aurelwallet/helltext";
import {
  checkRecipes,
  checkStacks,
  compareVersions,
  manifestSchema,
  type PluginManifest,
} from "@aurelwallet/plugin-kit";

// Each plugin is a folder with `plugin.json`, its manifest, `<id>.hell`,
// its recipes, and `fixtures.json`, real messages and what each must
// produce. Recipes can also be split into folders, each with its own
// `.hell` files and `fixtures.json` (see pluginSource).

export const ROOT = join(import.meta.dirname, "..");
// A plugin's folder.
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

// A plugin's folders of recipes, each with its own `.hell` files and
// `fixtures.json`, sorted by name.
function groups(id: string): string[] {
  return readdirSync(folder(id), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

function hellFiles(dir: string): string[] {
  return readdirSync(dir)
    .filter((name) => name.endsWith(".hell"))
    .sort();
}

type Part = { path: string; text: string };

// The plugin's recipes as one HellText source, as the server stores it:
// `<id>.hell` first (language, defaults, shared defines), then each
// folder's files in order, under a comment naming each. Recipes are tried
// in this order, so the fixtures say which recipe reads each message.
export function pluginSource(id: string): string {
  return joined(parts(id)).source;
}

function parts(id: string): Part[] {
  const root = folder(id);
  const read = (path: string) => ({
    path,
    text: readFileSync(join(root, path), "utf8"),
  });
  return [
    read(`${id}.hell`),
    ...groups(id).flatMap((group) =>
      hellFiles(join(root, group)).map((name) => read(join(group, name))),
    ),
  ];
}

// Joins the parts, keeping where each starts so an error's line can be
// told in its own file.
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

// Compiles a plugin's recipes, or prints why it can't and gives null.
export function compilePlugin(id: string): CompiledFile | null {
  const { source, where } = joined(parts(id));
  const result = compile(source);
  if (result.ok) return result.file;
  for (const error of result.errors) {
    const at = where(error.line);
    console.error(
      `${id}/${at.path} ${formatError({ ...error, line: at.line })}`,
    );
  }
  return null;
}

// The plugin's fixtures: its own `fixtures.json`, if it has one, and each
// folder's.
export function pluginFixtures<T>(id: string): T[] {
  const root = folder(id);
  return ["", ...groups(id)]
    .map((group) => join(root, group, "fixtures.json"))
    .filter((path) => existsSync(path))
    .flatMap((path) => JSON.parse(readFileSync(path, "utf8")) as T[]);
}

// Reads a plugin's manifest, or prints why it's wrong and gives null.
// The server's MIN_APP_VERSION: no app older than this gets plugins.
const OLDEST_APP = "1.8.0";

export function readManifest(id: string): PluginManifest | null {
  const path = join(folder(id), "plugin.json");
  const raw = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
  if (
    typeof raw.minAppVersion === "string" &&
    compareVersions(raw.minAppVersion, OLDEST_APP) < 0
  ) {
    console.error(
      `${id}/plugin.json minAppVersion: must be ${OLDEST_APP} or later, the oldest app the server answers`,
    );
    return null;
  }
  const parsed = manifestSchema.safeParse(raw);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      console.error(
        `${id}/plugin.json ${issue.path.join(".") || "(root)"}: ${issue.message}`,
      );
    }
    return null;
  }
  if (parsed.data.id !== id) {
    console.error(
      `${id}/plugin.json id: is ${parsed.data.id}, but the folder is ${id}`,
    );
    return null;
  }
  return parsed.data;
}

// Every plugin's abilities, for what stacks name.
function abilitiesOn(): Map<string, string[]> {
  const abilities = new Map<string, string[]>();
  for (const other of pluginIds()) {
    const raw = JSON.parse(
      readFileSync(join(folder(other), "plugin.json"), "utf8"),
    ) as { abilities?: { id?: unknown }[] };
    abilities.set(
      other,
      (raw.abilities ?? []).map((ability) => String(ability.id)),
    );
  }
  return abilities;
}

// Whether the manifest and the recipes agree (`checkRecipes`), and what
// they stack on is one of these plugins (`checkStacks`). Prints each
// problem.
export function agrees(
  id: string,
  manifest: PluginManifest,
  file: CompiledFile,
): boolean {
  const problems = [
    ...checkRecipes(manifest, file),
    ...checkStacks(file, abilitiesOn()),
  ];
  for (const problem of problems) console.error(`${id}: ${problem}`);
  return problems.length === 0;
}
