# Product Context — dotbox (dotfiles-installer)

> Living context doc for anyone/agent working on this repo.
> **Rule: update this file after finishing each phase or notable task batch** —
> status, decisions, surprises, and next steps. Keep it factual and current;
> don't let it drift from `docs/checklist.md` (execution) or `docs/plan.md` (original brief).

_Last updated: Phase 11 complete — owner decisions settled on `post-port/quick-wins` (uncommitted)._

## What this is

`dotbox` is a small TypeScript CLI that installs dotfiles **from a separate consumer
repo** (`../dotfiles`, read-only for this tool — never modify it). Each of the consumer's
18 components has a `manifest.jsonc`; dotbox reads those manifests and:

- `list` — show components (table or JSON)
- `install` — run per-component build scripts, then symlink/copy config files
- `remove` — run each component's `cleanup` commands (does **not** delete config links itself)
- `debug` — dump one component's resolved manifest

Current size: ~1,228 lines across `main.ts`, `flags.ts`, `actions/{list,install,remove,debug}.ts`,
`lib/{manifest,fs,shell,distro,log,string}.ts`, `constants/distro.ts`.

## Current project: Deno → Node + pnpm port

- Branch: `port/node-pnpm` · **Do not push.** One single commit at the very end (Phase 7).
- Execution roadmap: `docs/checklist.md` (phases 0–7, P0/P1/P2-tagged tasks).
- Original brief: `docs/plan.md`.
- **Phase 0 ✅** Deno baseline saved outside repo at `/tmp/opencode/dotbox-baseline/`
  (list-table/json, install dry-runs, remove, debug). Verdict: `list`/`install` work;
  `remove`/`debug` are **broken today** (uncaught ZodError on `sourcePath`, exit 1 — fix in Phase 3).
- **Phase 1 ✅** Node scaffold in place (see Decisions).
- **Phase 2 ✅** `lib/*` ported to `node:fs/promises`/`node:path`/`process.*`; smoke-verified
  (18/18 manifests resolve, distro detects nobara, chmod/symlink/dax paths work).
  `constants/distro.ts` and `lib/string.ts` needed no changes.
- **Phase 3 ✅** CLI ported (`main.ts`, all actions; `flags.ts` unchanged). All 4 commands run;
  `setup --dry-run fish` output byte-identical to Deno baseline; `remove`/`debug` FIXED
  (`sourcePath`→`source`, kept required). `list` matches baseline except warning order (Phase 4).
- **Phase 4 ✅** `getAvailableManifests` scan-all silently skips dot-dirs/`docs` (0 warnings,
  18 components; explicit names unaffected). dax single-quote limitation: keep + documented in `lib/shell.ts`.
- **Phase 5 ✅** Semantics regression-checked with real repo + sandbox fixture (fake HOME under
  `/tmp/opencode/phase5-*`): sorting, both build channels + `"*"` fallback, build-failure
  continues to configs, tag skip, symlink/copy, force overwrite, no-source skip quirk,
  warn+skip per component, unknown-key stripping — all match original behavior.
- **Phase 6 ✅** Acceptance passed: `pnpm install --frozen-lockfile` OK; list 18/no warnings;
  all-18 `setup --dry-run` exit 0, 0 "Failed to install config", 0 errors (14 config successes,
  4 components have no configs); remove/debug work; help smoke 5/5 exit 0. Baseline diffs:
  install fish/core/starship/ssh byte-identical, list differs only by removed warnings,
  JSON payloads deep-equal. Known inherited quirk: `--json` stdout has a title line before the
  JSON (same in Deno) — preserved for parity, fix is a separate post-port decision.
- **Phase 7 ✅** README rewritten for Node/pnpm (no `--` separator, `setup` naming, correct
  `--source`/remove semantics). Single commit made on `port/node-pnpm`, **not pushed** (push/PR
  is the owner's call). Skills handling: `skills-lock.json` committed, `.agents/skills/` gitignored.

## Decisions (settled — don't relitigate)

- **Node >=22 + pnpm** (picked over Bun), TypeScript run directly via **tsx**, no build step.
  Machine: Node v26.13.1, pnpm 12.18.0. `corepack` is **not** installed here — don't write
  README instructions that assume it.
- **CLI surface preserved exactly**: bin `dotbox`, version 0.2.0 (bumped), global `-s/--source`,
  and all subcommand flags as listed in `docs/checklist.md` Phase 3.
- **Manifest semantics preserved exactly** (zod strips unknown keys; distro allowlist
  nobara|fedora|arch|cachyos; priority sort with missing = Infinity; BOTH build channels run;
  force = rm -rf dest first; missing `--source` silently skips configs; per-component
  manifest errors warn + skip). Full list in checklist Phase 5.
- **pnpm script named `setup`, not `install`**: pnpm runs a root `install` script as a
  lifecycle hook during `pnpm install`, which would fire the app on every deps install.
  Other scripts mirror the old deno tasks: list / remove / debug / help via `pnpm run …`.
- **Cliffy via JSR npm mirror, pinned; dax via npm**: `@cliffy/*` is not on the npm registry.
  `.npmrc` sets `@jsr:registry=https://npm.jsr.io`; `@jsr/cliffy__command|ansi|table` were pinned at
  1.0.0-rc.8 for zero API drift during the port, then upgraded to **1.3.1** post-port (Phase 9:
  12/12 tests + strict typecheck + CLI parity all green). `@jsr/david__dax` is Deno-only at runtime
  (`Deno.FsFile` ReferenceError under Node), so shell execution uses npm **`dax` ^0.50.2**
  (same `$` template API, verified). zod ^4.6.7, jsonc-parser ^3.3.1, tsx ^4.23.16, @types/node ^22.
- **JSONC trailing commas**: consumer manifests use them; `@std/jsonc` tolerated them, so
  `jsonc-parser` must be called with `{ allowTrailingComma: true }` or most components fail to parse.
- **esbuild build approved** in `pnpm-workspace.yaml` (`allowBuilds`), per pnpm v12 defaults.
  pnpm v12 reads settings from `pnpm-workspace.yaml`, not `package.json`'s `pnpm` field.
- **pnpm run syntax: NO `--` separator** — pnpm v12 forwards a literal `--` to the script,
  and Cliffy then ignores options after it (source silently dropped). Use
  `pnpm run list --source ../dotfiles --table`, `pnpm run setup --source … --dry-run fish`, etc.
- `remove`/`debug` `--source` is **required** (schema intent preserved; only the key was fixed).
- Fold-in fix approved: `getAvailableManifests` silently skips dot-dirs (`.git`, `.github`)
  and `docs` instead of warning "Skipping component" (Phase 4).

## Skills available for this project

Project-local in `.agents/skills/` (installed via `npx skills add -p`, **not** global):
`pnpm` (antfu/skills — matches installed pnpm 12.18) and `node` (mcollina/skills).
`zod` skill was already available. The `node` skill's type-stripping-over-tsx advice is
**ignored** — tsx stays. No tsx skill needed.

## Repo state notes

- Pre-existing uncommitted changes were carried onto the branch untouched
  (README.md, actions/install.ts, actions/list.ts, flags.ts) — review before final commit.
- `.agents/skills/` is gitignored (generated copies); `skills-lock.json` is committed —
  restore project skills on a fresh clone with `npx skills install`.
- Docs: `docs/plan.md` (brief), `docs/checklist.md` (roadmap), `docs/product.md` (this file).

## Open decisions (resolve during their phase)

- Post-port (not in scope): make `--json` stdout pure (send title log to stderr), Cliffy 1.3.1 /
  npm-dax upgrade check, dax single-quote handling if a manifest ever needs it.
- Post-port Phase 8 ✅ (branch `post-port/quick-wins`): pure `--json` stdout (title/warn → stderr),
  `--dry-run` no longer chmods build files, stale `--skip-*` error text fixed, strict
  `pnpm run typecheck` added (typescript devDep + tsconfig) and passing.
- Roadmap added (owner request): **Phase 10 — TUI for easy, noob-friendly installation**
  (design-first: prompt-stack spike, safe noob flow with dry-run-by-default plan summary,
  shared installer service refactor; CLI flags untouched, non-TTY falls back to current CLI).
  DECIDED entry: current CLI stays the core/default; TUI = `--tui` optionally plus exactly one
  `--source <path>` and/or `--dry-run` (owner amendments; anything else → usage error;
  non-TTY → guidance+exit; combo rules in unit-tested `parseTuiArgs`). `--dry-run` forces
  preview: mode/consent prompts skipped, that session cannot execute anything.
  Verified install flow reuses manifest/build/shell/fs layers untouched; allowed core changes
  are only: installer-service extraction, reporter hooks, per-config force hook, `--tui` intercept,
  TUI-side source resolution. Anything beyond that list needs owner sign-off.
  BUILT (v1): Cliffy Prompt chosen; very-noob flow in `actions/tui.ts` (welcome → found source →
  checkbox pick → per-existing-file replace prompts → builds consent → preview-by-default →
  plan table + final confirm → summary table report). Core micro-fixes included: builds-array copy in
  `getComponentBuilds`, performed-vs-skipped return from `performFileOperation`. PTY-verified
  preview + real sandbox install; `--source` combo + table confirmations added; NO_COLOR and
  60-col narrow-terminal verified. Remaining: screenshot/asciinema for README.
- Phase 9 ✅: `test/smoke.test.ts` codifies the Phase 5 fixture (14/14 via `pnpm run test`);
  Cliffy bumped to 1.3.1 cleanly on its back.
- Phase 11 ✅ owner decisions: `--tags` semantics kept as-is (documented in README);
  `debug --id` now genuinely filters builds via `getComponentBuilds(id, …, dry=true)`;
  distribution stays repo-local (no bundle step; revisit if PATH install is ever wanted).
- Remaining optional: screenshot/asciinema for README TUI section.

## How the owner likes to work

Casual tone, no corporate-speak summaries. Verify by actually running things and show
outputs. Read-only consumer repo (`../dotfiles`) must not be modified.
After each finished phase/task batch, include a "try it yourself" block: small, safe
(copy-paste) commands that let the owner verify just that batch's changes piece by piece —
with expected output — instead of only whole-project runs. The whole app need not work
mid-port; per-phase smoke checks are the point. Every snippet needs a short explanation:
what it does and how it relates to this project.
