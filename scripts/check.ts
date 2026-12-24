import { testFolder, type Checked } from "@aurelwallet/plugin";

import { plugin } from "./plugins.ts";

export { arrivedAt, type Fixture } from "@aurelwallet/plugin";

// Checks one plugin as publishing will, and runs its fixtures: what
// `pnpm test` and `pnpm plugin:publish` both run.
export function checkPlugin(id: string): Checked | null {
  const found = plugin(id);
  return found && testFolder(found);
}
