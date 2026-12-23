import { writeFileSync } from "node:fs";
import { load, type CompiledFile } from "@aurelwallet/helltext";
import {
  readMessage,
  type PluginManifest,
  type ReadMessage,
} from "@aurelwallet/plugin-kit";
import { MAX_AMOUNT } from "@aurelwallet/plugin-kit/lists";
import * as fc from "fast-check";
import { afterAll, describe, expect, it } from "vitest";

import { arrivedAt, type Fixture as CheckedFixture } from "../scripts/check.ts";
import {
  compilePlugin,
  pluginFixtures,
  pluginIds,
  readManifest,
} from "../scripts/plugins.ts";

const RUNS = Number(process.env.FUZZ_RUNS ?? 2000);
const SEED = process.env.FUZZ_SEED ? Number(process.env.FUZZ_SEED) : undefined;
// Longer than this for one message means a pattern that backtracks.
const SLOW_MS = Number(process.env.FUZZ_SLOW_MS ?? 100);
const NOW = new Date("2026-10-03T12:00:00Z");

type Fixture = CheckedFixture & {
  recipe?: string;
  candidate?: {
    amount: number;
    currency: string;
    occurredAt: string;
    fee: number | null;
    balanceAfter: number | null;
  };
};

type Plugin = {
  name: string;
  manifest: PluginManifest;
  file: CompiledFile;
  fixtures: Fixture[];
};

// Every plugin, read as phones read it: through JSON and load.
const PLUGINS: Plugin[] = pluginIds().map((id) => {
  const manifest = readManifest(id);
  const compiled = compilePlugin(id);
  if (!manifest || !compiled) throw new Error(`${id} doesn't build`);
  const loaded = load(JSON.parse(JSON.stringify(compiled)));
  if (!loaded.ok) throw new Error(`${id} doesn't load`);
  return {
    name: id,
    manifest,
    file: loaded.file,
    fixtures: pluginFixtures<Fixture>(id),
  };
});
const MESSAGES = PLUGINS.flatMap((p) => p.fixtures.map((f) => f.message));
// Each with when it came.
const SENT = PLUGINS.flatMap((p) =>
  p.fixtures.map((f) => ({ message: f.message, at: arrivedAt(f) })),
);
const DAY_MS = 24 * 60 * 60 * 1000;
// Repeats chained could make gigabytes; long messages have their own test.
const MAX_EDITED = 20_000;

const stats = new Map<string, number>();
const count = (key: string) => stats.set(key, (stats.get(key) ?? 0) + 1);

afterAll(() => {
  writeFileSync(
    "/tmp/aurel-fuzz-messages.json",
    JSON.stringify(Object.fromEntries([...stats].sort()), null, 1),
  );
});

// One read, held to the rules every read must keep.
function readChecked(
  plugin: Plugin,
  message: string,
  now: Date = NOW,
): ReadMessage {
  const started = performance.now();
  const got = readMessage(plugin.file, message, {
    manifest: plugin.manifest,
    now,
  });
  const took = performance.now() - started;
  const said = `${plugin.name} on ${JSON.stringify(message.slice(0, 500))}`;
  expect(took, `${said} took ${Math.round(took)} ms`).toBeLessThan(
    SLOW_MS + message.length / 100,
  );
  expect(["transaction", "unreadable", "none"], said).toContain(got.result);
  count(`${plugin.name} ${got.result}`);
  if (got.result === "transaction") {
    const { candidate } = got;
    expect(candidate.amount, said).toBeLessThanOrEqual(MAX_AMOUNT);
    const at = Date.parse(candidate.occurredAt);
    expect(Number.isNaN(at), `${said}: ${candidate.occurredAt}`).toBe(false);
    // Just before the message came: not over a day after, nor a year before.
    expect(at, `${said}: ${candidate.occurredAt}`).toBeLessThanOrEqual(
      now.getTime() + DAY_MS,
    );
    expect(at, `${said}: ${candidate.occurredAt}`).toBeGreaterThanOrEqual(
      now.getTime() - 366 * DAY_MS,
    );
    expect(
      plugin.manifest.abilities.some((a) => a.id === got.ability),
      said,
    ).toBe(true);
  }
  // The same message reads the same every time.
  expect(
    readMessage(plugin.file, message, { manifest: plugin.manifest, now }),
    said,
  ).toEqual(got);
  return got;
}

// Edits to a real message: what a provider's change of wording, a phone's
// encoding or a truncated SMS might do.
type Edit = { op: string; at: number; to: number; text: string };

const LOOKALIKES = [
  " ",
  "​",
  " ",
  "\t",
  "\r\n",
  "\n",
  "０",
  "１",
  "Ｋ",
  "İ",
  "ß",
  "😀",
  "﻿",
  "‮",
  ",",
  ".",
  ":",
  "-",
  "/",
];

function apply(message: string, { op, at, to, text }: Edit): string {
  const i = at % (message.length + 1);
  const j = Math.min(message.length, i + (to % 40));
  switch (op) {
    case "insert":
      return message.slice(0, i) + text + message.slice(i);
    case "delete":
      return message.slice(0, i) + message.slice(j);
    case "replace":
      return message.slice(0, i) + text + message.slice(j);
    case "digit":
      return message.replace(/\d/g, (d, k: number) =>
        k === i ? String((Number(d) + 1 + (to % 9)) % 10) : d,
      );
    case "double":
      return message.slice(0, j) + message.slice(i, j) + message.slice(j);
    case "truncate":
      return message.slice(0, i);
    case "case":
      return to % 2 ? message.toUpperCase() : message.toLowerCase();
    case "spaces":
      return to % 2 ? message.replace(/ +/g, " ") : message.replace(/ /g, "  ");
    case "join":
      return `${message} ${MESSAGES[to % MESSAGES.length]}`;
    case "repeat":
      return message.repeat(2 + (to % 50));
    default:
      return message;
  }
}

const edit: fc.Arbitrary<Edit> = fc.record({
  op: fc.constantFrom(
    "insert",
    "insert",
    "delete",
    "replace",
    "replace",
    "digit",
    "digit",
    "double",
    "truncate",
    "case",
    "spaces",
    "join",
    "repeat",
  ),
  at: fc.nat(),
  to: fc.nat(),
  text: fc.oneof(
    fc.constantFrom(...LOOKALIKES),
    fc.string({ unit: "grapheme", maxLength: 12 }),
    fc.stringMatching(/^\d{1,15}([.,]\d{1,4})?$/),
  ),
});

const plugin = fc.constantFrom(...PLUGINS);

describe("plugins on messages made from their fixtures", () => {
  it("read every message within the rules (property)", () => {
    fc.assert(
      fc.property(
        plugin,
        fc.constantFrom(...SENT),
        fc.array(edit, { minLength: 1, maxLength: 4 }),
        (p, { message, at }, edits) => {
          readChecked(
            p,
            edits.reduce((m, e) => apply(m, e).slice(0, MAX_EDITED), message),
            at,
          );
        },
      ),
      { numRuns: RUNS, seed: SEED },
    );
  });

  it("read any text within the rules (property)", () => {
    fc.assert(
      fc.property(
        plugin,
        fc.oneof(
          fc.string({ unit: "grapheme", maxLength: 400 }),
          fc.string({ unit: "binary", maxLength: 400 }),
        ),
        (p, text) => {
          readChecked(p, text);
        },
      ),
      { numRuns: RUNS, seed: SEED },
    );
  });

  it("read a long message in time", () => {
    for (const p of PLUGINS) {
      for (const message of [
        "Ksh1,".repeat(20_000),
        `${"9".repeat(50_000)} Confirmed.`,
        " ".repeat(100_000),
        MESSAGES.join(" ").repeat(20),
      ]) {
        readChecked(p, message);
      }
    }
  });
});

// A fixture's amount as the message writes it: Ksh1,234.50.
const AMOUNT =
  /(Ksh|KES|KSh|KSH|USD)( ?)(\d{1,3}(?:[, ]\d{3})+|\d+)\.(\d{2})\b/g;

function amountIn(message: string, minor: number) {
  for (const match of message.matchAll(AMOUNT)) {
    const value =
      Number(match[3].replaceAll(/[, ]/g, "")) * 100 + Number(match[4]);
    if (value === minor) return match;
  }
  return undefined;
}

function written(minor: number, separator: string): string {
  const whole = String(Math.floor(minor / 100)).replace(
    /\B(?=(\d{3})+$)/g,
    separator,
  );
  return `${whole}.${String(minor % 100).padStart(2, "0")}`;
}

// The thousands separators a plugin's fixtures show, and none.
function separators(p: Plugin): string[] {
  const seen = new Set([""]);
  for (const f of p.fixtures) {
    for (const match of f.message.matchAll(AMOUNT)) {
      const found = /\d([, ])\d{3}/.exec(match[3]);
      if (found) seen.add(found[1]);
    }
  }
  return [...seen];
}

// Fixtures that read into a transaction whose amount the message writes as
// above.
const PRICED = PLUGINS.flatMap((p) =>
  p.fixtures
    .filter((f) => f.result === "transaction" && f.candidate)
    .filter((f) => amountIn(f.message, f.candidate!.amount))
    .map((f) => ({ plugin: p, fixture: f })),
);

describe("amounts", () => {
  it("has fixtures to change", () => {
    expect(PRICED.length).toBeGreaterThan(10);
  });

  it("reads any amount the message says, as it says it (property)", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...PRICED),
        fc.oneof(
          fc.integer({ min: 1, max: 99_999 }),
          fc.integer({ min: 1, max: 1_000_000_000 }),
          fc.constantFrom(
            1,
            99,
            100,
            101,
            99_999,
            100_000,
            100_001,
            999_999_999,
          ),
        ),
        fc.nat(),
        ({ plugin: p, fixture }, minor, pick) => {
          const all = separators(p);
          const separator = all[pick % all.length];
          const match = amountIn(fixture.message, fixture.candidate!.amount)!;
          const message =
            fixture.message.slice(0, match.index) +
            `${match[1]}${match[2]}${written(minor, separator)}` +
            fixture.message.slice(match.index + match[0].length);
          const got = readChecked(p, message, arrivedAt(fixture));
          const said = `${p.name} ${fixture.name}: ${message}`;
          expect(got.result, said).toBe("transaction");
          if (got.result !== "transaction") return;
          expect(got.recipe, said).toBe(fixture.recipe);
          expect(got.candidate.amount, said).toBe(minor);
        },
      ),
      { numRuns: RUNS, seed: SEED },
    );
  });
});

// The rest of what a message says, changed the same way: where the message
// writes it, another value goes, and the read must give exactly that.
type Said = { index: number; text: string };

function swapped(message: string, at: Said, text: string): string {
  return (
    message.slice(0, at.index) + text + message.slice(at.index + at.text.length)
  );
}

function minorOf(whole: string, cents: string): number {
  return Number(whole.replaceAll(/[, ]/g, "")) * 100 + Number(cents);
}

// The one amount in the message with this value, but the transaction's own
// amount or cost, so a change there can only mean that one.
function balanceIn(f: Fixture): (Said & { mark: string }) | undefined {
  const c = f.candidate!;
  if (c.balanceAfter === null || c.balanceAfter < 0) return undefined;
  if (c.balanceAfter === c.amount || c.balanceAfter === c.fee) return undefined;
  const found = [...f.message.matchAll(AMOUNT)].filter(
    (m) => minorOf(m[3], m[4]) === c.balanceAfter,
  );
  if (found.length !== 1) return undefined;
  const [m] = found;
  return { index: m.index, text: m[0], mark: `${m[1]}${m[2]}` };
}

// "Transaction cost, Ksh7.00", "Transaction cost Ksh.0.00".
const COST =
  /(cost,? ?(?:Ksh|KES)\.?)(\s?)(\d{1,3}(?:,\d{3})+|\d+)\.(\d{2})\b/gi;

function costIn(f: Fixture): (Said & { mark: string }) | undefined {
  const c = f.candidate!;
  const found = [...f.message.matchAll(COST)];
  if (found.length !== 1) return undefined;
  const [m] = found;
  if (minorOf(m[3], m[4]) !== (c.fee ?? 0)) return undefined;
  return { index: m.index, text: m[0], mark: `${m[1]}${m[2]}` };
}

// "4/10/26 at 4:39 PM" (M-PESA), "2026-11-01 13:46:26" (Equity).
const SHORT_DATE =
  /\b(\d{1,2})\/(\d{1,2})\/(\d{2})( at)? (\d{1,2}):(\d{2}) (AM|PM)/g;
const LONG_DATE = /\b(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})\b/g;

type Clock = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (t: Clock) =>
  `${t.year}-${pad(t.month)}-${pad(t.day)}T${pad(t.hour)}:${pad(t.minute)}:${pad(t.second)}+03:00`;

// The date and time the transaction's own, and how to write another.
function dateIn(
  f: Fixture,
): (Said & { write: (t: Clock) => string; seconds: boolean }) | undefined {
  const wanted = f.candidate!.occurredAt;
  for (const m of f.message.matchAll(SHORT_DATE)) {
    const hour12 = Number(m[5]);
    const hour = (hour12 % 12) + (m[7] === "PM" ? 12 : 0);
    const t = {
      year: 2000 + Number(m[3]),
      month: Number(m[2]),
      day: Number(m[1]),
      hour,
      minute: Number(m[6]),
      second: 0,
    };
    if (iso(t) !== wanted) continue;
    const padded = m[1].length === 2 && m[1].startsWith("0");
    return {
      index: m.index,
      text: m[0],
      seconds: false,
      write: (n) =>
        `${padded ? pad(n.day) : n.day}/${padded ? pad(n.month) : n.month}/${pad(n.year % 100)}${m[4] ?? ""} ${n.hour % 12 || 12}:${pad(n.minute)} ${n.hour < 12 ? "AM" : "PM"}`,
    };
  }
  for (const m of f.message.matchAll(LONG_DATE)) {
    const [, y, mo, d, h, mi, se] = m.map(Number);
    const t = { year: y, month: mo, day: d, hour: h, minute: mi, second: se };
    if (iso(t) !== wanted) continue;
    return {
      index: m.index,
      text: m[0],
      seconds: true,
      write: (n) =>
        `${n.year}-${pad(n.month)}-${pad(n.day)} ${pad(n.hour)}:${pad(n.minute)}:${pad(n.second)}`,
    };
  }
  return undefined;
}

const TRANSACTIONS = PLUGINS.flatMap((p) =>
  p.fixtures
    .filter((f) => f.result === "transaction" && f.candidate)
    .map((f) => ({ plugin: p, fixture: f })),
);
const BALANCED = TRANSACTIONS.filter(({ fixture }) => balanceIn(fixture));
const COSTED = TRANSACTIONS.filter(({ fixture }) => costIn(fixture));
const DATED = TRANSACTIONS.filter(({ fixture }) => dateIn(fixture));

const money = fc.oneof(
  fc.integer({ min: 0, max: 99_999 }),
  fc.integer({ min: 0, max: 1_000_000_000 }),
  fc.constantFrom(0, 1, 99, 100, 100_000, 999_999_999),
);

// A changed message, read as its own transaction must be: the same recipe.
function readAs(
  p: Plugin,
  fixture: Fixture,
  message: string,
  now: Date = arrivedAt(fixture),
) {
  const got = readChecked(p, message, now);
  const said = `${p.name} ${fixture.name}: ${message}`;
  expect(got.result, said).toBe("transaction");
  if (got.result !== "transaction") throw new Error(said);
  expect(got.recipe, said).toBe(fixture.recipe);
  return { candidate: got.candidate, said };
}

describe("what else a message says", () => {
  it("has fixtures to change", () => {
    expect(BALANCED.length).toBeGreaterThan(10);
    expect(COSTED.length).toBeGreaterThan(10);
    expect(DATED.length).toBeGreaterThan(10);
  });

  it("reads any balance after, as the message says it (property)", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...BALANCED),
        money,
        fc.nat(),
        ({ plugin: p, fixture }, minor, pick) => {
          const all = separators(p);
          const at = balanceIn(fixture)!;
          const message = swapped(
            fixture.message,
            at,
            `${at.mark}${written(minor, all[pick % all.length])}`,
          );
          const { candidate, said } = readAs(p, fixture, message);
          expect(candidate.balanceAfter, said).toBe(minor);
          expect(candidate.amount, said).toBe(fixture.candidate!.amount);
        },
      ),
      { numRuns: RUNS, seed: SEED },
    );
  });

  it("reads any cost, none when it's 0 (property)", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...COSTED),
        money,
        fc.nat(),
        ({ plugin: p, fixture }, minor, pick) => {
          const all = separators(p);
          const at = costIn(fixture)!;
          const message = swapped(
            fixture.message,
            at,
            `${at.mark}${written(minor, all[pick % all.length])}`,
          );
          const { candidate, said } = readAs(p, fixture, message);
          expect(candidate.fee, said).toBe(minor === 0 ? null : minor);
          expect(candidate.amount, said).toBe(fixture.candidate!.amount);
        },
      ),
      { numRuns: RUNS, seed: SEED },
    );
  });

  it("reads any date and time, as the message says it (property)", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...DATED),
        fc
          .date({
            min: new Date("2020-01-01T00:00:00Z"),
            max: new Date("2049-12-31T23:59:59Z"),
            noInvalidDate: true,
          })
          .map((d): Clock => {
            const local = new Date(d.getTime() + 3 * 3_600_000);
            return {
              year: local.getUTCFullYear(),
              month: local.getUTCMonth() + 1,
              day: local.getUTCDate(),
              hour: local.getUTCHours(),
              minute: local.getUTCMinutes(),
              second: local.getUTCSeconds(),
            };
          }),
        ({ plugin: p, fixture }, clock) => {
          const at = dateIn(fixture)!;
          const t = { ...clock, second: at.seconds ? clock.second : 0 };
          const message = swapped(fixture.message, at, at.write(t));
          // It came a minute after, as messages do.
          const came = new Date(Date.parse(iso(t)) + 60_000);
          const { candidate, said } = readAs(p, fixture, message, came);
          expect(candidate.occurredAt, said).toBe(iso(t));
        },
      ),
      { numRuns: RUNS, seed: SEED },
    );
  });
});
