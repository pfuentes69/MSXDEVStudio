# MSXDEVStudio for VS Code

## Project proposal, specifications and migration plan

**Document date:** 1 December 2026  
**Status:** Proposed design and planning baseline  
**Development approach:** AI-assisted coding using Visual Studio Code as the IDE  
**Working product name:** MSXDEVStudio for VS Code, subject to the author's permission and branding agreement

## 1. Executive recommendation

Develop a desktop VS Code extension that reuses MSXDEVStudio's MSX resource logic, asset editors and build services. Use VS Code's native facilities for source editing, files, Git, search, terminals and diagnostics. Retain a shared core so improvements can benefit both the existing application and the extension.

The project is technically viable. Its TypeScript services and Vue interfaces provide a useful starting point, and several services already separate application logic from Electron. The main engineering challenge is coordinating live documents across separate VS Code editor views, particularly when maps, tilesets and meta-tiles modify shared resources.

macOS should be a first-class development target, beginning with Apple Silicon. The extension interface is portable; compiler tools, image converters, helper programs and emulator launching require explicit macOS adaptation and validation.

AI agent support should be included in the initial architecture. The original project already exposes project, resource, build and emulator operations through the Model Context Protocol (MCP). A compatible agent could use these operations to develop and test MSX applications from VS Code.

A directly downloadable `.vsix` package is sufficient for installation. Marketplace publication and a public source repository are optional. Distribution of a derivative extension is subject to the original project's license and requires a separate decision from technical feasibility.

**Recommended first commitment:** a two-week feasibility phase that demonstrates shared asset editing, native macOS compilation, emulator control and an agent-driven development loop. Continue to the MVP after reviewing that evidence.

## 2. Evidence, assumptions and constraints

### 2.1 Reviewed baseline

The assessment is based on the [MSXDEVStudio repository](https://github.com/GaragusoPD/MSXDEVStudio), package version **0.3.8**, at commit [`ba08e8298a9531845ad7f4c5a28cbce96cb2b863`](https://github.com/GaragusoPD/MSXDEVStudio/tree/ba08e8298a9531845ad7f4c5a28cbce96cb2b863), dated 17 November 2026.

The review examined source code and documentation. No extension has been implemented or tested, and no macOS build of the complete development pipeline has been demonstrated as part of this assessment. Specifications and delivery dates below are proposals, not statements of completed functionality.

### 2.2 Existing foundations

| Area | Evidence in the reviewed project | Migration implication |
| --- | --- | --- |
| Application stack | Electron, TypeScript, Vue and Pinia | Reuse TypeScript and Vue; replace the desktop host |
| Build orchestration | The [build service](https://github.com/GaragusoPD/MSXDEVStudio/blob/ba08e8298a9531845ad7f4c5a28cbce96cb2b863/src/main/services/build-service.ts) receives application dependencies through an interface | Adapt services to VS Code commands, tasks and diagnostics |
| Renderer communication | A small [typed preload bridge](https://github.com/GaragusoPD/MSXDEVStudio/blob/ba08e8298a9531845ad7f4c5a28cbce96cb2b863/src/preload/index.ts) exposes request and event operations | Substitute VS Code webview messaging |
| Resource data | JSON resources and shared conversion logic in [src/shared/msx](https://github.com/GaragusoPD/MSXDEVStudio/tree/ba08e8298a9531845ad7f4c5a28cbce96cb2b863/src/shared/msx) | Preserve formats and C exports wherever practical |
| Shared editing | A [tileset store](https://github.com/GaragusoPD/MSXDEVStudio/blob/ba08e8298a9531845ad7f4c5a28cbce96cb2b863/src/renderer/src/stores/tilesetStore.ts) coordinates changes across editors | Move document coordination outside individual webviews |
| Agent automation | Documented [MCP tools](https://github.com/GaragusoPD/MSXDEVStudio/blob/ba08e8298a9531845ad7f4c5a28cbce96cb2b863/docs/claude.md) cover resources, builds, files and openMSX inspection | Adapt an existing tool interface rather than inventing every operation |
| Platform gaps | The [README](https://github.com/GaragusoPD/MSXDEVStudio/blob/ba08e8298a9531845ad7f4c5a28cbce96cb2b863/README.md#known-gaps) lists macOS as unbuilt/untested and integrated debugging as missing | Treat these as new validation or development work |

### 2.3 License and distribution gate

The [project license](https://github.com/GaragusoPD/MSXDEVStudio/blob/ba08e8298a9531845ad7f4c5a28cbce96cb2b863/LICENSE) is a custom source-available license. It permits personal/internal modifications and publishing modified source. It restricts distributing modified ready-to-run builds without the author's written permission and prohibits charging for the application. It also contains attribution requirements and identifies third-party components with separate licenses.

The planning assumption is that a derivative VSIX would be a modified ready-to-run build covered by that restriction. Obtain written permission before distributing such a package to end users, including through a free download. Confirm the intended internal use, naming, retained notices, generated-project attribution and any upstream contribution arrangement before release.

Personal/internal development can proceed within the permissions stated in the license. Packaging locally for evaluation and authorization to distribute to others are separate matters. A private repository or private download does not itself resolve licensing restrictions.

**Current project decision, recorded 1 December 2026:** The project owner has already requested the author's permission. No permission grant is recorded in this proposal. Development will proceed for personal use while the response is pending. If permission is declined, the extension will be built, installed and used only by the project owner; ready-to-run packages will not be distributed to others. The permission outcome changes the distribution scope, not the decision to pursue the personal-use prototype. Any later distribution must follow the scope of the author's written permission.

### 2.4 Planning assumptions

- One experienced TypeScript/Vue developer leads implementation full-time and uses an AI coding assistant in VS Code.
- A human maintainer owns architectural decisions, reviews, hardware-specific correctness and release decisions.
- The MVP uses local folders in desktop VS Code and one active MSX project at a time.
- Apple Silicon macOS is the primary new platform; Windows is a compatibility target. Other platforms enter the support matrix only after testing.
- Existing MSXgl/SDCC workflows remain the compilation foundation. The project does not create a new compiler or emulator.
- AI assistance may accelerate implementation, but the schedule includes integration, review and real-tool validation. No fixed productivity multiplier is assumed.

## 3. Product goals and release scope

### 3.1 Intended users and outcomes

The extension should let a developer create or open an MSX project, write application code, edit game resources, export those resources, build a ROM and run it in an emulator from one VS Code workspace. An integrated AI agent should be able to perform the same supported development operations through explicit tools.

The long-term hardware scope follows the source project: MSX1, MSX2, MSX2+ and MSX turbo R. Initial acceptance examples should cover MSX1 and MSX2. Broader target support must be demonstrated before it is advertised as tested.

### 3.2 MVP and subsequent scope

| Capability | MVP | Subsequent releases |
| --- | --- | --- |
| Projects | Open/create `.msxproj` projects, select target and configure paths | Broader examples, game kits and richer project settings |
| Source code | Native editing, MSXgl completions and documentation | Additional language intelligence informed by SDCC compatibility |
| Build pipeline | Export, Build, Rebuild, Clean, Run, diagnostics and cancellation | More artifact formats and target combinations |
| Visual editors | Tiles and hardware sprites as user-facing editors | Maps, worlds, screens, bitmap tiles, meta-tiles, animations and software sprites |
| Shared resources | Proven tile/map interaction in the feasibility prototype | Complete coordinated editing across dependent editors |
| Audio | Preserve existing formats in the core; report unsupported editor operations clearly | Sound-effect and music editors with playback |
| Emulator | Local openMSX launch, stop, status and agent inspection | WebMSX handoff and additional launch options |
| AI tools | Project/resource inspection, supported resource edits, build results and emulator tools | Wider editor parity and optional native agent-tool adapters |
| Installation | Local/private VSIX for permitted evaluation; authorized downloadable package | Optional Marketplace publication |

The tile/map prototype validates the architecture early. Shipping a complete map editor is a later milestone, unless it replaces another feature within the MVP time budget. Preserve and test shared export logic for resource types that do not yet have a migrated visual editor; do not describe partial editor coverage as full parity.

### 3.3 Deferred capabilities

Browser-only VS Code, Codespaces/SSH/container workflows, full multi-root project management, collaborative editing and integrated source-level debugging are outside the initial release. Remote compilation and local emulator control require a separate design. A Debug Adapter Protocol implementation would be additional development because the original application does not already provide integrated debugging.

## 4. Expected functional specifications

### 4.1 Projects, code and builds

| ID | Requirement | Acceptance evidence |
| --- | --- | --- |
| FR-01 | Discover and open a project within a local workspace; create a minimal project from a maintained template | A new project builds, closes and reopens without losing settings |
| FR-02 | Read/write `.msxproj` using existing schemas and preserve supported resource formats | Existing fixtures load and round-trip without unplanned schema changes |
| FR-03 | Resolve configurable MSXgl, Node.js, SDCC and emulator paths; show actionable setup errors | Both valid and intentionally broken configurations produce correct status |
| FR-04 | Supply native MSXgl completion, hover documentation and signature help using the existing symbol index where possible | Representative MSXgl calls show correct names, signatures and documentation |
| FR-05 | Export resources before building; retain incremental rebuild behavior and explicit clean/rebuild commands | Exported headers are consumed by a real build; header changes trigger the necessary rebuild |
| FR-06 | Stream output and publish clickable compiler diagnostics through VS Code | Deliberate SDCC errors navigate to the correct source locations |
| FR-07 | Permit only one conflicting build/export operation per project and support cancellation | Cancelling stops the process tree; a subsequent build succeeds |
| FR-08 | Produce a structured result separating compilation, export and launch outcomes | A failed export prevents an overall success result even if stale headers allow compilation |

Native language features should use VS Code's providers, which support completion, hovers, signatures and diagnostics. A separate language server is optional. Existing C extensions may be useful, but their handling of SDCC-specific syntax must be evaluated rather than assumed. See [programmatic language features](https://code.visualstudio.com/api/language-extensions/programmatic-language-features).

Build commands should be available from the Command Palette and appropriate editor controls. Integrate with VS Code's [task system](https://code.visualstudio.com/api/extension-guides/task-provider) so keybindings and standard build workflows can invoke the same services.

### 4.2 Visual resource editing

| ID | Requirement | Acceptance evidence |
| --- | --- | --- |
| FR-09 | Associate each supported compound suffix with its visual editor, retaining access to JSON text | A `.tiles.json` opens visually and can also be inspected as text |
| FR-10 | Retain hardware constraints, palettes, drawing operations and C export behavior from shared logic | Representative fixtures satisfy the same constraints and export expectations |
| FR-11 | Support save, Save All, undo, redo, revert, close/reopen and external edits | A document lifecycle test covers each operation without losing changes |
| FR-12 | Keep multiple views of the same resource synchronized | Two views converge after editing, undo and external file changes |
| FR-13 | Coordinate dependent resources in memory and during save/build | Tile changes appear in a dependent map; unsaved dependencies receive an explicit save/resolve outcome |
| FR-14 | Preserve usable image import and preview for supported editors | A PNG imports into the supported format and exports correctly on the target platform |

Subsequent editor coverage should include pattern and bitmap tilesets, hardware and software sprites, maps, worlds/entities, bitmap screens, meta-tiles, animated tiles, ayFX sound banks and music. Match the original formats and export conventions unless a versioned migration is deliberately approved.

Audio playback, clipboard operations, image quantization workers and keyboard shortcuts require validation in a webview. They must not be assumed to behave identically to the original Electron renderer.

### 4.3 Emulator and agent access

| ID | Requirement | Acceptance evidence |
| --- | --- | --- |
| FR-15 | Launch the current ROM in a configured local openMSX instance and manage its lifecycle | An MSX1 and an MSX2 example boot and stop cleanly |
| FR-16 | Expose supported operations through MCP with versioned, validated inputs and structured results | A compatible agent discovers tools and successfully calls them |
| FR-17 | Allow project/resource inspection, resource validation and export, builds and diagnostic retrieval | An agent creates a supported asset and repairs an intentional compiler error |
| FR-18 | Allow emulator status, screenshot, input and RAM/VRAM inspection | An agent exercises a known input and checks observable state |
| FR-19 | Protect unsaved work and detect concurrent edits | An agent write with an outdated revision or conflicting unsaved document fails clearly |
| FR-20 | Share command implementations between human actions and agent tools | Build/export behavior is consistent across toolbar, task and MCP calls |

MCP is the preferred common interface. VS Code's Copilot agent supports [MCP connections](https://code.visualstudio.com/docs/agent-customization/mcp-servers); other agents must be checked for the required transport and tool-result capabilities. Screenshot-based inspection requires an agent/client capable of consuming image results.

## 5. macOS specification and support matrix

VS Code supports both Intel and Apple Silicon Macs. MSXgl documents macOS setup with separately installed Node.js and SDCC, and openMSX offers native Mac downloads. These establish feasibility; they do not prove that every helper used by MSXDEVStudio already works on macOS. Sources: [VS Code on macOS](https://code.visualstudio.com/docs/setup/mac), [MSXgl installation](https://aoineko.org/msxgl/index.php?title=Install), [openMSX downloads](https://openmsx.org/).

| Environment | Proposed status | Required evidence |
| --- | --- | --- |
| macOS, Apple Silicon | Primary MVP target | Native build/export/run and agent test on a real Mac |
| Windows, x64 | MVP compatibility target | Build/export/run and VSIX installation regression tests |
| macOS, Intel | Planned follow-up unless hardware is available during MVP | Actual execution or a representative test environment |
| Linux, x64 | Preserve portability; add a support claim after validation | Native pipeline and installation tests |
| Remote and browser-only VS Code | Deferred | Separate tool-hosting and emulator-location design |

The extension must identify OS and architecture explicitly. Current non-Windows path assumptions must be replaced with verified tool resolution. Detecting a file is insufficient: validation must execute the tool and confirm that it is usable.

Use a configured standalone Node.js executable for MSXgl scripts. Do not assume that VS Code's own executable is an interchangeable command-line Node runtime. Select and record compatible SDCC/MSXgl versions during the feasibility phase rather than copying old installation-guide versions into a permanent requirement.

MSXimg, archive/disk utilities, compression helpers and other native executables require an inventory. Provide compatible binaries, source-build instructions or alternatives for each feature that uses them. Unsupported conversion rules must fail visibly before they can produce misleading build success. A missing optional converter should not block unrelated supported resource workflows.

Test Command-key shortcuts, openMSX application-bundle paths, executable permissions, paths containing spaces and Apple Silicon architecture compatibility. Target the latest stable VS Code available when implementation starts; choose its minimum supported version and tested macOS versions at the first milestone.

## 6. Proposed architecture

### 6.1 Components and responsibilities

```mermaid
flowchart TB
    Human[Developer in VS Code] --> Native[Native editors, commands and tasks]
    Human --> Views[Vue custom editor webviews]
    Agent[MCP-capable AI agent] --> MCP[MCP adapter]
    Native --> Services[Project, resource, build and emulator services]
    MCP --> Services
    Views <--> Documents[Document and dependency coordinator]
    Services <--> Documents
    Documents <--> VSCode[VS Code text documents and workspace edits]
    Documents --> Core[Shared MSX schemas, editing rules and exporters]
    Services --> Tools[MSXgl, SDCC and native helpers]
    Services --> Emulator[Local openMSX]
```

| Layer | Responsibility | Expected reuse |
| --- | --- | --- |
| Shared core | Schemas, validation, hardware rules, conversions and C generation | High |
| Services | Projects, toolchain, build orchestration, diagnostics and emulator control | Moderate to high, with host adapters |
| VS Code host | Activation, commands, tasks, configuration, document lifecycle and file access | New |
| Visual views | Vue canvases, palettes, resource controls and playback interfaces | Moderate to high, with session changes |
| Agent adapter | MCP schemas, dispatch, tool results and client integration | Reuse existing tool behavior; replace desktop wiring |

### 6.2 Document model

Use `CustomTextEditorProvider` as the starting point for JSON asset editors. VS Code's `TextDocument` is the authoritative editable text, and webviews display a parsed representation. Views submit changes through a coordinator, which validates them and applies `WorkspaceEdit` operations. The [Custom Editor API](https://code.visualstudio.com/api/extension-guides/custom-editors) documents this model and synchronization with undo, redo and text edits.

Coordinate documents by full workspace URI. The coordinator owns dependency relationships and revisions; each webview owns transient view state such as zoom, selection and tool choice. Pinia can remain useful inside a view, but it cannot be the only shared store across separate webviews.

Group a drawing gesture into an appropriate undo operation. Prototype multi-document edits, such as a map operation that changes a tileset, before fixing the final transaction design. Define how related documents become dirty and how Save All, undo and builds handle them. Avoid maintaining independent authoritative undo stacks in both the webview and VS Code.

Builds consume a deliberately saved snapshot. If relevant documents are dirty, request or perform the agreed save workflow through VS Code; if it is cancelled or conflicts remain, return a blocked result. Agent writes must not silently overwrite a person's unsaved work.

Malformed JSON, unsupported schema versions and missing dependencies should display recoverable errors. Provide a route to open the text and repair it. Preserve formatting and unrelated fields where supported; document any deliberate normalization.

### 6.3 Host boundaries and responsiveness

Replace Electron IPC, dialogs, menus, window handling and application storage with VS Code equivalents. Use a typed request/event protocol for webview messages, with validation and a restricted operation set. Follow the [Webview API](https://code.visualstudio.com/api/extension-guides/webview) for resource URIs, messaging, content policies and worker restrictions.

Build tools remain separate processes. Move costly image processing or export work out of the extension host's synchronous path where profiling shows it is needed. Use native VS Code Git, Explorer, terminals and search rather than carrying the old workbench implementation into the extension.

Desktop is the first delivery target. [Web extensions](https://code.visualstudio.com/api/extension-guides/web-extensions) cannot use Node.js process APIs. [Remote extension hosts](https://code.visualstudio.com/api/advanced-topics/extension-host) may execute away from the user's screen, which changes emulator and file-path assumptions.

## 7. Migration strategy

### 7.1 Preserve a shared core

Begin in a permitted fork or internal branch pinned to the reviewed baseline. Separate host-neutral logic from application-specific code incrementally. Keep the original application build working where practical, and record the upstream commit used for every extension release.

A proposed logical layout is:

```text
packages/
  core/                MSX models, validation, editing rules and export
  services/            Host-neutral projects, builds and emulator operations
  editor-ui/           Reusable Vue components and view-local state
apps/
  desktop/             Existing Electron host
  vscode/              Extension activation, documents, commands and adapters
```

This is a target structure, not a prerequisite for the first prototype. Avoid a repository-wide move before proving the main integration risks. Packaging choices and the extent of upstream cooperation can determine whether these become physical packages or simpler internal modules.

### 7.2 Migrate in vertical slices

1. **Establish the baseline.** Inventory dependencies, native tools, resource formats and existing tests. Record sample project outputs and known failures.
2. **Prove the host.** Create a VS Code extension development setup, open a JSON asset in a Vue custom editor, and replace its communication bridge.
3. **Prove shared editing.** Open a tileset and a dependent map together. Exercise edits, undo, save, external changes, split views and recovery.
4. **Prove the Mac pipeline.** Configure native tools, export a resource, compile a sample and boot it in openMSX.
5. **Prove agent access.** Adapt a minimal MCP tool set and complete one edit/build/run/inspect iteration.
6. **Complete the MVP.** Deliver tile/sprite editing, projects, diagnostics, build cancellation, configuration and permitted VSIX installation.
7. **Expand editor coverage.** Add related editors in dependency order, then audio and additional platform coverage.

### 7.3 Map existing features deliberately

| Existing implementation | Migration action |
| --- | --- |
| Shared resource and export modules | Reuse and retain regression coverage |
| Build and emulator logic | Extract remaining host dependencies and adapt configuration/events |
| Vue resource components | Reuse canvases and controls; refactor active-tab and session assumptions |
| Pinia shared document state | Replace its cross-editor authority with the document coordinator |
| Monaco shell and completion registration | Use native source editors; adapt the symbol index to VS Code providers |
| Electron dialogs, settings and app lifecycle | Replace with host APIs and extension lifecycle handling |
| Custom Git, search, Explorer and terminal panels | Use existing VS Code capabilities |
| Renderer-dependent MCP operations | Route through document and service APIs, including when a view is closed |

Compatibility fixtures should compare semantic data and expected exported bytes/text. Unavoidable format changes require a schema version, migration procedure and a documented effect on opening the project in the original application.

## 8. AI-assisted development using VS Code

### 8.1 Two distinct uses of AI

**Developing the extension:** a developer uses an AI coding assistant inside VS Code to inspect the source, propose changes, implement bounded tasks, run checks and prepare reviewable diffs.

**Using the extension:** an MCP-capable agent develops MSX applications through the extension's project, resource, build and emulator tools. The extension should remain fully useful without an AI agent or a specific model subscription.

### 8.2 Repository guidance and development setup

Maintain an `AGENTS.md` or equivalent file supported by the chosen assistant. It should state architecture boundaries, project commands, resource compatibility rules, the shared-document design, platform assumptions and the evidence required before a task is considered complete. Do not assume that every agent automatically reads the same instruction filenames.

Use VS Code tasks for build, lint, type checking, tests and packaging, plus a launch configuration for an Extension Development Host. Keep representative MSX projects and toolchain versions documented. Lock dependency versions and record the tool versions used in acceptance runs.

### 8.3 Work-item and review workflow

Each coding task should identify the user-visible outcome, relevant requirement IDs, affected interfaces, acceptance criteria and an appropriate verification command or manual scenario. Prefer small vertical changes that a human can review and run.

The normal cycle is: inspect the affected code, agree the implementation boundary, make the change, run focused checks, exercise the relevant VS Code flow, and review the diff and evidence. AI-generated explanations and tests are subject to review; a generated test that reproduces the same mistaken assumption as the implementation is insufficient evidence.

| Responsibility | AI coding assistant | Human maintainer |
| --- | --- | --- |
| Routine implementation | Draft adapters, refactors, UI wiring, schemas and documentation | Review correctness and maintainability |
| Architecture | Compare options and implement the selected design | Decide document authority, transactions and public interfaces |
| Verification | Run checks and collect reproducible artifacts | Assess coverage and observe critical editor/emulator flows |
| MSX correctness | Investigate APIs and propose code/assets | Validate hardware constraints and relevant runtime behavior |
| Release | Prepare package, notes and checklist evidence | Confirm license permission and authorize distribution |

No particular AI vendor is required. Select the coding assistant for source access, editing, terminal/test support and review quality. Select the runtime agent separately for MCP compatibility and, where needed, image-result support.

### 8.4 Agent development scenario

The acceptance prompt is: “Create an MSX1 application that displays a sprite, moves it with the arrow keys and plays a sound when Space is pressed. Build it, run it and verify the result.”

The agent should inspect project settings, edit C and supported asset data, export, build, read diagnostics and repair errors. It then launches openMSX, waits for observable readiness, sends inputs and captures relevant screenshots or memory evidence. Its final report identifies the generated ROM and the behavior actually checked.

Existing audio resources may be used before the music/sound editor migration is complete. Reliable verification must distinguish successful compilation, successful boot, visual changes, input response and sound playback. A screenshot alone cannot prove audio output or all gameplay behavior. Record unverified behavior explicitly.

## 9. Agent tool contract

Keep the original MCP tool names where compatible and version any changed schema. The initial tool families should cover the following operations:

| Family | Expected operations |
| --- | --- |
| Project | Project information, target/configuration status and supported capabilities |
| Files | List/read/write allowed project files; open a file in VS Code |
| Resources | List, inspect, validate, create, update, preview and export supported resources |
| Build | Build/rebuild/clean/run; retrieve output, structured diagnostics and artifacts |
| Emulator | Start/stop/status, screenshot, RAM/VRAM read and keyboard input |
| Documents | Identify dirty documents and request an explicit save workflow |

Tool results should include operation status, relevant document revisions, validation errors, diagnostics and artifact locations. Builds need identifiers so a client can distinguish an in-progress run from a later run and avoid accidentally starting duplicates after a timeout.

The coordinator should detect stale writes and serialize conflicting resource operations. Keep paths within the intended project, respect workspace trust and use the agent client's normal approval controls. Bind any HTTP server to the intended local interface and handle multiple VS Code windows without silently selecting the wrong project. Keep arbitrary emulator-console access as an explicit advanced capability.

Prefer services that work without an open visual view. The MCP server lifecycle must follow extension activation/disposal, and connection information should be discoverable without storing machine-specific secrets in project files.

## 10. Quality, testing and acceptance

### 10.1 Quality requirements

| ID | Requirement | Proposed verification |
| --- | --- | --- |
| NFR-01 | Preserve user data across editing, cancellation and restart | Document lifecycle, failure injection and recovery scenarios |
| NFR-02 | Keep source/resource formats compatible where promised | Round-trip fixtures and export regression comparisons |
| NFR-03 | Keep the extension host responsive | Profile realistic maps/tilesets; avoid blocking process/export work |
| NFR-04 | Use standard VS Code themes, keyboard conventions and accessible controls | Light/dark themes, keyboard operation and focus review |
| NFR-05 | Activate only when needed and release subscriptions/processes | Activation, close/reopen and disposal tests |
| NFR-06 | Respect workspace trust before executing tools or project scripts | Trusted/untrusted workspace scenarios using the [Workspace Trust API](https://code.visualstudio.com/api/extension-guides/workspace-trust) |
| NFR-07 | Make failures actionable and observable | Deliberately missing tools, invalid JSON, failed exports and emulator errors |

Set measurable latency and memory budgets after profiling the feasibility prototype on named hardware and fixtures. A goal such as responsive drawing must be backed by those measurements before it becomes a release claim.

### 10.2 Verification layers

- **Core regression:** retain useful existing tests for resource constraints, normalization, export and build-output parsing.
- **Host integration:** test document synchronization, grouped edits, dirty-state handling, commands, diagnostics and disposal in an Extension Development Host. See [testing extensions](https://code.visualstudio.com/api/working-with-extensions/testing-extension).
- **Real toolchain:** build maintained MSX1 and MSX2 examples using recorded versions. Check artifacts and deliberately trigger failures.
- **Editor interactions:** test split views, text/visual changes, external edits and cross-resource undo. These require more than pure-function tests.
- **Runtime:** boot the actual ROM in openMSX and check input, screenshots and memory where appropriate.
- **Agent contract:** test schema validation, conflicts, timeout/retry behavior and a complete agent workflow with at least one selected client.
- **Installation:** install the packaged VSIX in a clean profile on each advertised platform and verify that missing dependencies produce useful setup guidance.

Use continuous integration for deterministic checks and supported platform builds. Supplement it with real Mac/emulator sessions where graphical or audio behavior cannot be established by the automated environment.

### 10.3 MVP completion criteria

The MVP is complete when all MVP requirements have evidence, including a clean VSIX installation, successful native Apple Silicon and Windows sample builds, usable tile/sprite editors, reliable save/undo behavior, clickable diagnostics, build cancellation and the supported agent test loop. No unresolved data-loss defect may remain in supported workflows.

Any reduced scope must appear in release notes and the capability report. If Windows validation or a native helper cannot be completed, publish a narrower support claim rather than treating it as implicitly covered by portability.

## 11. Proposed project plan

### 11.1 Schedule baseline

Use **eight weeks** as the initial MVP planning baseline, with **two additional weeks of contingency** for macOS helpers and document coordination. This is consistent with the earlier 4-8 week engineering estimate for a focused MVP, using its upper end because Mac support and agent integration are explicit requirements here.

The feasibility prototype occupies the first two weeks of that plan. Broader editor parity is a **3-6 month total program**, including the MVP. These ranges are estimates for one experienced developer using AI assistance, subject to the feasibility findings and the availability of test hardware. They are not contractual commitments or estimates of AI-only unattended work.

| Phase | Indicative timing | Principal deliverables | Exit criteria |
| --- | --- | --- | --- |
| 0. Baseline and permissions | First 2-3 days of week 1 | Dependency/native-tool inventory, pinned source, license position, selected versions and initial backlog | Internal scope is understood; any distribution permission is tracked separately |
| 1. Feasibility prototype | Weeks 1-2, including phase 0 | Extension host, tile/map shared-document prototype, Mac build/run and minimal MCP path | The critical editing and agent-driven native pipeline demonstrations succeed |
| 2. Core host and build integration | Weeks 3-4 | Project/configuration adapters, task/command integration, diagnostics, cancellation and document coordination | A developer can create/open and build a project reliably |
| 3. MVP feature completion | Weeks 5-6 | Tile/sprite editors, MSXgl providers, emulator tools and agent write/conflict handling | Human and agent workflows pass focused acceptance scenarios |
| 4. MVP validation and packaging | Weeks 7-8 | Apple Silicon/Windows evidence, VSIX, setup guide, examples and known limitations | MVP completion criteria pass; any external release has required permission |
| Contingency | Up to weeks 9-10 if needed | Resolve demonstrated native-tool or document issues | Remaining defects close or scope/support claims are explicitly revised |
| 5. Editor expansion | Following MVP, within months 3-4 where feasible | Production map/world/screen editors, bitmap/meta/animation/software-sprite coverage | Dependency and export parity tests pass per editor family |
| 6. Broader parity and hardening | Within the 3-6 month total range | Music/sound interfaces, additional targets/platforms, performance and usability refinement | Supported feature matrix and regression evidence justify release claims |

Phase 5 and phase 6 are sequencing guides, not fixed-duration promises. Re-estimate after the feasibility phase and MVP. Remote/browser operation and integrated debugging require separate plans and estimates.

### 11.2 Milestones and decisions

| Milestone | Decision supported | Required evidence |
| --- | --- | --- |
| M1: feasibility review | Proceed with the planned architecture or revise scope | Shared tile/map edits, save/undo/reload, native Mac ROM boot and agent tool round-trip |
| M2: development pipeline | Commit to completing the MVP feature set | Real sample builds, accurate diagnostics, cancellation and stable document handling |
| M3: MVP release candidate | Begin permitted internal evaluation or authorized distribution | Packaged install, platform results, agent scenario, setup instructions and known limitations |
| M4: broader release | Advertise the validated editor and platform coverage | Per-feature parity evidence, performance results and license/notice review |

The critical dependency chain is: usable native tools, authoritative document coordination, reliable export/build results, emulator control, then end-to-end agent acceptance. Additional visual editors must not hide unresolved failures in that chain.

### 11.3 Initial implementation backlog

1. Record tool versions and establish a reproducible MSX sample build on Apple Silicon.
2. Create the extension development/debugging setup and a local VSIX package.
3. Add a typed webview bridge and JSON custom editor provider.
4. Implement full-URI document coordination and view synchronization.
5. Prove shared tile/map mutations, undo boundaries and dirty-state behavior.
6. Adapt project settings, tool discovery, build events and diagnostics.
7. Adapt openMSX lifecycle, control protocol and result capture.
8. Expose a minimal MCP contract using the same services.
9. Complete tile/sprite workflows and native MSXgl language providers.
10. Run the human and agent acceptance scenarios, then document supported installation and updates.

### 11.4 Resources and cost model

The core staffing assumption is one lead developer, with maintainer/reviewer time and access to MSX expertise for difficult runtime issues. Required resources include an Apple Silicon Mac, a Windows test environment, VS Code, a chosen AI coding service, compatible MSX tools and a reproducible CI environment.

Estimate financial cost from the agreed development rate multiplied by planned weeks, plus AI service usage, CI/storage and test-environment costs. No rates or subscription commitments have been supplied, so this proposal does not assign a monetary budget. Retain the contingency separately from planned feature work.

## 12. Installation, updates and distribution

Package the extension with `vsce package` to create a `.vsix`. VS Code supports installing this file without a Marketplace listing or a public source repository. A package may be hosted on an authorized website, a GitHub Release or a permitted private file share. See [packaging and publishing extensions](https://code.visualstudio.com/api/working-with-extensions/publishing-extension).

On macOS, open the Command Palette with **Shift+Command+P**, choose **Extensions: Install from VSIX...**, and select the downloaded package. The equivalent command-line installation is:

```sh
code --install-extension msxdevstudio-vscode-0.1.0.vsix
```

The filename is illustrative. Automatic updates are disabled by default for VSIX installations; provide versioned downloads and instructions to install a newer package. See [installing from a VSIX](https://code.visualstudio.com/docs/configure/extensions/extension-marketplace#_install-from-a-vsix).

Prefer a portable extension package that resolves separately installed native tools. If native modules or bundled executables are introduced, assess whether platform-specific packages are needed. Document external dependencies and provide a setup check; downloading an extension alone does not guarantee that the compiler and emulator are installed.

Marketplace publication can be added later for discovery and update convenience. Keep the author-permission gate, third-party notices and branding decision independent of the chosen delivery channel.

## 13. Principal risks and responses

| Risk | Consequence | Response and decision point |
| --- | --- | --- |
| Author declines derivative distribution | The extension remains a personal-use project | Permission has already been requested; if declined, continue personal development and local installation, and remove external distribution from the delivery scope |
| Missing/incompatible macOS helpers | Some builds or conversion rules fail | Inventory and execute native tools during weeks 1-2; replace, build or narrow affected features |
| Independent editor document copies | Lost edits, stale assets and inconsistent undo | Central coordination and early multi-view/dependency tests |
| A failed export leaves a usable old header | Compilation appears successful while the ROM contains old assets | Make export failures part of the overall failed result and expose them to users and agents |
| AI-generated code passes weak checks | Hidden host, platform or MSX errors reach users | Human review, meaningful regression cases and real ROM/emulator evidence |
| Scope grows to full IDE parity immediately | MVP date becomes unreliable | Fix the MVP feature matrix; schedule additional editors after the critical pipeline works |
| Emulator output is over-interpreted | Agent reports behavior it has not verified | Define observable assertions and report visual, input and audio checks separately |
| Remote environments are treated as local | Tools run on the wrong machine or cannot display an emulator | Limit initial support to local desktop workspaces and design remote support separately |
| Upstream diverges during the port | Maintenance cost and format drift increase | Track upstream versions, isolate adapters and agree contribution boundaries |

## 14. Decisions to confirm before implementation

The following decisions shape execution; they do not require withholding the technical feasibility work already permitted by the license.

- **Release intent:** personal use while the author's response is pending, with personal use as the fallback if permission is declined. Broader distribution is conditional on written permission.
- **MVP boundary:** tile/sprite editors with a tile/map architectural prototype, or a revised feature tradeoff that includes a production map editor.
- **Platform commitment:** Apple Silicon first, Windows compatibility, and the availability of Intel Mac/Linux validation.
- **Tool versions:** supported MSXgl/SDCC/Node.js combination and the treatment of optional native converters.
- **AI clients:** the coding assistant used to build the extension and the first MCP-capable client used for runtime acceptance.
- **Maintenance model:** shared-core collaboration with the original author or a maintained internal/authorized fork.
- **Release ownership:** the person responsible for reviewing acceptance evidence, licensing and distribution.

The immediate deliverable should be the feasibility prototype and its evidence record. That record should establish whether the proposed document model and native Mac toolchain support the planned MVP before the remaining editor migration is scheduled in detail.

## 15. Starter prompt for a VS Code AI coding agent

Follow the repository setup in section 16, then open the repository root containing this proposal in VS Code. Make the Markdown file available to the coding agent, using a file attachment or file reference if the agent supports one. Copy the prompt below into a new agent session. This starts phases 0-1 and targets milestone M1; it does not authorize publishing the extension or proceeding through the entire MVP.

```text
Implement the feasibility prototype for MSXDEVStudio for VS Code.

SPECIFICATION

Read MSXDEVStudio-VSCode-Project-Proposal.md in this workspace in full before making changes. Use it as the product specification, especially sections 2-7, 8-10 and the phase 0-1/M1 scope in section 11. Section 15 is this execution prompt, and section 16 defines the starting repository layout. Follow applicable repository instructions and your environment's permissions. If the proposal is missing or ambiguous about a decision that prevents useful work, ask for that information. Do not substitute assumptions for having read it.

The proposal describes planned behavior, not a working extension. Inspect the source and verify its assumptions. Record material discrepancies and proposed design adjustments without silently changing the specification or expanding scope.

OUTCOME AND BOUNDARIES

Build a local, reviewable prototype that establishes whether the document architecture, native Apple Silicon toolchain and agent integration are viable. Use VS Code as the development IDE and an Extension Development Host to exercise the extension. Begin implementation after inspecting the workspace and writing a short plan; do not stop after producing a plan or a scaffold.

Work within the personal-use scope described in section 2.3. The project owner has already asked the author for permission; no grant is recorded. Do not block personal-use implementation on that response or ask the owner to request it again. If permission is declined, continue for the owner's use only. Preserve licenses and notices. Do not publish packages, push changes, contact the author or distribute a VSIX. Building and installing a local package for the owner's evaluation is in scope. Keep existing user changes and the original desktop implementation intact. Avoid broad repository moves until the prototype proves they are useful.

The prototype is limited to one active local MSX project, a thin tileset/map editing slice, real export/build/run, and minimal MCP tools. Full editor parity, polished project wizards, music/sound editors, integrated debugging, remote development and browser-only VS Code are outside this task. The two-week estimate is a planning boundary, not evidence of completion.

STARTUP

1. Inspect the workspace, version-control status and applicable agent instructions. Locate this proposal, any existing implementation and local tool installations before creating or downloading anything.
2. Follow section 16: reuse the owner's fork or history-preserving private checkout if already open, and use extensions/vscode/ for the new extension. Otherwise obtain an isolated checkout of https://github.com/GaragusoPD/MSXDEVStudio, using the reviewed commit ba08e8298a9531845ad7f4c5a28cbce96cb2b863 as the initial baseline. Record the actual revision. If that baseline cannot be obtained, explain the difference before relying on another revision. Do not reset or overwrite an existing checkout, create a second unnecessary source copy, or create/publish a remote repository without instruction.
3. Read the relevant shared MSX modules, build/project/emulator services, preload bridge, tileset store, tile/map sessions, MCP implementation, license and existing tests. Identify what is reusable and what depends on Electron or shared renderer memory.
4. Inventory OS/architecture, Node.js, MSXgl, SDCC, openMSX and native helpers. Record actual versions and executable validation results. Use normal environment approval mechanisms for operations that require permission. Continue independent implementation if a tool installation or hardware check is blocked.
5. Write a short implementation plan and an evidence checklist in the workspace. Make routine reversible implementation decisions yourself; ask only for information or authorization that is genuinely required.

IMPLEMENT IN VERTICAL SLICES

A. Extension development setup

Create the smallest useful TypeScript extension with build, type-check, focused test, packaging and Extension Development Host launch configurations. Add a documented command to open the prototype. Keep build commands reproducible and versions recorded. Preserve the original project layout where practical; an extension subdirectory and small reusable adapters are acceptable.

B. Authoritative document coordination

Start with CustomTextEditorProvider for JSON resources and reuse the Vue drawing components and shared hardware/export logic where practical. Use a typed, validated message bridge in place of Electron IPC. Treat VS Code TextDocuments as authoritative and coordinate documents by full URI. Keep zoom, selection and other view-only state local to each webview.

Prove an actual tileset and dependent map displayed together, including a narrow map operation that modifies shared tile data. A limited map UI is sufficient; a placeholder that never exercises shared mutations is not. Implement synchronization across views, dirty-state handling, gesture-level undo/redo, save/revert, external edits and close/reopen. Define and exercise the transaction behavior for changes affecting both map and tileset. Avoid separate competing authoritative histories or direct disk writes that bypass open text documents.

C. Native Mac export/build/run

Reuse the existing services behind a small VS Code adapter. Configure a standalone Node executable and usable native tools; do not treat Linux binaries or the VS Code executable as Mac-compatible build tools. Resolve openMSX paths correctly. Export a supported asset, compile a real MSX sample and boot the resulting artifact in openMSX on Apple Silicon.

Expose build output and clickable diagnostics. Ensure a resource-export failure prevents an overall success result even if an old header still compiles. Establish a clear saved snapshot for builds and manage the lifetime of processes started by the prototype. Inventory unsupported optional helpers and report their affected features precisely.

D. Minimal agent integration

Adapt the existing MCP implementation so the agent and human commands call the same document/resource/build/emulator services. Reuse compatible tool names and schemas. Include enough operations to inspect the project, read/update a supported resource, export/build, inspect problems, start/stop openMSX, send keyboard input, capture a screenshot and inspect relevant RAM/VRAM.

Make the server lifecycle and current-project identity explicit. Preserve protections for unsaved work, reject stale/conflicting writes and validate paths and inputs. Operations must work without requiring a visual editor to remain open. Provide connection instructions for one selected compatible MCP client without assuming that every agent uses the same configuration file.

E. Demonstration and evidence

Use a small maintained sample with known assertions, such as moving a visible sprite using arrow keys. Complete a real edit/export/build/run/inspect iteration through a compatible AI agent if one is available. Capture before/after state that supports the claimed behavior. If only a protocol client is available, test the tools that way and label the AI-agent demonstration as pending. Do not describe mocks, static screenshots or a successful compile as proof of native boot or interactive behavior.

ACCEPTANCE CHECKLIST FOR M1

- The extension launches in an Extension Development Host, and a locally packaged VSIX can be installed in a clean evaluation profile.
- A tileset and dependent map share live data; edits, undo/redo, save/reload, text/external changes and split views behave as documented without losing changes.
- A supported native Apple Silicon configuration exports and compiles a real ROM, which boots in openMSX.
- An intentionally invalid asset/export and an intentional compiler error produce accurate failure results; source diagnostics navigate correctly.
- Human commands and MCP tools use the same services; a conflicting agent write is rejected without overwriting unsaved work.
- The agent/tool loop sends an input and obtains screenshot or memory evidence of a known change; any limits of the chosen client are recorded.
- Build, type checking and meaningful focused regression/integration checks pass for the implemented slice. Pre-existing failures are identified separately.
- Setup, commands, exact versions, limitations and evidence can be reproduced by another developer.

Do not add broad tests that merely mirror the implementation. Prioritize tests for document conflicts, cross-resource edits, exported output, failure propagation and the MCP contract. Use real toolchain/emulator checks where those are the claims being made. Test Windows or other platforms if the necessary environment is available, but keep untested platform claims out of the prototype results.

DELIVERABLES AND COMPLETION

Leave the working source, focused tests, sample fixtures, VS Code development configuration and local package instructions in the workspace. Add a feasibility README and an M1 evidence report with the upstream revision, tool versions, commands, actual outcomes, artifact/log locations, architectural decisions, remaining risks and the recommended next step.

Map each acceptance item to Passed, Failed or Not run, with supporting evidence or a concrete blocker. Include restart/continuation instructions and the next useful work item if the prototype is unfinished. Never mark the milestone complete when a required native or agent demonstration remains unverified.

Continue through the feasible implementation and validation work rather than repeatedly asking whether to continue. Give concise progress updates and disclose meaningful blockers promptly. If a blocker affects only one slice, continue the others. Finish with a concise account of what runs, how to launch it, what was tested, what remains unverified and whether M1 supports proceeding to the MVP. Stop at the feasibility milestone for review before implementing later project phases.
```

## 16. Starting the repository and the first agent session

### 16.1 Recommended repository approach

Start with a fork of MSXDEVStudio and develop the extension in that repository. This preserves the original history, makes upstream updates easier to incorporate and supports contributing reusable improvements back. A new empty repository is unnecessary for the recommended source-reuse approach.

A GitHub fork of a public repository is public. If private development is preferred, create a separate private repository populated from a local clone while preserving the original history, license and notices. This is a separate repository rather than a private GitHub fork of the public project. See [GitHub fork visibility](https://docs.github.com/en/pull-requests/reference/forks#visibility-of-forks).

Source visibility and permission to distribute an installable extension are separate questions. The reviewed license expressly permits forks and publishing modified source. Under the project owner's stated fallback, ready-to-run builds remain for the owner's use if the author declines permission. Neither creating a repository nor running the personal-use prototype needs to wait for the response.

### 16.2 Setup sequence

1. **Create the source repository.** Fork the original project into the owner's GitHub account, or use the private, history-preserving alternative above if the work should remain private.
2. **Clone it locally and open the repository root in VS Code.** Work in the source checkout so the agent can inspect existing services and editors directly.
3. **Configure the remotes.** Use `origin` for the owner's repository and `upstream` for `https://github.com/GaragusoPD/MSXDEVStudio.git`. Keep `main` aligned with upstream deliberately, and perform prototype work on a separate branch.
4. **Create `vscode-feasibility`.** Prefer the reviewed commit `ba08e8298a9531845ad7f4c5a28cbce96cb2b863` as the starting point. If using a newer revision, document the differences from the proposal's baseline. Preserve any existing work when creating the branch.
5. **Copy this proposal into the repository root.** Retain the filename `MSXDEVStudio-VSCode-Project-Proposal.md` so the starter prompt resolves the specification without editing its references.
6. **Add the extension under `extensions/vscode/`.** Initially reuse the existing shared modules through small adapters. Let the prototype determine whether extracting separate packages is worthwhile.
7. **Start the coding agent with section 15.** Attach or reference this Markdown file and state that the current workspace already contains the source checkout. The agent should inspect and reuse it rather than downloading another copy.
8. **Review the M1 evidence before expanding scope.** Build and install the VSIX locally for evaluation. Publishing source changes or distributing packages is a separate action from running the local prototype.

### 16.3 Initial layout

```text
MSXDEVStudio/
  src/
    main/                 Existing services
    preload/              Existing desktop communication bridge
    renderer/             Existing Vue editors
    shared/               Reusable MSX logic
  extensions/
    vscode/               New extension and VS Code host adapters
  MSXDEVStudio-VSCode-Project-Proposal.md
  package.json
  LICENSE
```

Keep the initial changes focused on launching the extension, opening a real asset editor and proving shared tile/map editing. Preserve the working desktop code while adapting the host interfaces. The larger package structure in section 7.1 is a possible destination after the prototype establishes the useful boundaries.

The starter prompt authorizes local prototype implementation and evaluation. It does not direct the agent to create remote repositories, push changes or publish releases. The owner can perform those repository-management actions separately when desired; the existing source license and any written permission continue to govern distribution.
