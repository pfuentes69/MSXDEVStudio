# MSXDEVStudio for VS Code

Make MSX games in VS Code with [MSXgl](https://github.com/aoineko-fr/MSXgl):
MSXDEVStudio's resource editors (tiles, maps, sprites, screens, worlds,
sound effects, music…), MSXgl builds with errors in the Problems panel,
openMSX, and MCP tools that let an AI agent build, run and test your game.

The extension reuses the MSXDEVStudio desktop app's own code (the editors,
the exporter, the build service), not a copy of it, so a project behaves the
same in both.

## Install

Install the `.vsix`: **Extensions** view ▸ **…** ▸ **Install from VSIX…**, or

```sh
code --install-extension msxdevstudio-vscode-0.1.1.vsix
```

To update, install the newer `.vsix` the same way, over the old one, then run
**Developer: Reload Window** in each open window.

### Requirements

- VS Code 1.146 or later.
- An [MSXgl](https://github.com/aoineko-fr/MSXgl) checkout (the folder that
  holds `engine/` and `tools/`). The extension never modifies it.
- Node.js on `PATH`, separate from VS Code's own.
- openMSX, to run a game (`openmsx` on `PATH`, or `/Applications/openMSX.app`
  on macOS). It needs system ROMs: C-BIOS is enough. On Debian and Ubuntu,
  `apt install openmsx cbios`, then copy `/usr/share/cbios/*.rom` into
  `~/.openMSX/share/systemroms/`.

**Linux (x86-64) and Windows:** MSXgl compiles with the tools it ships
(SDCC, MSXhex). Nothing else to install. On Linux, MSXgl's MSXhex needs
glibc 2.38 or newer: Ubuntu 24.04, Debian 13, Fedora 39 or later. On an older
system the build compiles, then fails packaging the ROM (`GLIBC_2.38 not
found`); build MSXhex from MSXgl's source as on macOS and set
`msxdevstudio.hex2binPath`.

**macOS:** MSXgl's bundled tools are Linux and Windows programs and do not run
on a Mac, so builds use native ones:

- SDCC from Homebrew: `brew install sdcc`.
- MSXhex, built from your MSXgl checkout's own source: run **MSXDEVStudio:
  Build MSXhex for this Mac** (Check Toolchain offers it when MSXhex is
  missing, and so does a build it blocks, which then runs once MSXhex is
  built). Each VS Code profile builds it once. It needs Xcode's command line tools (`xcode-select --install`)
  and puts MSXhex in the extension's own storage, where builds find it.

### Settings

| Setting | Value |
| --- | --- |
| `msxdevstudio.msxglPath` | Your MSXgl checkout, unless it is in `~/MSXgl` or `~/Development/MSX/MSXgl` |
| `msxdevstudio.hex2binPath` | Only to use another MSXhex than the one Build MSXhex made (macOS) or MSXgl's own (elsewhere) |
| `msxdevstudio.sdccBinDir` | Only if SDCC is not where it is looked for (macOS: `sdcc` on `PATH`; elsewhere MSXgl's own) |
| `msxdevstudio.nodePath` | Only if `node` is not on `PATH`. Never VS Code's own executable |
| `msxdevstudio.openmsxPath` | Only if openMSX is not found |
| `msxdevstudio.mcp.enabled` | `true` to start the MCP server for agents when the extension starts |
| `msxdevstudio.mcp.port` | Default 47812. Give each VS Code window its own port |

Tool paths can go in workspace settings. Run **MSXDEVStudio: Check
Toolchain** to see which tools were found and where.

## Getting started

First, the extension must find your MSXgl checkout: it looks in `~/MSXgl`
and `~/Development/MSX/MSXgl`; anywhere else, set `msxdevstudio.msxglPath`.
On macOS, also run **Build MSXhex for this Mac** once. **Check Toolchain**
shows what was found.

### A new project

1. Run **MSXDEVStudio: New MSX Project…** from the Command Palette, or click
   **New MSX Project** in the MSX view of an empty window.
2. Answer four questions:
   - a **name**: letters, digits, `-` and `_`; it names the folder, the
     `.msxproj` and the ROM
   - the **folder** to create it in
   - the **machine** (MSX1, MSX2…)
   - the **target**. ROM 32 KB is the simplest start; the disk targets (DOS,
     BIN disk) need msxtar, which does not run on macOS.
3. The project opens. It is the project the desktop app's New Project makes:
   MSXgl's template as `main.c`, its `msxgl_config.h`, a `.msxproj`, empty
   `res/` and `content/` folders, and a `CLAUDE.md`/`AGENTS.md` that tells an
   AI agent how to work in it.
4. Press **Run** (▷) in the MSX Build view: the template builds and boots in
   openMSX.
5. Add art and sound with **New Resource** in the MSX Resources view, and
   include the generated headers from `content/` in your C.

### An existing project

1. Open the folder that holds its `.msxproj` file. To look around first, copy
   `demo_msx1` from the MSXDEVStudio repository: a small finished game with
   tiles, a map, sprites, an animated tile and sound effects.
2. Click **MSX** in the Activity Bar. It holds two views: **MSX Resources**
   and **MSX Build**.
3. Click a resource to open it in its editor. Edit, undo (Cmd/Ctrl+Z) and
   save as with any file.
4. Press **Run** (▷) in the MSX Build view: the game is built and boots in
   openMSX.

## Editing resources

Every resource opens in the desktop app's own editor: sprites (hardware and
software), tilesets (pattern and bitmap), maps, animated tiles, meta-tiles
(pattern and bitmap), screens, worlds, sound effects and music. They follow
your VS Code colour theme.

The file's VS Code document is the only copy of the data. Undo, redo, save,
revert, split views and changes made outside VS Code (git, another tool, an
agent) all work as they do for a text file. A change that touches several
files is one edit and one undo: a tile forked from a map into its tileset, or
a meta-tile removed from a tileset and from every map that places it.
**Open as JSON Text** shows the file beside its editor; while the JSON does
not parse, the editor shows the last valid version and changes nothing.

## The MSX Resources view

The project's resources by kind, each with its thumbnail as its icon (hover
over it to see it larger). Click one to open it. **Export** sits on each file;
**New Resource**, **Export Resources** and **Refresh** in the title bar. The
**…** menu has:

- **New Tiled Screen**: a tileset and a one-screen map over it, ready to paint.
- **Import Image**: a picture into a new tileset and the map that redraws it.
- **Import Sheet**: a sheet cut into tiles, a map, animated tiles, meta-tiles
  or sprites, new or added to an existing file.

## Building and running

**Build**, **Rebuild**, **Clean**, **Export Resources** and **Build and Run**
are commands, tasks (type `msxdevstudio`) and buttons in the MSX Build view.
Unsaved files are saved first, and resources are exported to C before the
compile. A build whose resource export failed counts as failed, even though
MSXgl itself would compile the outdated header. Errors are in the Problems
panel, at their file and line.

The **MSX Build** view shows the machine and target, the build as it runs and
how the last one went, whether openMSX is running, and the files the build
made with their sizes. Click a file to find it in the Explorer, or reveal it
in your file manager. **Show Build Output** has the full log.

**Build and Run** builds, then boots the ROM in openMSX. You and an agent
share that one openMSX.

## Working with an AI agent (MCP)

The extension serves the desktop app's MCP tools on `127.0.0.1`: read and
write resources, build, read the problems, and start openMSX, press keys,
take screenshots and read memory. They act on the open project through the
same code as the commands.

1. Run **Start MCP Server** (or set `msxdevstudio.mcp.enabled`).
2. Run **Write .mcp.json for Claude Code**, then start `claude` in the
   project folder.

An agent's write is refused when the file has unsaved changes in VS Code, or
changed since the agent read it. The server listens on loopback only and
refuses browsers (`Origin`) and foreign `Host` headers. The tools are
described in `docs/claude.md` in the MSXDEVStudio repository. When you run
`claude -p` from a script, close its standard input (`< /dev/null`).

## Commands

All are under **MSXDEVStudio:** in the Command Palette.

| Command | What it does |
| --- | --- |
| New MSX Project… | A name, a folder, a machine and a target; creates the project from MSXgl's template, with C/C++ IntelliSense settings, and opens it |
| New Resource… | A kind, a name and, for the kinds that have one, a screen mode; opens the new file |
| New Tiled Screen… | A tileset with tile 0 reserved and a one-screen map over it |
| Import Image… / Import Sheet… | The desktop's import dialogs, each in a panel |
| Open Map beside its Tileset | A map, and the tileset it draws with in the next column |
| Open as JSON Text | The active resource as text, beside its editor |
| Export Resources | Exports `res/` to C, as a build does first |
| Build / Rebuild / Clean | MSXgl's steps |
| Build and Run in openMSX | Builds, then boots the ROM |
| Cancel Build / Stop openMSX | Stops the build, or closes openMSX |
| Show Build Output | The build log and export results |
| Check Toolchain | Runs each tool and reports what was found |
| Build MSXhex for this Mac | Compiles MSXhex from your MSXgl checkout (macOS) |
| Start / Stop MCP Server | The server for agents |
| Write .mcp.json for Claude Code | Adds the server to the project's `.mcp.json` |
| Write C/C++ IntelliSense Settings | Adds an `MSXgl` configuration to `.vscode/c_cpp_properties.json`, so Microsoft's C/C++ extension finds MSXgl's headers (New MSX Project writes it too) |

## Limitations

- **Tested on macOS (Apple Silicon) and Linux (x86-64).** Not yet on Windows.
- **One project per VS Code window**, and one MCP port per window.
- **openMSX only.** The desktop app's WebMSX option is not here.
- **`imgRules` (MSXimg)** are edited in the `.msxproj` text; MSXimg does not
  run on macOS. DSK targets (msxtar) and MSXgl's generated `build.sh`
  launchers do not run on macOS either; ROM projects need none of them.
- **Run does not use MSXgl's `run` step**: it starts the shared openMSX, so
  you and an agent see the same emulator.
- **Editor Undo/Redo buttons are VS Code's** undo and redo, so they are always
  enabled. Undo is per file, as everywhere in VS Code (the desktop's is per
  tab).
- **Undoing a fork after changing one of its files.** If the map or the
  tileset changed on its own after a fork, an undo in the tileset alone can
  leave map cells naming a tile that no longer exists. The map marks them in
  red and black; undoing in the map as well clears them.
- **The first save rewrites the whole file.** It adds the default keys an
  older file leaves out, as a desktop save does. Nothing is lost, but the
  first diff covers the file.
- **First launch after installing or updating:** a resource named on the
  `code` command line opens as JSON text, because VS Code has not yet seen the
  new editors. Use **Reopen Editor With…**, or open it again.

## Developing

From `extensions/vscode` in the MSXDEVStudio repository (run `npm install` at
the repository root first):

```sh
npm install
sh scripts/build-native-tools.sh ~/path/to/MSXgl   # macOS: writes .native/bin/MSXhex
npm run typecheck && npm test                      # unit tests (on macOS some run real builds)
npm run test:integration                           # integration tests, in their own VS Code window
npm run package                                    # writes msxdevstudio-vscode-0.1.1.vsix
sh scripts/linux/test-linux.sh ~/path/to/MSXgl     # the tests on Linux x86-64, in Docker
```

`MSXDEVSTUDIO_GREP="M1-D"` runs one group of integration tests. On macOS run
them as `caffeinate -d -i npm run test:integration`: they take the window's
focus back when another app takes it, but the display must stay awake. Open
`extensions/vscode` in VS Code to start an Extension Development Host. How the
extension is built and why: [docs/PLAN.md](docs/PLAN.md),
[docs/R2-CROSS-FILE-DESIGN.md](docs/R2-CROSS-FILE-DESIGN.md),
[docs/PROGRESS.md](docs/PROGRESS.md).
