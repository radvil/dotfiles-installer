# Starting prompt — dotfiles-installer Deno → Node + pnpm port

> How to use: start a new OpenCode session from the
> `dotfiles-installer` repo directory, then paste everything
> below the line as your first message.

---

Port my dotfiles-installer from Deno to Node + pnpm.

## Repo & current state
- Path: /media/data/Projects/Personal/dotfiles-installer (remote: radvil/dotfiles-installer)
- ~1,228 lines of TypeScript: main.ts, flags.ts, actions/{list,install,remove,debug}.ts,
  lib/{manifest,fs,shell,distro,log,string}.ts, constants/distro.ts
- Current deps (deno.json): @cliffy/command|ansi|table 1.0.0-rc.8, @david/dax ^0.43.2,
  zod (imported as "zod/v4"), @std/fs, @std/path, @std/jsonc — all via JSR
- WARNING: repo has uncommitted changes (README, actions/install.ts, actions/list.ts,
  flags.ts). Run git status first, work on a branch `port/node-pnpm`, do NOT push.
- Consumer repo (do not modify): /media/data/Projects/Personal/dotfiles — 18 components,
  each with manifest.jsonc. This tool only reads them.

## Decision (already made, don't relitigate)
Node >=22 + pnpm (owner picked this over Bun for ecosystem compatibility).
Run TS directly with tsx as a devDependency — no build step. Target `engines: node >=22`.
Final package.json scripts should mirror the old deno tasks:
list / install / remove / debug / help (e.g. `pnpm run list -- --source ../dotfiles`).

## Baseline first
Before changing anything, run the Deno version and save reference outputs:
list --table (all components), install --dry-run for fish/core/starship/ssh,
remove --dry-run fish, debug fish. NOTE: remove/debug schemas expect `sourcePath`
while cliffy passes `source` — verify if those commands even work today; fix the
mapping if broken and note it in the summary.

## CLI surface to preserve exactly
Binary name `dotbox`, version 0.1.0 (bump to 0.2.0 for the port).
Global: `-s, --source <path>`
- list: --tags <csv>, --exclude <csv>, --json, --table (default), --sort priority|name (default priority)
- install [...components]: --tags, --exclude, --sort, --skip-builds, --skip-files, --dry-run, --force
- remove <...components>: --dry-run
- debug <component>: --id <id> (default "nobara")

## Manifest contract (preserve semantics exactly)
- Manifest: { name, description?, priority?, builds?: {distro: string[]},
  configs?: [{from,to,method:"symlink"|"copy",force,tags}], cleanup?: string[] }
  Unknown keys are stripped (zod default). Validate with zod v4 from npm ("zod/v4").
- Distro detection: parse ID= from /etc/os-release; must be one of
  nobara|fedora|arch|cachyos else log error + exit 1. Selected tags default [distro, "*"].
- Sorting: priority asc (missing = Infinity), tie-break name asc.
- Builds per component, in order: (1) manifest.builds[distro] (fallback builds["*"]),
  (2) every file in builds/ whose name.split(".")[0] === distro, in readdir order,
  chmod 755 if not executable, run via bash -c "<path>".
  IMPORTANT: both channels run when both exist. Errors are logged, install continues.
- Configs: skip if no tag intersects selected tags. force (manifest or --force) =
  rm -rf destination first, then symlink (type dir/file) or copy. "~" expands via HOME.
  If --source is missing, configs are silently skipped (dry-run-ish behavior, keep).
- Remove: executes cleanup strings sequentially; does not delete config links itself.
- Shell commands run through dax with the existing `'${cmd}'` wrapping — preserve
  the semantics (note: commands containing single quotes break; keep or fix + document).
- resolveManifest errors are caught per-component: warn + skip, continue with others.

## Port mapping
- Deno.readDir/stat/lstat/readTextFile/symlink/remove/chmod -> node:fs/promises
  (readdir withFileTypes, stat, lstat, readFile utf8, symlink, rm recursive, chmod)
- Deno.env/cwd/args/exit/errors.NotFound -> process.env/cwd/argv.slice(2)/exit/ENOENT check
- @std/path join/resolve -> node:path; @std/fs copy/ensureDir/exists ->
  fs.cp({recursive:true}), fs.mkdir({recursive:true}), access()-based exists helper
- @std/jsonc parse -> jsonc-parser (npm): parse(text, errors[]) — collect errors into
  a thrown Error so resolveManifest messages stay similar
- @cliffy/* and @david/dax and zod: npm equivalents, keep APIs/structure as-is

## Fold-in fix (approved)
getAvailableManifests currently warns "Skipping component" for every top-level dir
without a manifest (.git, .github, docs). Skip dot-directories and `docs` silently.

## Acceptance tests (all must pass, show me the outputs)
1. pnpm install succeeds; pnpm run list -- --source ../dotfiles --table shows 18 components, no warnings
2. install --dry-run for all 18 components (alacritty bash bat core fish flatpak fonts fzf
   ghostty git kitty neovim plasma ssh starship tmux wezterm yazi): no "Failed to install config"
3. remove --dry-run fish starship; debug fish --id cachyos (or your fixed equivalent)
4. Outputs match the Deno baseline from step 1 (diff them)

## Deliverables
- package.json + pnpm-lock.yaml, tsx devDep, .gitignore (node_modules), remove deno.json/deno.lock
- README updated: prerequisites Node >=22 + pnpm (corepack enable), usage via pnpm scripts
- One commit on the branch with a clear message. Don't push.
- My style: casual, verify by running things, no corporate-speak summaries at the end.
