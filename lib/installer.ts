import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { colors as c } from "@jsr/cliffy__ansi/colors";
import { log } from "./log.ts";
import {
  ConfigSrcSchema,
  type ConfigSrc,
  type DotfileManifest,
  getAvailableManifests,
} from "./manifest.ts";
import { ensureExecutable, runShellCommand } from "./shell.ts";
import { exists, performFileOperation, resolveHomePath } from "./fs.ts";
import { detectDistro } from "./distro.ts";

/**
 * Shared install core used by both the default CLI (`actions/install.ts`)
 * and the interactive TUI (`--tui`). Presentation differs (log reporter vs
 * prompts); selection, build, and file-operation semantics live only here.
 */

export interface InstallPlanOptions {
  names?: string[];
  tags?: string[];
  exclude?: string[];
  sort?: "priority" | "name";
  source?: string;
}

export interface InstallPlan {
  machineId: string;
  autoTags: string[];
  entries: DotfileManifest[];
}

export async function buildInstallPlan(
  opts: InstallPlanOptions = {},
): Promise<InstallPlan> {
  const machineId = await detectDistro();
  const autoTags = opts.tags ?? [machineId, "*"];
  const all = await getAvailableManifests(
    opts.sort ?? "priority",
    opts.names ?? [],
    opts.source,
  );
  const filteredByTags = opts.tags?.length
    ? all.filter((x) =>
        x.configs?.some((v) => v.tags.some((z) => autoTags.includes(z))),
      )
    : all;
  const entries = opts.exclude?.length
    ? filteredByTags.filter((x) => !opts.exclude?.includes(x.name))
    : filteredByTags;
  return { machineId, autoTags, entries };
}

/**
 * Retrieves the build commands for a given component based on the machine ID.
 * Both channels are included, in order: (1) manifest builds for the distro
 * (falling back to builds["*"]), (2) files in builds/ matching the distro.
 */
export async function getComponentBuilds(
  machineId: string,
  man: DotfileManifest,
  source?: string,
  dryRun = false,
): Promise<string[]> {
  // Copy: callers (e.g. TUI preview) may call this more than once per manifest.
  const commands = [...((man.builds as any)?.[machineId] || man.builds?.["*"] || [])];
  const buildsDir = source
    ? join(source, man.name, "builds")
    : join("./components", man.name, "builds");
  const fullPath = resolveHomePath(buildsDir);

  if (!(await exists(fullPath))) {
    return commands;
  }

  for (const entry of await readdir(fullPath, { withFileTypes: true })) {
    const matched = entry.name.split(".")[0] === machineId;
    if (!entry.isFile() || !matched) continue;
    const filePath = `${fullPath}/${entry.name}`;
    // A dry-run must stay read-only: simulating a build shouldn't chmod anything.
    if (!dryRun) await ensureExecutable(filePath);
    commands.push(`bash -c "${filePath}"`);
  }

  return commands;
}

export interface InstallExecOptions {
  source?: string;
  tags?: string[];
  dryRun: boolean;
  force: boolean;
  skipBuilds: boolean;
  skipFiles: boolean;
  /** Per-config force decisions (TUI prompts); keyed by forceDecisionKey(). */
  forceDecisions?: ReadonlyMap<string, boolean>;
  /** Suppress lib-level logs (runShellCommand/performFileOperation); reporter speaks instead. */
  quiet?: boolean;
}

export function forceDecisionKey(
  entryName: string,
  config: Pick<ConfigSrc, "from" | "to">,
): string {
  return `${entryName}\0${config.from}\0${config.to}`;
}

export interface InstallReporter {
  onBuildsSkipped?(entry: DotfileManifest): void;
  onBuildsStart?(entry: DotfileManifest): void;
  onNoBuildCommands?(entry: DotfileManifest): void;
  onBuildCommand?(entry: DotfileManifest, cmd: string, dryRun: boolean): void;
  onBuildFailed?(entry: DotfileManifest, msg: string): void;
  onConfigsSkipped?(entry: DotfileManifest, reason: "skipFiles" | "noConfigs"): void;
  onConfigsStart?(entry: DotfileManifest): void;
  onConfigPlanned?(entry: DotfileManifest, config: ConfigSrc): void;
  onConfigDone?(entry: DotfileManifest, config: ConfigSrc): void;
  onComponentConfigsDone?(entry: DotfileManifest): void;
  onConfigFailed?(entry: DotfileManifest, msg: string): void;
}

export interface ComponentInstallResult {
  name: string;
  buildCommands: number;
  buildError?: string;
  configsPlanned: number;
  configsDone: number;
  configsSkippedExisting: number;
  configError?: string;
}

async function executeBuilds(
  machineId: string,
  entry: DotfileManifest,
  opts: InstallExecOptions,
  reporter: InstallReporter,
  result: ComponentInstallResult,
) {
  if (opts.skipBuilds) {
    reporter.onBuildsSkipped?.(entry);
    return;
  }

  reporter.onBuildsStart?.(entry);

  try {
    const commands = await getComponentBuilds(machineId, entry, opts.source, opts.dryRun);
    if (!commands?.length) {
      reporter.onNoBuildCommands?.(entry);
      return;
    }
    result.buildCommands = commands.length;

    for await (const cmd of commands) {
      reporter.onBuildCommand?.(entry, cmd, opts.dryRun);
      await runShellCommand(cmd, opts.dryRun, { quiet: opts.quiet });
    }
  } catch (error) {
    const e = error instanceof Error ? error.message : JSON.stringify(error);
    result.buildError = e;
    reporter.onBuildFailed?.(entry, e);
  }
}

async function executeConfigs(
  machineId: string,
  entry: DotfileManifest,
  opts: InstallExecOptions,
  reporter: InstallReporter,
  result: ComponentInstallResult,
) {
  try {
    const configs = entry.configs;

    if (opts.skipFiles) {
      reporter.onConfigsSkipped?.(entry, "skipFiles");
      return;
    }

    if (!configs?.length) {
      reporter.onConfigsSkipped?.(entry, "noConfigs");
      return;
    }

    reporter.onConfigsStart?.(entry);

    for await (const rawConfig of configs) {
      const config = ConfigSrcSchema.parse(rawConfig);

      const selectedTags = opts.tags ?? [machineId, "*"];
      const hasTagged = config.tags.some((x) => selectedTags.includes(x));
      if (!hasTagged) continue;

      result.configsPlanned++;
      reporter.onConfigPlanned?.(entry, config);

      if (opts.dryRun || !opts.source) continue;

      const decision = opts.forceDecisions?.get(forceDecisionKey(entry.name, config));
      const force = decision ?? opts.force;
      const performed = await performFileOperation(opts.source, entry.name, config, force, {
        quiet: opts.quiet,
      });
      if (performed) {
        result.configsDone++;
        reporter.onConfigDone?.(entry, config);
      } else {
        result.configsSkippedExisting++;
      }
    }

    reporter.onComponentConfigsDone?.(entry);
  } catch (err) {
    const msg =
      err instanceof Error
        ? `Failed to install config for "${entry.name}". ${err.message}`
        : `An error occured when installing config for "${entry.name}"`;
    result.configError = msg;
    reporter.onConfigFailed?.(entry, msg);
  }
}

export async function executeInstallPlan(
  plan: InstallPlan,
  opts: InstallExecOptions,
  reporter: InstallReporter = {},
): Promise<ComponentInstallResult[]> {
  const results: ComponentInstallResult[] = [];
  for await (const entry of plan.entries) {
    const result: ComponentInstallResult = {
      name: entry.name,
      buildCommands: 0,
      configsPlanned: 0,
      configsDone: 0,
      configsSkippedExisting: 0,
    };
    await executeBuilds(plan.machineId, entry, opts, reporter, result);
    await executeConfigs(plan.machineId, entry, opts, reporter, result);
    results.push(result);
  }
  return results;
}

/** The CLI's presentation of install events — exactly the pre-extraction log output. */
export const cliInstallReporter: InstallReporter = {
  onBuildsSkipped(entry) {
    log.skip(`${c.yellow("--skip-builds")} for ${c.green(entry.name)}...`);
  },
  onBuildsStart(entry) {
    log.title(`Installing component ${c.green(entry.name)}...`);
  },
  onNoBuildCommands(entry) {
    log.skip(`${c.green(entry.name)} has no build commands.`);
  },
  onBuildFailed(entry, msg) {
    log.error(`Failed to execute builds for ${c.green(entry.name)}`, msg);
  },
  onConfigsSkipped(entry, reason) {
    if (reason === "skipFiles") {
      log.skip(
        `Component: ${c.green(entry.name)}. ${c.yellow("--skip-files")} specified`,
      );
    } else {
      log.skip(`Component: ${entry.name} has no configs provided`);
    }
  },
  onConfigsStart() {
    log.info("Configurations:");
  },
  onConfigPlanned(_entry, config) {
    const icon = config.method === "symlink" ? "🔗" : "📄";
    console.log(
      `${icon} ${config.method.toUpperCase()}: ${c.yellow(config.from)} → ${c.green(config.to)}`,
    );
  },
  onComponentConfigsDone(entry) {
    log.success(`✔ Config: '${entry.name}' installed!`);
  },
  onConfigFailed(_entry, msg) {
    log.error(msg);
  },
};
