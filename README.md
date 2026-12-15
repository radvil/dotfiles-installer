# Dotfiles Installer (`dotbox`)

A flexible, manifest-driven dotfile installer powered by Node.js.

This tool allows you to manage and install dotfile components from any source directory or repository that follows a simple manifest structure. It is designed to be a standalone utility that you can use to manage one or more sets of dotfile configurations.

## Core Concept

The installer works by reading `manifest.jsonc` files located within component directories. Each component is a self-contained directory that includes:

- `manifest.jsonc`: A JSONC file describing the component and its files.
- `src/`: A directory containing the actual dotfiles to be installed.
- `builds/` (Optional): A directory for OS-specific installation scripts.

The installer can be pointed at any directory containing this structure, allowing you to keep your dotfiles completely separate from the installer's logic.

## Prerequisites

- [Node.js](https://nodejs.org/) >= 22
- [pnpm](https://pnpm.io/) — enable it via `corepack enable` if your Node install ships corepack, or install pnpm standalone

Then install dependencies once:

```bash
pnpm install
```

TypeScript runs directly via `tsx` — there is no build step.

## Usage

The installer is a command-line application with several commands, run through the pnpm scripts:

```bash
pnpm run <script> [options]
```

> **Note:** do not put a `--` separator between the script name and the options
> (`pnpm run list --source …`, not `pnpm run list -- --source …`). pnpm forwards a
> literal `--` to the app, and options after it are ignored.

> **Note:** the install command is exposed as the `setup` pnpm script
> (`pnpm run setup …`). A script literally named `install` would be run by pnpm as a
> lifecycle hook on every `pnpm install`, which we obviously don't want.

### Global Options

This option can be used with any command.

| Option                | Description                                                                                                                              |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `-s, --source <path>` | Path to the directory containing your components (root of your dotfiles repo). Required for `remove`/`debug`; for `list`/`install` it defaults to `./components`. |

---

### Interactive mode (`--tui`)

New here? Start with the interactive mode — it's the only thing you need to type:

```bash
dotbox --tui        # or, from a clone of this repo: pnpm run tui
```

`--tui` takes no arguments except an optional `--source <path>` and/or `--dry-run`
(`dotbox --tui --source ../dotfiles --dry-run`). With `--dry-run` the TUI goes straight to
preview mode — you see exactly what would happen and nothing can be changed in that session.
It walks you through everything in plain language:

1. Finds your dotfiles folder for you (and asks to confirm)
2. Lists your components — space to toggle, enter to continue
3. Asks before replacing any file that already exists
4. Offers a **preview first** (recommended): shows exactly what would happen, changes nothing
5. Shows a summary and asks for a final "go?" before anything runs

You can quit at any time with Ctrl-C. It needs a real terminal window; in a pipe or script it
prints these instructions instead and exits.

---

### `list`

Lists all available components found in the source directory.

**Usage:**
`pnpm run list --source <path_to_your_dotfiles>`

**Options:**

| Option          | Description                                                     | Default           |
| --------------- | --------------------------------------------------------------- | ----------------- |
| `--tags <tags>` | Show components matching specific tags (e.g., `nobara,fedora`). Only configs carrying a requested tag match — `*`-only configs are included only with the default auto-detected tags. | (auto-detects OS) |
| `--exclude <components>` | Exclude components by name, comma-separated.           |                   |
| `--json`        | Output the list in JSON format.                                 | `false`           |
| `--table`       | Display the output in a rich table format (the default).        | `false`           |
| `--sort <type>` | Sort components by `priority` or `name`.                        | `priority`        |

---

### `install` (script: `setup`)

Installs one or more components: first their build scripts, then their config files (symlink or copy).

**Usage:**
`pnpm run setup --source <path_to_your_dotfiles> [component_names...]`

**Arguments:**

| Argument               | Description                                                                                      |
| ---------------------- | ------------------------------------------------------------------------------------------------ |
| `[component_names...]` | A space-separated list of component names to install. If omitted, all components are considered. |

**Options:**

| Option          | Description                                                          | Default           |
| --------------- | -------------------------------------------------------------------- | ----------------- |
| `--tags <tags>` | Install configs matching specific tags (e.g., `nobara,fedora`). `*`-only configs are excluded when specific tags are given. | (auto-detects OS) |
| `--exclude <components>` | Exclude components by name, comma-separated.              |                   |
| `--sort <type>` | Sort components by `priority` or `name` before installing.           | `priority`        |
| `--skip-builds` | Do not run any installation scripts (`builds/` directory).           | `false`           |
| `--skip-files`  | Do not perform any file operations (symlinking or copying).          | `false`           |
| `--dry-run`     | Simulate the entire installation process without making any changes. | `false`           |
| `--force`       | Force overwrite destination files if they already exist.             | `false`           |

---

### `remove`

Runs the `cleanup` commands defined in each component's manifest. Note: it does not delete
installed config files/symlinks itself — whatever cleanup commands do is what happens.

**Usage:**
`pnpm run remove --source <path_to_your_dotfiles> <component_names...>`

**Arguments:**

| Argument               | Description                                                        |
| ---------------------- | ------------------------------------------------------------------ |
| `<component_names...>` | **Required.** A space-separated list of component names to remove. |

**Options:**

| Option      | Description                                             | Default |
| ----------- | ------------------------------------------------------- | ------- |
| `--dry-run` | Simulate the removal process without running anything.  | `false` |

---

### `debug`

Displays debugging information for a specific component, such as its resolved manifest and build commands.

**Usage:**
`pnpm run debug --source <path_to_your_dotfiles> <component_name>`

**Arguments:**

| Argument           | Description                                       |
| ------------------ | ------------------------------------------------- |
| `<component_name>` | **Required.** The name of the component to debug. |

**Options:**

| Option      | Description                                      | Default  |
| ----------- | ------------------------------------------------ | -------- |
| `--id <id>` | Show the build commands that would run for this distro ID (manifest builds for the ID or `*`, plus matching `builds/` files). | `nobara` |

## Example Workflow

1.  Clone your dotfiles repository and the installer repository.

    ```bash
    git clone https://github.com/your-username/dotfiles.git
    git clone https://github.com/your-username/dotfiles-installer.git
    ```

2.  Navigate to the installer directory and install dependencies.

    ```bash
    cd dotfiles-installer
    pnpm install
    ```

3.  List the components available in your dotfiles.

    ```bash
    pnpm run list --source ../dotfiles
    ```

4.  Install the `neovim` and `git` components.

    ```bash
    pnpm run setup --source ../dotfiles neovim git
    ```
