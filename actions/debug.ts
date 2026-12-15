import { colors } from "@jsr/cliffy__ansi/colors";
import { log } from "../lib/log.ts";
import { resolveManifest } from "../lib/manifest.ts";
import { getComponentBuilds } from "../lib/installer.ts";
import z from "zod/v4";

/**
 * Schema for validating the flags passed to the debug action.
 */
const schemaActionDebug = z.object({
  id: z.string().default("nobara"), // Default value for --id
  source: z.string(),
});

/**
 * Type definition for the validated flags of the debug action.
 */
type Flags = z.infer<typeof schemaActionDebug>;

/**
 * Action to display debugging information for a specific component.
 * It resolves and prints the component's manifest and build commands.
 *
 * @param rawFlags - Raw flags object from the command line.
 * @param cmpName - The name of the component to debug.
 */
const actionDebugComponent = async (rawFlags: unknown, cmpName: string) => {
  const flags: Flags = schemaActionDebug.parse(rawFlags);

  try {
    log.info(`Debugging component: ${colors.green(cmpName)}`);
    log.info(`Simulated Machine ID: ${colors.yellow(flags.id)}`);

    const manifest = await resolveManifest(cmpName, flags.source);
    log.info("Resolved Manifest:");
    console.log(colors.yellow(JSON.stringify(manifest, null, 2)));

    log.info(`Build Commands for "${flags.id}" (if any):`);
    const builds = await getComponentBuilds(flags.id, manifest, flags.source, true);
    if (builds.length) {
      builds.forEach((cmd) => console.log(`    - ${cmd}`));
    } else {
      log.info(`No build commands found for "${flags.id}".`);
    }
  } catch (error) {
    const msg = error instanceof Error ? error.message : JSON.stringify(error);
    log.error(`Failed to debug component ${colors.green(cmpName)}: ${msg}`);
  }
};

/**
 * Exports for the debug action, including its schema and runner function.
 */
export const ActionDebug = {
  Schema: schemaActionDebug,
  Runner: actionDebugComponent,
};
