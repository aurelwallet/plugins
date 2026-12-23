import { checkPlugin } from "./check.ts";
import { pluginIds } from "./plugins.ts";

// Checks every plugin and runs its fixtures; any failure fails the run.
const failed = pluginIds().filter((id) => !checkPlugin(id));
process.exitCode = failed.length > 0 ? 1 : 0;
