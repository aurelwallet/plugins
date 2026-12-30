import { isDeepStrictEqual } from "node:util";
import { load, type CompiledFile } from "@aurelwallet/helltext";
import {
  checkRecipes,
  checkStacks,
  readMessage,
  type PluginManifest,
  type ReadMessage,
} from "@aurelwallet/plugin-kit";

import {
  abilitiesBeside,
  compileFolder,
  NO_RECIPES,
  pluginFixtures,
  pluginSource,
  readManifest,
  type PluginFolder,
} from "./folder.ts";

export type Fixture = {
  name: string;
  message: string;
  // When the message arrives, for dates without a year.
  now?: string;
} & (
  | {
      result: "transaction";
      ability: string;
      recipe: string;
      candidate: object;
      // A layer's: what it stacks on, its values worked out.
      stacksOn?: object;
    }
  | { result: "unreadable"; ability: string | null }
  | { result: "none" }
);

const NOW = "2026-10-03T12:00:00Z";

// When a fixture's message came: its own `now`, or a minute after the
// transaction it tells of, as a message comes just after.
export function arrivedAt(fixture: Fixture): Date {
  if (fixture.now) return new Date(fixture.now);
  if (fixture.result === "transaction") {
    const { occurredAt } = fixture.candidate as { occurredAt?: string };
    if (occurredAt) return new Date(Date.parse(occurredAt) + 60_000);
  }
  return new Date(NOW);
}

// What a fixture checks of a result: everything it says, nothing more.
function checked(fixture: Fixture, got: ReadMessage): unknown {
  if (got.result === "transaction" && fixture.result === "transaction") {
    return {
      result: got.result,
      ability: got.ability,
      recipe: got.recipe,
      candidate: got.candidate,
      ...(got.stacksOn && { stacksOn: got.stacksOn }),
    };
  }
  if (got.result === "none") return { result: "none" };
  return { result: got.result, ability: got.ability };
}

export type Checked = {
  manifest: PluginManifest;
  compiled: CompiledFile;
  source: string;
};

// Every check publishing runs, without the fixtures: the manifest, the
// recipes compiling and loading, the two agreeing, and the stacks. Prints
// each problem and gives null if there's any.
export function checkFolder(plugin: PluginFolder): Checked | null {
  const manifest = readManifest(plugin);
  if (manifest && plugin.server) {
    if (manifest.kind !== "server") return null;
    return { manifest, compiled: NO_RECIPES, source: "" };
  }
  const compiled = compileFolder(plugin);
  if (!manifest || !compiled) return null;
  // Read through JSON and load, as phones will.
  const loaded = load(JSON.parse(JSON.stringify(compiled)));
  if (!loaded.ok) {
    console.error(
      `${plugin.label}: the recipes don't load: ${loaded.errors.join("; ")}`,
    );
    return null;
  }
  const abilities = abilitiesBeside(plugin, manifest);
  const unseen = new Set(
    loaded.file.recipes
      .map((recipe) => recipe.stacksOn?.plugin)
      .filter((id) => id !== undefined && !abilities.has(id)),
  );
  const problems = [
    ...checkRecipes(manifest, loaded.file),
    ...checkStacks(
      {
        ...loaded.file,
        recipes: loaded.file.recipes.filter(
          (recipe) => !recipe.stacksOn || !unseen.has(recipe.stacksOn.plugin),
        ),
      },
      abilities,
    ),
  ];
  for (const problem of problems) console.error(`${plugin.label}: ${problem}`);
  if (problems.length > 0) return null;
  for (const id of [...unseen].sort()) {
    console.log(
      `${plugin.label}: stacks on ${id}, which isn't beside it, so those stacks aren't checked here`,
    );
  }
  return { manifest, compiled: loaded.file, source: pluginSource(plugin) };
}

// The checks, then every fixture. Prints what failed and gives null if
// anything did.
export function testFolder(plugin: PluginFolder): Checked | null {
  const result = checkFolder(plugin);
  if (!result) return null;
  const fixtures = pluginFixtures<Fixture>(plugin);
  let passed = 0;
  for (const fixture of fixtures) {
    const { name, message, now, ...expected } = fixture;
    const got = readMessage(result.compiled, message, {
      manifest: result.manifest,
      now: arrivedAt(fixture),
    });
    const actual = checked(fixture, got);
    if (isDeepStrictEqual(actual, expected)) {
      passed++;
      continue;
    }
    console.error(`FAIL ${plugin.label}: ${name}`);
    console.error(`  expected ${JSON.stringify(expected)}`);
    console.error(`  got      ${JSON.stringify(actual)}`);
    if (got.result === "unreadable") console.error(`  reason   ${got.reason}`);
  }
  console.log(
    `${plugin.label}: ${passed} of ${fixtures.length} fixtures passed`,
  );
  return passed === fixtures.length ? result : null;
}
