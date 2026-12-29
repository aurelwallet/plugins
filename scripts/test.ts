import { checkPlugin } from "./check.ts";
import { allPluginIds } from "./plugins.ts";

// Checks every plugin and runs its fixtures; any failure fails the run.
const failed = allPluginIds().filter((id) => !checkPlugin(id));
process.exitCode = failed.length > 0 ? 1 : 0;
