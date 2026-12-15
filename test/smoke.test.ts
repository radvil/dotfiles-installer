import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, readlink, lstat, stat, chmod, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { getAvailableDistros, detectDistro } from "../lib/distro.ts";
import { resolveManifest, getAvailableManifests } from "../lib/manifest.ts";
import { getComponentBuilds } from "../actions/install.ts";
import { performFileOperation, resolveHomePath } from "../lib/fs.ts";
import { runShellCommand } from "../lib/shell.ts";
import { strListToArray } from "../lib/string.ts";
import { parseTuiArgs, formatComponentOption } from "../actions/tui.ts";

let root: string;
let source: string;
let home: string;
let prevHome: string | undefined;

async function write(path: string, content: string, mode?: number) {
  await mkdir(join(path, ".."), { recursive: true });
  await writeFile(path, content);
  if (mode !== undefined) await chmod(path, mode);
}

before(async () => {
  root = await mkdtemp(join(tmpdir(), "dotbox-test-"));
  source = join(root, "dotfiles");
  home = join(root, "home");
  prevHome = process.env.HOME;
  await mkdir(home, { recursive: true });

  // Trailing commas + comments + unknown keys on purpose: real consumer
  // manifests look like this, and unknown keys must be stripped by zod.
  await write(join(source, "goodcomp", "manifest.jsonc"), `{
    // a comment, too
    "name": "goodcomp",
    "priority": 5,
    "extraTopLevelKey": "strip-me",
    "builds": { "nobara": ["echo manifest-build"], },
    "configs": [
      { "from": "./srcfile.txt", "to": "~/synced-link.txt", "method": "symlink", "force": false, "tags": ["*"], "extraConfigKey": "strip-me-too", },
      { "from": "./srcdir", "to": "~/copied-dir", "method": "copy", "tags": ["nobara"], },
      { "from": "./srcfile.txt", "to": "~/arch-only.txt", "method": "copy", "tags": ["arch"], },
    ],
  }`);
  await write(join(source, "goodcomp", "srcfile.txt"), "hello from goodcomp\n");
  await write(join(source, "goodcomp", "srcdir", "nested.txt"), "nested copy content\n");
  await write(join(source, "goodcomp", "builds", "nobara.sh"), "#!/bin/bash\necho from-builds-dir\n", 0o644);

  await write(join(source, "alphacomp", "manifest.jsonc"), `{ "name": "alphacomp", "priority": 5, }`);
  await write(join(source, "filecomp", "manifest.jsonc"), `{ "name": "filecomp", }`);
  // Missing required "name": must warn + skip everywhere.
  await write(join(source, "badcomp", "manifest.jsonc"), `{ "priority": 1, }`);
});

after(async () => {
  process.env.HOME = prevHome;
  await rm(root, { recursive: true, force: true });
});

describe("distro", () => {
  it("lists exactly the supported distros", () => {
    assert.deepEqual([...getAvailableDistros()].sort(), ["arch", "cachyos", "fedora", "nobara"]);
  });

  it("detects a supported distro on this machine", async () => {
    const id = await detectDistro();
    assert.ok(getAvailableDistros().includes(id));
  });
});

describe("manifest resolution", () => {
  it("parses JSONC with trailing commas/comments and strips unknown keys", async () => {
    const m = await resolveManifest("goodcomp", source);
    assert.equal(m.name, "goodcomp");
    assert.equal(m.configs?.length, 3);
    assert.ok(!("extraTopLevelKey" in m));
    assert.ok(!("extraConfigKey" in (m.configs?.[0] ?? {})));
  });

  it("warns + skips bad components, keeps good ones", async () => {
    const all = await getAvailableManifests("name", [], source);
    assert.deepEqual(all.map((m) => m.name), ["alphacomp", "filecomp", "goodcomp"]);
  });

  it("explicitly requested bad component resolves to nothing", async () => {
    const one = await getAvailableManifests("name", ["badcomp"], source);
    assert.deepEqual(one, []);
  });

  it("sorts by priority (missing = Infinity), tie-break name", async () => {
    const all = await getAvailableManifests("priority", [], source);
    assert.deepEqual(all.map((m) => m.name), ["alphacomp", "goodcomp", "filecomp"]);
  });
});

describe("builds", () => {
  it("falls back to builds[\"*\"] and prefers the distro-specific entry", async () => {
    const nope = join(root, "no-such-source");
    assert.deepEqual(
      await getComponentBuilds("nobara", { name: "x", builds: { "*": ["echo fb"] } } as never, nope),
      ["echo fb"],
    );
    assert.deepEqual(
      await getComponentBuilds("nobara", { name: "x", builds: { nobara: ["echo specific"], "*": ["echo fb"] } } as never, nope),
      ["echo specific"],
    );
  });

  it("runs BOTH channels; dry-run does not chmod, real run does", async () => {
    const m = await resolveManifest("goodcomp", source);
    const script = join(source, "goodcomp", "builds", "nobara.sh");

    const dry = await getComponentBuilds("nobara", m, source, true);
    assert.deepEqual(dry, ["echo manifest-build", `bash -c "${script}"`]);
    assert.equal((await stat(script)).mode & 0o777, 0o644);

    // Second call (e.g. after a TUI preview) must not duplicate file-channel commands.
    const real = await getComponentBuilds("nobara", m, source, false);
    assert.deepEqual(real, ["echo manifest-build", `bash -c "${script}"`]);
    assert.equal((await stat(script)).mode & 0o777, 0o755);
  });
});

describe("file operations", () => {
  it("symlink / copy / skip-without-force / force-recreate via HOME expansion", async () => {
    process.env.HOME = home;
    const m = await resolveManifest("goodcomp", source);
    const [linkCfg, copyCfg] = m.configs!;

    assert.equal(await performFileOperation(source, "goodcomp", linkCfg, false), true);
    const linkStat = await lstat(join(home, "synced-link.txt"));
    assert.ok(linkStat.isSymbolicLink());
    assert.equal(await readlink(join(home, "synced-link.txt")), join(source, "goodcomp", "srcfile.txt"));

    await performFileOperation(source, "goodcomp", copyCfg, false);
    assert.equal(await readFile(join(home, "copied-dir", "nested.txt"), "utf8"), "nested copy content\n");

    // Existing destination without force: untouched.
    await rm(join(home, "synced-link.txt"));
    await writeFile(join(home, "synced-link.txt"), "sentinel\n");
    assert.equal(await performFileOperation(source, "goodcomp", linkCfg, false), false);
    assert.equal(await readFile(join(home, "synced-link.txt"), "utf8"), "sentinel\n");

    // With force: replaced by the symlink again.
    assert.equal(await performFileOperation(source, "goodcomp", linkCfg, true), true);
    assert.ok((await lstat(join(home, "synced-link.txt"))).isSymbolicLink());
  });

  it("resolveHomePath throws when HOME is unset", () => {
    const saved = process.env.HOME;
    delete process.env.HOME;
    assert.throws(() => resolveHomePath("~/x"), /HOME/);
    process.env.HOME = saved;
  });
});

describe("shell + strings", () => {
  it("dry-run executes nothing; real run executes", async () => {
    const target = join(root, "touched.txt");
    // bash -c shape: same form real build commands use (dax's builtin touch mis-resolves absolute paths).
    await runShellCommand(`bash -c "touch ${target}"`, true);
    assert.equal(existsSync(target), false);
    await runShellCommand(`bash -c "touch ${target}"`, false);
    assert.equal(existsSync(target), true);
  });

  it("--tui accepts only itself, an optional single --source, and/or --dry-run", () => {
    assert.deepEqual(parseTuiArgs(["--tui"]), { source: undefined, dryRun: false });
    assert.deepEqual(parseTuiArgs(["--tui", "--dry-run"]), { source: undefined, dryRun: true });
    assert.deepEqual(parseTuiArgs(["--tui", "--source", "../dotfiles"]), { source: "../dotfiles", dryRun: false });
    assert.deepEqual(parseTuiArgs(["--source", "../dotfiles", "--tui"]), { source: "../dotfiles", dryRun: false });
    assert.deepEqual(parseTuiArgs(["--tui", "--source=../dotfiles", "--dry-run"]), { source: "../dotfiles", dryRun: true });
    assert.deepEqual(parseTuiArgs(["--dry-run", "-s", "../dotfiles", "--tui"]), { source: "../dotfiles", dryRun: true });
    assert.deepEqual(parseTuiArgs(["-s", "../dotfiles", "--tui"]), { source: "../dotfiles", dryRun: false });
    assert.deepEqual(parseTuiArgs(["--tui", "-s../dotfiles"]), { source: "../dotfiles", dryRun: false });
    assert.equal(parseTuiArgs(["--tui", "--force"]), null);
    assert.equal(parseTuiArgs(["--tui", "--tui"]), null);
    assert.equal(parseTuiArgs(["--tui", "--dry-run", "--dry-run"]), null);
    assert.equal(parseTuiArgs(["--tui", "--source"]), null);
    assert.equal(parseTuiArgs(["--tui", "--source", "a", "--source", "b"]), null);
    assert.equal(parseTuiArgs(["list"]), null);
  });

  it("TUI component options align name/priority/description into columns", () => {
    const a = formatComponentOption({ name: "bash", priority: 1, description: "shell" }, 9, 2);
    const b = formatComponentOption({ name: "starship", priority: 12, description: "prompt" }, 9, 2);
    const c = formatComponentOption({ name: "x", description: "no priority" }, 9, 2);
    assert.equal(a.indexOf("shell"), b.indexOf("prompt"));
    assert.equal(a.indexOf(" 1"), 11);
    assert.ok(c.includes("—"));
    assert.ok(!a.endsWith(" "));
  });

  it("strListToArray trims, drops empties, passes undefined through", () => {
    assert.deepEqual(strListToArray("a, b,,c"), ["a", "b", "c"]);
    assert.equal(strListToArray(undefined), undefined);
  });
});
