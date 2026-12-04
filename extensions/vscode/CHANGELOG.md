# Changelog

## 0.1.2 (December 2026)

- **New MSX Project** with Machine *MSX1 + MSX2* or *MSX1 + MSX2 + MSX2+*
  now starts from MSXgl's MSX1 template, which boots on the MSX1 that openMSX
  starts for those machines. Before, it got the MSX2 template and showed a
  green screen ([fork issue #2](https://github.com/pfuentes69/MSXDEVStudio/issues/2);
  the desktop fix is upstream
  [PR #6](https://github.com/GaragusoPD/MSXDEVStudio/pull/6)). The machine
  picker names the template each machine gets.
- A new project's `CLAUDE.md`/`AGENTS.md` describes the extension's MCP
  server: its tools are `mcp__msxdevstudio-vscode__*`, turned on with
  `msxdevstudio.mcp.enabled` or **Start MCP Server** and **Write .mcp.json
  for Claude Code**. It described the desktop app's Preferences and tool
  names.
- Microsoft's C/C++ extension finds MSXgl's headers. New MSX Project writes
  `.vscode/c_cpp_properties.json` with MSXgl's include paths and defines, and
  **Write C/C++ IntelliSense Settings** adds the same to an open project
  (keeping any other configuration in the file). Before, `main.c` showed
  `cannot open source file "font/font_mgl_sample8.h"`, though it built.

## 0.1.1 (December 2026)

- On a Mac, when a build or run is blocked only because MSXhex is missing,
  the error now has a **Build MSXhex for this Mac** button. It builds MSXhex
  from your MSXgl checkout and then runs the build or run again. Each VS Code
  profile needs MSXhex built once, so a new profile always starts here; before,
  the error only named the command to run.

## 0.1.0 — first MVP (December 2026)

The first version meant for everyday use. It brings MSXDEVStudio's resource
editors, MSXgl builds, openMSX and the agents' MCP tools into VS Code, reusing
the desktop app's own code rather than a copy of it.

### Editors

- Every MSXDEVStudio resource opens in the desktop app's own editor: sprites
  (hardware and software), tilesets (pattern and bitmap), maps, animated
  tiles, meta-tiles (pattern and bitmap), screens, worlds, sound effects and
  music.
- The file's VS Code document is the only copy of the data. Undo, redo, save,
  revert, split views, the JSON text beside the editor and changes made
  outside VS Code all work through VS Code. A gesture that changes several
  files (a fork from a map into its tileset, a meta-tile removed from a
  tileset and every map that places it) is one edit and one undo.
- The editors follow your VS Code colour theme, light or dark.

### Projects

- **New MSX Project** creates a project from MSXgl's template, as the
  desktop app's New Project does (a name, a folder, a machine, a target), with
  the agent guide; the MSX view of an empty window offers it.

### Resources

- An **MSX** view container in the Activity Bar holds the **MSX Resources**
  view: the project's resources by kind, each with its thumbnail as its icon
  and a larger one on hover. Click to open; Export on each file; New
  Resource, Export Resources and Refresh in its title bar.
- **New Resource**, **New Tiled Screen**, **Import Image** (a picture into a
  tileset and the map that redraws it) and **Import Sheet** (a sheet into
  tiles, a map, animated tiles, meta-tiles or sprites), with the desktop's
  defaults and dialogs.

### Build and run

- Export Resources, Build, Rebuild, Clean and Cancel as commands and as tasks
  (`msxdevstudio`). Unsaved files are saved first. A build whose resource
  export failed is a failed build, even when MSXgl compiled an outdated
  header. Compiler errors are in Problems, at their file and line.
- **Build and Run** boots the ROM in openMSX. The **MSX Build** view shows the
  machine and target, the build as it runs and how the last one went, whether
  openMSX is running, and the built files with their sizes.
- On Linux and Windows, MSXgl's own bundled tools; on macOS, native ones
  (Homebrew SDCC and an MSXhex built from MSXgl's source), since MSXgl ships
  Linux and Windows binaries only. **Build MSXhex for this Mac** compiles the
  one tool Homebrew does not have from your MSXgl checkout. **Check
  Toolchain** runs each tool the build will use and reports what it printed.

### Agents

- The desktop app's MCP tools (build, resources, problems, and an openMSX the
  agent can boot, press keys in, screenshot and read memory from) on
  `127.0.0.1`, acting on the open project through the same code as the
  commands. **Write .mcp.json for Claude Code** sets Claude Code up. An
  agent's write is refused when the file has unsaved changes in VS Code or
  changed since the agent read it.

### Known limitations

- Tested on macOS (Apple Silicon) and Linux (x86-64, Debian 13: the full
  test suite, a ROM built with MSXgl's own tools and booted in openMSX); not
  yet on Windows. On Linux, MSXgl's bundled MSXhex needs glibc 2.38 or newer
  (Ubuntu 24.04, Debian 13, Fedora 39 or later).
- openMSX is the only emulator (no WebMSX). `imgRules` (MSXimg) are edited in
  the `.msxproj` text, and MSXimg does not run on macOS.
- One project per VS Code window, and one MCP port per window.
- See the README's Limitations for the rest.
