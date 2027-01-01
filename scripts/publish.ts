import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { packText } from "@aurelwallet/plugin";

import { allPluginIds, folder, plugin, ROOT } from "./plugins.ts";

// pnpm plugin:publish <id>: checks the plugin, runs its fixtures and sends
// its packed file with AUREL_PUBLISH_KEY to AUREL_API, from .env.local. Only
// Aurel's team has a server and a key to publish with.
// --live is the Publish plugins workflow's, on a push to main. The plugin
// must be committed as it is, so what users get is in git history, unless
// AUREL_API is this machine or --force is given.

const args = process.argv.slice(2);
const live = args.includes("--live");
const force = args.includes("--force");
const [id] = args.filter((arg) => !arg.startsWith("--"));
if (!id || !allPluginIds().includes(id)) {
  console.error(`Usage: pnpm plugin:publish <${allPluginIds().join("|")}>`);
  process.exit(1);
}
const envFile = join(ROOT, ".env.local");
if (!live && existsSync(envFile)) process.loadEnvFile(envFile);
const found = plugin(id);
const packed = found && packText(found);
if (!packed) {
  console.error(`${id}: not published`);
  process.exit(1);
}

const api = (
  process.env.AUREL_API ?? (live ? "" : "http://localhost:3000")
).replace(/\/$/, "");
const token = process.env.AUREL_PUBLISH_KEY;
if (!token) {
  console.error(
    live
      ? `${id}: plugins reach users by a push to main`
      : `${id}: set AUREL_PUBLISH_KEY in .env.local`,
  );
  process.exit(1);
}
if (!api) {
  console.error(`${id}: set AUREL_API`);
  process.exit(1);
}
const local = ["localhost", "127.0.0.1"].includes(
  URL.parse(api)?.hostname ?? "",
);
if (!local && !force) {
  const changes = execFileSync(
    "git",
    ["status", "--porcelain", "--", folder(id)],
    { encoding: "utf8" },
  ).trim();
  if (changes) {
    console.error(
      `${id}: commit it first, or pass --force; only what's in git is published to users`,
    );
    process.exit(1);
  }
}

const sha256 = createHash("sha256").update(packed.text).digest("hex");

let response: Response;
let text: string;
try {
  response = await fetch(`${api}/publish/v1/plugins/${id}/versions`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ file: packed.text }),
  });
  text = await response.text();
} catch (error) {
  console.error(`${id}: ${(error as Error).message}`);
  process.exit(2);
}
let body = null;
try {
  body = text ? JSON.parse(text) : null;
} catch {}
if (response.status !== 201) {
  console.error(
    `${id}: the server refused it (${response.status}) ${body?.code ?? ""}`,
  );
  console.error(`  ${body?.message ?? ""}`);
  for (const problem of body?.problems ?? []) console.error(`  - ${problem}`);
  // For the publish workflow: 3 when this version is out already, with
  // other content; 2 when the server may just be older (its new version
  // not out yet) or couldn't be reached, worth trying again; else 1.
  const code = body?.code as string | undefined;
  process.exitCode =
    code === "PLUGIN_VERSION_NOT_HIGHER"
      ? 3
      : code === "PLUGIN_FILE_INVALID" ||
          code === "PLUGIN_MANIFEST_INVALID" ||
          code === "PLUGIN_RECIPES_INVALID" ||
          response.status >= 500
        ? 2
        : 1;
} else if (body?.sha256 !== sha256) {
  console.error(
    `${id} ${body?.version} is out, but not as this file: the server has ${body?.sha256}, this is ${sha256}`,
  );
  process.exitCode = 1;
} else {
  console.log(
    `${id} ${body.version} published to ${api} (sha256 ${sha256.slice(0, 12)}…)`,
  );
}
