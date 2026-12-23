import { execFileSync } from "node:child_process";
import { createHash, createPublicKey, verify } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PLUGIN_PUBLIC_KEYS, pluginDigest } from "@aurelwallet/plugin-kit";

import { checkPlugin } from "./check.ts";
import { folder, pluginIds, ROOT } from "./plugins.ts";

// pnpm plugin:publish <id>: checks the plugin and runs its fixtures, then
// publishes it as a new version to a local server, the one in .env.local,
// with AUREL_API and AUREL_TOKEN, an admin's session token there (from POST
// /auth/login). With --live it goes to users: the Publish plugins workflow
// does that on a push to main, with AUREL_API and AUREL_PUBLISH_KEY, and the
// plugin must be committed as it is, so what users get is in git history.

const args = process.argv.slice(2);
const live = args.includes("--live");
const [id] = args.filter((arg) => arg !== "--live");
if (!id || !pluginIds().includes(id)) {
  console.error(`Usage: pnpm plugin:publish <${pluginIds().join("|")}>`);
  process.exit(1);
}
// The key the app it's published for trusts: the dev app's, or the store
// app's.
const trustedKey = PLUGIN_PUBLIC_KEYS[live ? "prod" : "dev"];
const envFile = join(ROOT, ".env.local");
if (!live && existsSync(envFile)) process.loadEnvFile(envFile);
if (live) {
  const changes = execFileSync(
    "git",
    ["status", "--porcelain", "--", folder(id)],
    { encoding: "utf8" },
  ).trim();
  if (changes) {
    console.error(
      `${id}: commit it first; only what's in git is published to users`,
    );
    process.exit(1);
  }
}
const checked = checkPlugin(id);
if (!checked) {
  console.error(`${id}: not published`);
  process.exit(1);
}

const api = (
  process.env.AUREL_API ?? (live ? "" : "http://localhost:3000")
).replace(/\/$/, "");

async function post(path: string, body: unknown, token?: string) {
  const response = await fetch(`${api}${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

// What the fixtures just passed on.
function testedSha256(): string {
  return createHash("sha256")
    .update(pluginDigest(checked!.manifest, checked!.compiled), "utf8")
    .digest("hex");
}

// Whether the server signed it with the key that app trusts, over
// what this script sent (the server's normalised manifest digests the same).
function verifies(sha256: string, signature: string): boolean {
  const key = createPublicKey({
    key: Buffer.concat([
      Buffer.from("302a300506032b6570032100", "hex"),
      Buffer.from(trustedKey, "base64"),
    ]),
    format: "der",
    type: "spki",
  });
  return (
    sha256 === testedSha256() &&
    verify(null, Buffer.from(sha256), key, Buffer.from(signature, "base64"))
  );
}

const token = live ? process.env.AUREL_PUBLISH_KEY : process.env.AUREL_TOKEN;
if (!token) {
  console.error(
    live
      ? `${id}: plugins reach users by a push to main`
      : `${id}: set AUREL_TOKEN in .env.local, an admin's token`,
  );
  process.exit(1);
}
if (!api) {
  console.error(`${id}: set AUREL_API`);
  process.exit(1);
}

try {
  // Sent as written: the server checks and normalises it again.
  const manifest = JSON.parse(
    readFileSync(join(folder(id), "plugin.json"), "utf8"),
  );
  const result = await post(
    live
      ? `/publish/v1/plugins/${id}/versions`
      : `/admin/v1/plugins/${id}/versions`,
    { manifest, source: checked.source, sha256: testedSha256() },
    token,
  );
  if (result.status !== 201) {
    console.error(
      `${id}: the server refused it (${result.status}) ${result.body?.code ?? ""}`,
    );
    console.error(`  ${result.body?.message ?? ""}`);
    for (const problem of result.body?.problems ?? [])
      console.error(`  - ${problem}`);
    // For the publish workflow: 3 when this version is out already, with
    // other content; 2 when the server may just be older (core not yet
    // deployed), worth trying again; else 1.
    const code = result.body?.code as string | undefined;
    process.exitCode =
      code === "PLUGIN_VERSION_NOT_HIGHER"
        ? 3
        : code === "PLUGIN_COMPILED_DIFFERENTLY" ||
            code === "PLUGIN_MANIFEST_INVALID" ||
            code === "PLUGIN_RECIPES_INVALID" ||
            result.status >= 500
          ? 2
          : 1;
  } else if (!verifies(result.body.sha256, result.body.signature)) {
    console.error(
      `${id} ${result.body.version} was published, but its signature doesn't match PLUGIN_PUBLIC_KEYS.${live ? "prod" : "dev"}: is that server's AUREL_PLUGIN_SIGNING_KEY the right key? Withdraw it.`,
    );
    process.exitCode = 1;
  } else {
    console.log(
      `${id} ${result.body.version} published to ${api} (sha256 ${result.body.sha256.slice(0, 12)}…)`,
    );
  }
} catch (error) {
  console.error(`${id}: ${(error as Error).message}`);
  process.exitCode = 1;
}
