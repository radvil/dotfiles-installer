import { lstat, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { Checkbox } from "@jsr/cliffy__prompt/checkbox";
import { Confirm } from "@jsr/cliffy__prompt/confirm";
import { Input } from "@jsr/cliffy__prompt/input";
import { Select } from "@jsr/cliffy__prompt/select";
import {
  buildInstallPlan,
  executeInstallPlan,
  forceDecisionKey,
  getComponentBuilds,
  type InstallReporter,
} from "../lib/installer.ts";
import { exists, getResolvedConfigPaths } from "../lib/fs.ts";
import type { DotfileManifest } from "../lib/manifest.ts";
import { Table } from "@jsr/cliffy__table";

/**
 * Interactive, beginner-friendly front-end over the shared install core
 * (lib/installer.ts). Entered only via the sole argument `dotbox --tui`;
 * the flag CLI remains the default mode and is unchanged.
 *
 * Flow: welcome → find/confirm dotfiles folder → pick components →
 * per-file replace questions (only where needed) → preview-or-real choice →
 * plain-language summary → final confirmation → execute → plain report.
 * Nothing executes before the final confirmation.
 */

/**
 * Parses the `--tui` argument combination. Allowed: `--tui`, optionally plus
 * exactly one `--source <path>` / `--source=<path>` / `-s <path>` / `-s<path>`
 * and/or one `--dry-run`, in any order. Anything else returns null (usage error).
 */
export function parseTuiArgs(argv: string[]): { source?: string; dryRun: boolean } | null {
  let source: string | undefined;
  let sawTui = false;
  let dryRun = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--tui") {
      if (sawTui) return null;
      sawTui = true;
    } else if (arg === "--dry-run") {
      if (dryRun) return null;
      dryRun = true;
    } else if (arg === "--source" || arg === "-s") {
      if (source !== undefined || i + 1 >= argv.length) return null;
      source = argv[++i];
    } else if (arg.startsWith("--source=")) {
      if (source !== undefined) return null;
      source = arg.slice("--source=".length);
      if (!source) return null;
    } else if (arg.startsWith("-s") && arg.length > 2) {
      if (source !== undefined) return null;
      source = arg.slice(2);
    } else {
      return null;
    }
  }
  return sawTui ? { source, dryRun } : null;
}

/** One checkbox row label with name/priority/description in aligned columns. */
export function formatComponentOption(
  entry: DotfileManifest,
  nameWidth: number,
  priorityWidth: number,
): string {
  const prio = entry.priority !== undefined ? String(entry.priority) : "—";
  return `${entry.name.padEnd(nameWidth)}  ${prio.padStart(priorityWidth)}  ${entry.description ?? ""}`.trimEnd();
}

function renderTable(headers: string[], rows: string[][], flexShrink: number[] = []) {
  const table = new Table().header(headers).border(true).body(rows);
  const cols = process.stdout.columns;
  if (cols) table.maxWidth(cols).flexShrink(flexShrink.length ? flexShrink : 1);
  table.render();
}

async function folderHasComponents(dir: string): Promise<boolean> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return false;
  }
  for (const entry of entries) {
    if (entry.isDirectory() && (await exists(join(dir, entry.name, "manifest.jsonc")))) {
      return true;
    }
  }
  return false;
}

async function findSourceCandidates(): Promise<string[]> {
  const cwd = process.cwd();
  const candidates = [
    resolve(cwd, "..", "dotfiles"),
    resolve(cwd, "dotfiles"),
    resolve(cwd, "components"),
    cwd,
  ].filter((v, i, a) => a.indexOf(v) === i);
  const found: string[] = [];
  for (const dir of candidates) {
    if (await folderHasComponents(dir)) found.push(dir);
  }
  return found;
}

async function askForSource(): Promise<string | null> {
  const candidates = await findSourceCandidates();

  if (candidates.length === 1) {
    const use = await Confirm.prompt({
      message: `I found your dotfiles at "${candidates[0]}". Use this folder?`,
      default: true,
    });
    if (use) return candidates[0];
  } else if (candidates.length > 1) {
    return await Select.prompt<string>({
      message: "Where are your dotfiles?",
      options: candidates.map((dir) => ({ name: dir, value: dir })),
    });
  }

  // Nothing found automatically: ask, and keep asking until it exists (or give up).
  for (;;) {
    const answer = await Input.prompt({
      message: "Where are your dotfiles? (folder containing the components)",
      default: "../dotfiles",
    });
    const dir = resolve(process.cwd(), answer.trim());
    if (await folderHasComponents(dir)) return dir;
    console.log(`\nI couldn't find any components in "${dir}".`);
    const retry = await Confirm.prompt({
      message: "Try a different folder?",
      default: true,
    });
    if (!retry) return null;
  }
}

export async function runTui(sourceHint?: string, forceDryRun = false): Promise<number> {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    console.error(
      "The interactive mode needs a real terminal.\n" +
        "Open a terminal window and run:  dotbox --tui\n" +
        "Or use the regular commands:  dotbox list  /  dotbox install <component>",
    );
    return 2;
  }

  // In cooked mode Ctrl-C arrives as SIGINT; in raw prompt mode Cliffy exits 130 itself.
  process.once("SIGINT", () => {
    console.log("\nCancelled — nothing further was changed. Bye!");
    process.exit(130);
  });

  try {
    console.log("Welcome to dotbox! 👋");
    console.log("This will install your dotfiles step by step. Nothing changes until you say so at the end.");
    console.log("You can quit at any time with Ctrl-C.");
    if (forceDryRun) {
      console.log("Preview mode (--dry-run): you'll see exactly what would happen — nothing will change.\n");
    } else {
      console.log();
    }

    let source: string | null;
    if (sourceHint !== undefined) {
      const dir = resolve(process.cwd(), sourceHint);
      if (!(await folderHasComponents(dir))) {
        console.error(
          `I couldn't find any components in "${dir}".\n` +
            "Check the --source path, or run `dotbox --tui` without it and I'll find your dotfiles for you.",
        );
        return 2;
      }
      console.log(`Using your dotfiles folder: ${dir}\n`);
      source = dir;
    } else {
      source = await askForSource();
    }
    if (!source) {
      console.log("\nOkay — nothing was changed. Bye!");
      return 0;
    }

    const allPlan = await buildInstallPlan({ source, sort: "priority" });
    if (!allPlan.entries.length) {
      console.log(`\nNo components found in "${source}". Check the folder and try again.`);
      return 1;
    }
    // Toggle rows keep aligned name/priority/description while choosing.
    const nameWidth = Math.max(...allPlan.entries.map((e) => e.name.length));
    const priorityWidth = Math.max(
      ...allPlan.entries.map((e) => String(e.priority ?? "—").length),
    );
    const picked = await Checkbox.prompt<string>({
      message: "Which components do you want to install? (Space to toggle, Enter to continue)",
      minOptions: 1,
      options: allPlan.entries.map((entry) => ({
        name: formatComponentOption(entry, nameWidth, priorityWidth),
        value: entry.name,
        // Pre-select installable ones; user can deselect anything.
        checked: Boolean(entry.configs?.length || Object.values(entry.builds ?? {}).flat().length),
      })),
    });

    // Hide the submitted text-mode toggle list; the table below is the only record.
    process.stdout.write("\x1b[3J\x1b[2J\x1b[H");

    const plan = await buildInstallPlan({
      source,
      names: [...picked],
      sort: "priority",
    });

    // After submitting the toggle list, confirm the selection as a table.
    console.log("\nYou selected:");
    renderTable(
      ["Component", "Priority", "Description"],
      plan.entries.map((entry) => [
        entry.name,
        entry.priority !== undefined ? String(entry.priority) : "—",
        entry.description ?? "—",
      ]),
      [0, 0, 1],
    );

    // Build the preview + ask only where a real decision is needed.
    const forceDecisions = new Map<string, boolean>();
    const planRows: string[][] = [];
    let anyBuilds = false;

    for (const entry of plan.entries) {
      const builds = await getComponentBuilds(plan.machineId, entry, source, true);
      if (builds.length) anyBuilds = true;

      const fileLines: string[] = [];
      const existingLines: string[] = [];
      for (const cfg of entry.configs ?? []) {
        if (!cfg.tags.some((t) => [plan.machineId, "*"].includes(t))) continue;
        const { to } = getResolvedConfigPaths(source, entry.name, cfg);
        const existsDest = (await lstat(to).catch(() => null)) !== null;
        const verb = cfg.method === "symlink" ? "link" : "copy";
        fileLines.push(`${verb}: ${cfg.from} -> ${to}`);
        if (existsDest) {
          existingLines.push(to);
          if (forceDryRun) continue;
          const replace = await Confirm.prompt({
            message: `"${to}" already exists. Replace it for ${entry.name}?`,
            default: false,
          });
          forceDecisions.set(forceDecisionKey(entry.name, cfg), replace);
        }
      }
      planRows.push([
        entry.name,
        builds.length ? builds.join("\n") : "—",
        fileLines.length ? fileLines.join("\n") : "—",
        existingLines.length ? existingLines.join("\n") : "—",
      ]);
    }

    const skipBuilds = anyBuilds && !forceDryRun
      ? !(await Confirm.prompt({
          message: "Some components run setup commands first (these may install packages or ask for your password). Run them?",
          default: true,
        }))
      : false;

    const mode = forceDryRun
      ? "dry"
      : await Select.prompt<string>({
          message: "How should we proceed?",
          default: "dry",
          options: [
            {
              name: "Preview only — show exactly what would happen, change nothing (recommended first time)",
              value: "dry",
            },
            { name: "Install for real — change my files", value: "real" },
          ],
        });
    const dryRun = mode === "dry";

    console.log("\nHere's the plan:");
    renderTable(["Component", "Setup commands", "Files", "Already exists"], planRows, [0, 1, 1, 0]);
    console.log(
      `\nMode: ${dryRun ? "preview only, nothing will change" : "install for real"}` +
        `${skipBuilds ? ", setup commands skipped" : ""}`,
    );

    const go = await Confirm.prompt({
      message: dryRun ? "Start the preview?" : "Start installing now?",
      default: dryRun,
    });
    if (!go) {
      console.log("\nOkay — nothing was changed. Bye!");
      return 0;
    }

    console.log(dryRun ? "\nPreviewing...\n" : "\nInstalling...\n");

    const reporter: InstallReporter = {
      onBuildsStart: (entry) => console.log(`Setting up ${entry.name}...`),
      onBuildCommand: (_entry, cmd) =>
        console.log(dryRun ? `  (preview) $ ${cmd}` : `  $ ${cmd}`),
      onBuildFailed: (_entry, msg) =>
        console.log(`  ⚠ A setup command failed (${msg}) — continuing anyway.`),
      onConfigsStart: () => console.log("  Files:"),
      onConfigPlanned: (_entry, cfg) =>
        console.log(`  ${cfg.method === "symlink" ? "link" : "copy"}: ${cfg.from} -> ${cfg.to}`),
      onConfigFailed: (_entry, msg) => console.log(`  ⚠ ${msg}`),
    };

    const results = await executeInstallPlan(
      plan,
      {
        source,
        dryRun,
        force: false,
        skipBuilds,
        skipFiles: false,
        forceDecisions,
        quiet: true,
      },
      reporter,
    );

    const failed = results.filter((r) => r.buildError || r.configError);
    console.log("\nSummary:");
    renderTable(
      ["Component", "Result", "Details"],
      results.map((r) => {
        const status = r.buildError || r.configError ? "⚠ had a problem" : "✓ ok";
        const detail = dryRun
          ? `${r.configsPlanned} file(s) would be installed`
          : `${r.configsDone} file(s) installed` +
            (r.configsSkippedExisting ? `, ${r.configsSkippedExisting} skipped (already exists)` : "");
        return [r.name, status, detail];
      }),
      [0, 0, 1],
    );

    if (dryRun) {
      console.log("\nThat was only a preview — nothing was changed.");
      console.log("Run `dotbox --tui` again and choose “Install for real” when you're ready.");
    } else {
      console.log("\nDone! You may need to open a new terminal (or log out and back in) for everything to take effect.");
    }
    if (failed.length) {
      console.log(`\n${failed.length} component(s) had problems — see the ⚠ lines above.`);
      return 1;
    }
    return 0;
  } catch (err) {
    const name = err instanceof Error ? err.name : "";
    if (name === "AbortError" || name === "ExitPromptError" || name === "PromptError") {
      console.log("\nCancelled — nothing further was changed. Bye!");
      return 130;
    }
    throw err;
  }
}
