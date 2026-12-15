import z from "zod/v4";
import type { ArgumentValue } from "@jsr/cliffy__command";
import { colors as c } from "@jsr/cliffy__ansi/colors";
import { log } from "../lib/log.ts";
import { printComponentsSummaries } from "../lib/manifest.ts";
import {
  buildInstallPlan,
  cliInstallReporter,
  executeInstallPlan,
} from "../lib/installer.ts";
import { strListToArray } from "../lib/string.ts";

export { getComponentBuilds } from "../lib/installer.ts";

/**
 * Schema for validating the flags passed to the install action.
 */
const schemaActionInstall = z.object({
  tags: z.string().optional().transform(strListToArray),
  exclude: z.string().optional().transform(strListToArray),
  sort: z.enum(["priority", "name"]).optional().default("priority"),
  dryRun: z.coerce.boolean().default(false),
  force: z.coerce.boolean().default(false),
  skipBuilds: z.coerce.boolean().default(false),
  skipFiles: z.coerce.boolean().default(false),
  source: z.string().optional(),
});

/**
 * Type definition for the validated flags of the install action.
 */
type Flags = z.infer<typeof schemaActionInstall>;

/**
 * Main runner function for the install action.
 * Parses flags, then delegates selection + execution to the shared core
 * in lib/installer.ts (also used by the `--tui` flow), keeping this
 * action purely the CLI presentation: title, table, and log output.
 *
 * @param rawFlags - Raw flags object from the command line.
 * @param args - Additional arguments (component names) from the command line.
 */
const actionInstallComponents = async (
  rawFlags: unknown,
  ...args: ArgumentValue["name"][]
) => {
  const cmpNames = [...args].filter((x) => typeof x === "string");
  const f: Flags = schemaActionInstall.parse(rawFlags);

  if (f.skipFiles && f.skipBuilds) {
    log.error("Can't use --skip-files and --skip-builds together.");
    process.exit(1);
  }

  const plan = await buildInstallPlan({
    names: cmpNames,
    tags: f.tags,
    exclude: f.exclude,
    sort: f.sort,
    source: f.source,
  });

  let msg = "Following component(s) will be installed.";
  if (plan.entries.length) {
    msg += ` Tags: ${c.yellow(plan.autoTags.join(",").replace(",*", ""))}`;
  }
  if (f.exclude?.length) {
    msg += ` | Excluded: ${c.yellow(f.exclude.join(","))}`;
  }

  log.title(msg);
  printComponentsSummaries(plan.entries, "table");

  await executeInstallPlan(
    plan,
    {
      source: f.source,
      tags: f.tags,
      dryRun: f.dryRun,
      force: f.force,
      skipBuilds: f.skipBuilds,
      skipFiles: f.skipFiles,
    },
    cliInstallReporter,
  );
};

/**
 * Exports for the install action, including its schema and runner function.
 */
export const ActionInstall = {
  Schema: schemaActionInstall,
  Runner: actionInstallComponents,
};
