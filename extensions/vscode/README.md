# MSXDEVStudio for VS Code (M1 feasibility prototype)

A VS Code extension that brings part of MSXDEVStudio into VS Code: the tileset
and map editors, the MSXgl build, openMSX, and the MCP server for agents. It
reuses the desktop app's Electron-free code (`src/shared/`,
`src/main/services/`) rather than copying it.

This is a **prototype for personal use**. It is not published, and it covers
only milestone M1 of `MSXDEVStudio-VSCode-Project-Proposal.md`. What it proves
and what it does not is in [docs/M1-EVIDENCE.md](docs/M1-EVIDENCE.md). How it
is built is in [docs/PLAN.md](docs/PLAN.md).

## What it does

- **Editors.** Every resource opens in the desktop app's own editor: sprite
  sheets, software sprites, tilesets, bitmap tilesets, maps, animated tiles,
  pattern and bitmap meta-tiles, screens, worlds, sound effects and music.
  The VS Code text document is the only copy of the data. Edits reach every
  view of a file, also in split views, in other editors that use it (a map
  and its tileset), and beside the JSON text. Undo, redo, save, revert and
  changes made outside VS Code all work through VS Code's own document
  handling, and a change that touches several files is one undo step.
- **Resources.** The **MSX Resources** view in the Explorer lists the
  project's resources by kind. Each file's icon is its thumbnail, as the
  desktop's cards show it; hover over it to see it larger. A click opens one
  in its editor; Export sits on each file, and New Resource, Export All and
  Refresh in the view's title bar. Its **…** menu has New Tiled Screen,
  **Import Image** (a picture into a new tileset and the map that redraws it)
  and **Import Sheet** (a sheet cut into tiles, a map, animated tiles,
  meta-tiles or sprites): the desktop's own dialogs, each in a panel.
- **Build.** Export resources, Build, Rebuild, Clean and Cancel, as commands
  and as tasks of type `msxdevstudio`. Unsaved project files are saved before a
  build. The build fails if a resource fails to export, even when MSXgl itself
  succeeds, because MSXgl would otherwise compile an outdated header. Errors
  appear in the Problems panel and take you to the file and line.
- **Run.** Build and Run builds, then boots the ROM in one openMSX session.
  You and an agent use the same session. The **MSX Build** view in the
  Explorer shows the machine and target, the build as it runs and how the
  last one went, whether openMSX is running, and the files the build made
  with their sizes (click to find one in the Explorer, or reveal it in the
  file manager). Build, Run and Stop are in its title bar; Rebuild and Clean
  in its **…** menu.
- **MCP server for agents.** The desktop app's MCP tools (`build`,
  `read_resource`/`write_resource`, `emulator_*` and the rest), served over
  HTTP on `127.0.0.1`. They act on the open project through the same code as
  the commands. An agent's write is refused if the file has unsaved changes in
  VS Code, or if it changed since the agent read it (the `revision` that
  `read_file`/`read_resource` return).

## Requirements

Tested on macOS 26.7 (Apple Silicon) only. The exact versions are in
[docs/M1-EVIDENCE.md](docs/M1-EVIDENCE.md).

- VS Code 1.146 or later.
- An MSXgl checkout (the folder that holds `engine/` and `tools/`). The
  extension never modifies it.
- Node.js on `PATH`, separate from VS Code's (Homebrew: `brew install node`).
- On macOS: SDCC (`brew install sdcc`) and openMSX (`brew install openmsx`),
  plus a native MSXhex built from MSXgl's own source (below). The tools that
  come with MSXgl are Linux and Windows programs and do not run on a Mac.

## Setup from source

From `extensions/vscode`:

```sh
npm install                                        # run npm install at the repository root first
sh scripts/build-native-tools.sh ~/path/to/MSXgl   # macOS: writes .native/bin/MSXhex
npm run typecheck && npm test                      # unit tests (some run real builds)
npm run package                                    # writes msxdevstudio-vscode-0.0.1.vsix
code --install-extension msxdevstudio-vscode-0.0.1.vsix
```

To work on the extension itself, open `extensions/vscode` in VS Code and start
the Extension Development Host. `npm run test:integration` runs the
integration tests in a separate VS Code window. `MSXDEVSTUDIO_GREP="M1-D"` runs
one group of them. On macOS run it as `caffeinate -d -i npm run test:integration`
and leave the machine alone: VS Code's undo needs the test window focused.

Then set, in user or workspace settings:

| Setting | Value |
| --- | --- |
| `msxdevstudio.msxglPath` | Your MSXgl checkout |
| `msxdevstudio.hex2binPath` | macOS: the `.native/bin/MSXhex` built above |
| `msxdevstudio.sdccBinDir` | Only if `sdcc` is not on `PATH` |
| `msxdevstudio.nodePath` | Only if `node` is not on `PATH`. Never VS Code's own executable |
| `msxdevstudio.openmsxPath` | Only if openMSX is not on `PATH` or in `/Applications` |
| `msxdevstudio.mcp.enabled` | `true` to start the MCP server when the extension starts |
| `msxdevstudio.mcp.port` | Default 47812. Give each VS Code window its own port |

Tool paths can go in workspace settings (their scope is
`machine-overridable`). **MSXDEVStudio: Check Toolchain** runs each tool and
shows which one was found and where.

Open a folder that contains a `.msxproj` (for example a copy of `demo_msx1`).

## Commands

All are under **MSXDEVStudio:** in the Command Palette.

| Command | What it does |
| --- | --- |
| Open Map beside its Tileset | Opens a map, and the tileset it draws with in the next column |
| New Resource… | A kind (with the desktop's descriptions), a name and, for the kinds that have one, a mode; the file gets the desktop's defaults and opens in its editor |
| New Tiled Screen… | A tileset with tile 0 reserved and a one-screen map over it |
| Import Image… | The desktop's Import image dialog: a picture into a new tileset and its map |
| Import Sheet… | The desktop's sheet import: a sheet into a new or existing resource |
| Open as JSON Text | Opens the active resource as text, beside the editor |
| Check Toolchain | Runs each tool and reports what was found |
| Export Resources | Exports `res/` to C headers, as a build does first |
| Build / Rebuild / Clean | MSXgl's steps, through the desktop app's build service |
| Build and Run in openMSX | Builds, then boots the ROM in the shared openMSX session |
| Cancel Build / Stop openMSX | Stops the build, or closes openMSX |
| Show Build Output | The MSXDEVStudio output channel: build logs and export results |
| Start / Stop MCP Server | Starts or stops the server for agents |
| Write .mcp.json for Claude Code | Adds the server to the project's `.mcp.json` |

## Using it with Claude Code

1. Start the server (**Start MCP Server**, or `msxdevstudio.mcp.enabled`).
2. Run **Write .mcp.json for Claude Code**, then start `claude` in the project
   folder. Or pass the server on the command line:

   ```sh
   claude --mcp-config '{"mcpServers":{"msxdevstudio-vscode":{"type":"http","url":"http://127.0.0.1:47812/mcp"}}}'
   ```

The server listens on loopback only. It refuses requests from a browser
(`Origin`) and with a foreign `Host`. The tools are the desktop app's; see
`docs/claude.md` at the repository root.

When you run `claude -p` from a script, close its standard input
(`< /dev/null`). Otherwise it can wait for input and never call a tool.

## Limitations

- **The desktop editors, in webviews** ([docs/R1-VUE-SPIKE.md](docs/R1-VUE-SPIKE.md),
  [docs/R2-CROSS-FILE-DESIGN.md](docs/R2-CROSS-FILE-DESIGN.md)). Their
  questions (renumber this map? delete these tiles?) appear as VS Code
  dialogs, and their toolbar Undo/Redo are VS Code's undo and redo (always
  enabled). While a file's JSON text does not parse, its editor shows the
  last valid version, says so, and changes nothing. A tab that is hidden is
  rebuilt when shown again (VS Code frees hidden webviews); what it held was
  in the document, so nothing is lost. The desktop's Resources panel is replaced
  by the MSX Resources view, its menus and the import panels, and its Run
  panel by the MSX Build view. openMSX is the one emulator (no WebMSX), and
  `imgRules` are edited in the `.msxproj` text.
- **macOS needs native tools.** See Requirements. On macOS, `imgRules`
  (MSXimg), DSK targets (msxtar) and the generated `build.sh` launchers do not
  work. ROM projects do not need them.
- **Run does not use MSXgl's `run` step.** It starts the shared openMSX
  session instead, so you and the agent see the same emulator.
- **Undoing a fork after changing one of its files.** If the map or the
  tileset changed on its own after a fork, VS Code warns that it cannot undo
  the fork in both files and undoes it only in the active one. Undone from the
  tileset, that can leave map cells pointing at a tile that no longer exists.
  The map view marks them in red and black; undoing in the map as well clears
  them.
- **First edit rewrites the whole file.** Saving adds the default keys a
  demo file leaves out, as a desktop save does. Nothing is lost, but the
  first diff covers the whole file.
- **First launch after installing or updating.** A resource file named on
  the `code` command line then opens as JSON text, because VS Code has not yet
  seen the new editor. Use Reopen Editor With…, or open it again; later
  launches are fine.
- **One project per window.** One MCP port per window.
- **Not tested on Windows or Linux.**
