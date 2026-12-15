# Roadmap & Checklist — Deno → Node + pnpm port

> Branch: `port/node-pnpm` (do not push) · Binary: `dotbox` 0.1.0 → 0.2.0 · Node >=22, tsx, no build step
> Priority: P0 = blocks acceptance · P1 = required for done · P2 = nice-to-have / document-only

## Phase 0 — Preflight & Deno baseline ✅ done
- [x] P0 `git status` reviewed; uncommitted work preserved (README, install.ts, list.ts, flags.ts)
- [x] P0 Branch `port/node-pnpm` created
- [x] P0 Baseline saved to `/tmp/opencode/dotbox-baseline/` (outside repo):
      `list-table`, `list-json`, `install-{fish,core,starship,ssh}`, `remove-fish`, `debug-fish`
- [x] P0 **Verdict: `remove`/`debug` are broken today** — uncaught `ZodError` on `sourcePath`
      (`actions/remove.ts:13`, `actions/debug.ts:11`), exit 1. `list`/`install --dry-run` work,
      no "Failed to install config"; `list` warns 3× "Skipping component" (`.git`, `.github`, `docs`)
- [x] P0 Consumer repo `../dotfiles` untouched, 18 components with manifest.jsonc confirmed
- [x] P1 `Deno.*` / `@std/*` / `@cliffy/*` / dax usage inventoried per file

## Phase 1 — Node + pnpm scaffold ✅ done
- [x] P0 `package.json`: bin `dotbox`, version 0.2.0, `"engines": { "node": ">=22" }`, `"type": "module"`
- [x] P0 Scripts via tsx mirroring deno tasks — list / remove / debug / help as-is;
      `install` renamed to **`setup`** (`tsx main.ts install`): pnpm runs a root `install`
      script as a lifecycle hook during `pnpm install`, which would fire the app on every
      deps install and break acceptance test #1 (verified)
- [x] P0 Deps pinned to current versions via JSR npm mirror (`@jsr:registry=https://npm.jsr.io`
      in `.npmrc`): `@jsr/cliffy__command|ansi|table` 1.0.0-rc.8 (works under Node/tsx, verified),
      `zod` ^4.6.7, `jsonc-parser` ^3.3.1 — `@cliffy/*` is not on the npm registry.
      `@jsr/david__dax` turned out Deno-only at runtime (`Deno.FsFile`), so dax uses the
      npm `dax` ^0.50.2 build instead (same `$` API, verified) — see Phase 2
- [x] P0 devDeps: `tsx` ^4.23.16, `@types/node` ^22; `esbuild` build approved in
      `pnpm-workspace.yaml` (`allowBuilds`) per pnpm v12 supply-chain defaults
- [x] P0 `.gitignore` (node_modules); `deno.json`/`deno.lock` removed (baseline already saved)
- [x] P1 Dropped unused `@cliffy/prompt`, `@std/assert`, `@std/fmt`, dead `test-func` task
- [x] P0 Verified: `pnpm install` + `pnpm install --frozen-lockfile` exit 0; tsx transforms TS;
      `@jsr/cliffy__ansi` `./colors` subpath export resolves. App itself runs only after Phases 2–3

## Phase 2 — Core lib port (`lib/*`, `constants/*`) ✅ done
- [x] P0 `lib/fs.ts`: `Deno.*` → `node:fs/promises` (stat/lstat/symlink type/rm recursive),
      copy→`cp({recursive:true})`, ensureDir→`mkdir({recursive:true})`, `process.env.HOME`;
      exported `exists()` helper (stat-based) for reuse by actions
- [x] P0 `lib/manifest.ts`: `node:path` join/resolve, stat-based `exists`, `jsonc-parser`
      with errors[] collected into a thrown Error. NOTE: needs `{allowTrailingComma: true}` —
      consumer manifests use trailing commas that `@std/jsonc` tolerated (verified: 18/18 parse)
- [x] P0 `lib/shell.ts`: chmod 755 logic, `NotFound` → ENOENT check; dax import → npm `dax`
      (`@jsr/david__dax` is Deno-only at runtime — `Deno.FsFile` — verified $`'${cmd}'` works on npm dax)
- [x] P0 `lib/distro.ts`: readFile("/etc/os-release", "utf8"), `process.exit(1)` (detects nobara here)
- [x] P1 `lib/log.ts` import swap (`@jsr/cliffy__ansi`); `lib/string.ts` + `constants/distro.ts` unchanged
- [x] P0 Smoke-verified via tsx: 18 manifests resolve, table renders, ensureExecutable chmods 0o755
      (mode 100755) and returns false on missing file, ~ expansion works, dax runs real commands

## Phase 3 — CLI surface (`main.ts`, `flags.ts`, `actions/*`) ✅ done
- [x] P0 `main.ts`: `process.argv.slice(2)`, version 0.2.0, "powered by Node.js",
      cliffy imports → `@jsr/cliffy__*` (`flags.ts` needed no changes)
- [x] P0 CLI surface preserved: global `-s/--source`; list, install, remove, debug flags as specified
- [x] P0 Fixed `sourcePath` → `source` in remove.ts/debug.ts schemas, **kept required**
      (original intent; both commands now work — previously crashed with ZodError, exit 1)
- [x] P1 Keep dax `'${cmd}'` wrapping semantics verbatim (verified on npm dax)
- [x] P0 Verified end-to-end via pnpm scripts: `--help` exits 0 at v0.2.0; `list` shows 18
      components; `setup --dry-run fish` output **byte-identical** to Deno baseline (ANSI-stripped);
      `remove --dry-run fish starship` and `debug fish --id cachyos` now work (expected diff vs baseline)
- [x] P0 **pnpm arg forwarding**: pnpm v12 passes a literal `--` through to the script, which
      makes Cliffy ignore options after it — usage is `pnpm run list --source …` (**no `--` separator**)

## Phase 4 — Fold-in fix ✅ done
- [x] P1 `getAvailableManifests` (lib/manifest.ts): scan-all pass silently skips dot-directories
      (`.git`, `.github`) and `docs` — verified 0 warnings, still 18 components.
      Explicitly named components are unaffected (still warn if unresolvable)
- [x] P2 dax single-quote limitation: **keep as-is + documented** in `lib/shell.ts`
      (`runShellCommand` doc comment) — parity preserved, revisit only if a manifest needs it

## Phase 5 — Semantics regression checks (preserve exactly) ✅ done
- [x] P0 Distro allowlist fedora|nobara|arch|cachyos (`getAvailableDistros`), detects nobara here;
      tags default [distro, "*"] in list/install output
- [x] P0 Sort priority asc, missing = Infinity, tie-break name asc — verified: core(0) bash(1)
      fish(2) starship(?) then alphabetical Infinity group; `--sort name` alphabetical
- [x] P0 Builds: BOTH channels (manifest + builds/ file via `bash -c`, chmod 755 verified on disk),
      `"*"` fallback and distro-specific precedence unit-checked via `getComponentBuilds`;
      failing build (`false`) logged `[ERROR] Failed to execute builds` and configs still ran
- [x] P0 Configs (sandbox fixture + fake HOME): tag-intersection skip (arch-tagged config not
      created on nobara), symlink + recursive copy correct, existing dest skipped without force
      (tampered file preserved), `--force` rm-rf's then recreates, `~` via HOME,
      missing `--source` prints configs but writes nothing (original quirk preserved)
- [x] P0 Remove dry-run executes cleanup strings sequentially (fish, starship verified Phase 3);
      per-component errors warn + skip (badcomp fixture: schema error skipped, goodcomp still listed;
      unknown manifest/config keys stripped by zod — verified absent from `--json`)

## Phase 6 — Acceptance (show outputs) ✅ done
- [x] P0 `pnpm install` + `--frozen-lockfile` exit 0
- [x] P0 `pnpm run list --source ../dotfiles --table` → 18 components, 0 warnings
      (no `--` separator — pnpm v12 forwards it literally, see Phase 3 note)
- [x] P0 Install `--dry-run` all 18 (alacritty bash bat core fish flatpak fonts fzf ghostty git
      kitty neovim plasma ssh starship tmux wezterm yazi) → exit 0, 0× "Failed to install config",
      0 ERROR lines; 14 config successes + 4 components legitimately have no configs
      (core, flatpak, fonts, yazi); 24 build commands simulated
- [x] P0 `remove --dry-run fish starship` → cleanup simulated for both, in order;
      `debug fish --id cachyos` → manifest printed (fixed `source` mapping)
- [x] P0 Baseline diffs (`/tmp/opencode/dotbox-baseline/`): install fish/core/starship/ssh
      **byte-identical** (ANSI-stripped); list-table differs only by the 3 removed
      "Skipping component" warnings; list-json payloads identical (18 objects deep-equal);
      remove/debug differ by design — Deno crashed with ZodError, port works
- [x] P1 `--help` smoke: root + all 4 subcommands exit 0 with Usage. `--json` payload parses
      and equals baseline, BUT whole stdout is not pure JSON (original quirk: `log.title`
      prints an "Available components" line to stdout before the JSON — same in Deno baseline,
      preserved for parity; fixing is a separate post-port decision)

## Phase 7 — Docs & commit ✅ done
- [x] P1 README rewritten: Node >=22 + pnpm prerequisites (corepack optional — absent here),
      usage via `pnpm run …` with NO `--` separator, `setup` script naming explained;
      all Deno references gone; stale claims fixed (--source requiredness, remove = cleanup only)
- [x] P1 One commit on `port/node-pnpm`, clear message. Not pushed.
      Skills: `skills-lock.json` committed, `.agents/skills/` gitignored (owner's call)
- [x] P2 Casual summary delivered per phase with try-it-yourself snippets
