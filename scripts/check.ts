import { isDeepStrictEqual } from "node:util";
import { load, type CompiledFile } from "@aurelwallet/helltext";
import {
  readMessage,
  type PluginManifest,
  type ReadMessage,
} from "@aurelwallet/plugin-kit";

import {
  agrees,
  compilePlugin,
  pluginFixtures,
  pluginSource,
  readManifest,
} from "./plugins.ts";

// Checks one plugin as publishing will, and runs its fixtures: what
// `pnpm test` and `pnpm plugin:publish` both run.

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

// The plugin's manifest and recipes if every check and fixture passes;
// otherwise null, after printing what failed.
export function checkPlugin(id: string): Checked | null {
  const manifest = readManifest(id);
  const compiled = compilePlugin(id);
  if (!manifest || !compiled || !agrees(id, manifest, compiled)) return null;
  // Read through JSON and load, as phones will.
  const loaded = load(JSON.parse(JSON.stringify(compiled)));
  if (!loaded.ok) {
    console.error(
      `${id}: compiled file doesn't load: ${loaded.errors.join("; ")}`,
    );
    return null;
  }
  const fixtures = pluginFixtures<Fixture>(id);
  let passed = 0;
  for (const fixture of fixtures) {
    const { name, message, now, ...expected } = fixture;
    const got = readMessage(loaded.file, message, {
      manifest,
      now: arrivedAt(fixture),
    });
    const actual = checked(fixture, got);
    if (isDeepStrictEqual(actual, expected)) {
      passed++;
      continue;
    }
    console.error(`FAIL ${id}: ${name}`);
    console.error(`  expected ${JSON.stringify(expected)}`);
    console.error(`  got      ${JSON.stringify(actual)}`);
    if (got.result === "unreadable") console.error(`  reason   ${got.reason}`);
  }
  console.log(`${id}: ${passed} of ${fixtures.length} fixtures passed`);
  if (passed !== fixtures.length) return null;
  return {
    manifest,
    compiled: loaded.file,
    source: pluginSource(id),
  };
}
