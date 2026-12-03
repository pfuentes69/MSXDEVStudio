# R2 design note: editors that change more than one file

Status: **approved by the owner on 2 December 2026**, including open
questions 1, 2 and 5 below. Follows [R1-VUE-SPIKE.md](R1-VUE-SPIKE.md)
section 6. **All six steps done** (section 8), including the desktop dialogs
(the owner chose an async `ask()` seam). Every resource editor of the desktop
app now runs in VS Code.

## 1. The problem

The R1 spike showed that a desktop Vue editor runs unchanged in a VS Code
webview when it edits **one** file. The tileset, map, meta-tile and pose
editors don't. On the desktop they share one window, and they keep several
files consistent through three in-process mechanisms:

| Mechanism | What it does | Where |
| --- | --- | --- |
| **Shared tileset store** | One `TilesDoc` per `.tiles.json`, held for every editor that draws with it. The map editor's fork and edit-in-place, and the meta-tile editor's painting, write *into* it. | `stores/tilesetStore.ts` (`load`, `set`, `adopt`, `appendReorder`) |
| **Reorder bus** | Deleting or reordering tiles emits a `TilesReorderEvent`. Every open map session renumbers its cells at once (`replayReorders`) and stamps `tilesetReorderSeen`. Closed maps are not touched: they replay the tileset's `reorderLog` when they next open, and the exporter replays it before every export. | `shared/tile-editor.ts` (`emitTilesReordered`/`onTilesReordered`), `map/session.ts` |
| **Direct writes to other files** | Removing a meta-tile reaches open maps through `onMetaRemoved`/`provideOpenMaps`, and rewrites closed maps on disk with `fs:write`. | `editors/meta-removal.ts` |

In VS Code each of those files is its own `TextDocument`, and each editor tab
is its own webview with its own JavaScript context, so its own Pinia store
and its own copy of every module-level bus. A tile reorder in the tileset tab
would never reach a map open in another tab. Two tabs holding the same
tileset would each have a private copy.

## 2. Constraints

- **The TextDocument stays the only authority (D1).** Dirty state, save,
  revert, hot exit and undo are VS Code's.
- **One gesture is one undo step, across every file it changes (D4).** VS
  Code already does this for an extension's multi-file `WorkspaceEdit`: one
  Cmd+Z reverts all of it, with no dialog, as checked by hand in M1. Cross-file
  edits that arrive as *separate* edits break it. Undoing one would leave the
  other behind, which is the dangling-cell case from M1.
- **The desktop editors change as little as possible.** The R1 spike changed
  none. This design needs a few small, generic changes (section 5), none of
  them specific to VS Code in behaviour.

## 3. Decisions proposed

| # | Decision | In one line |
| --- | --- | --- |
| D7 | **Every file a webview holds is a mirror of its TextDocument** | The bridge serves `fs:read`, `fs:write` and `fs:changed` for *any* project path through the host, not only the tab's own file |
| D8 | **One gesture, one `WorkspaceEdit`** | The bridge collects every file dirtied in one JavaScript task and sends them as one batch; async flows mark their extent explicitly |
| D9 | **Consequences in other tabs are computed by the host** | When a batch changes a tileset's reorder log, the host renumbers every *open* map drawn with it inside the same `WorkspaceEdit` |
| D10 | **Stale edits are refused per file** | Every file in a batch carries the revision it was based on; one stale file refuses the whole batch, and that webview reloads |
| D11 | **Undo is VS Code's, per document** | The tile and map sessions adopt the undo route (`editors/undo-route.ts`), as the sprite session did |

### D7: every file is a mirror

The R1 bridge answers `fs:read`/`fs:write` only for its own path. It is
generalized:

- `fs:read(path)`: the TextDocument's text if VS Code has the file open,
  dirty or not; otherwise the disk. This is what lets
  `tilesetStore.load(tileset)` in a *map* tab get the same tileset text the
  tileset tab shows, unsaved edits included.
- `fs:changed`: the host tells every webview about each file it has read,
  whenever that file's TextDocument changes from anywhere else. The desktop's
  existing outside-change path does the rest: `adopt` in the tileset store,
  `watchResourceFile` in each session.
- `fs:write(path)`: becomes part of the current batch (D8) instead of
  writing the disk.

So the "two copies of one tileset" problem the shared store solves on the
desktop is solved here by authority plus revisions instead. Each tab's copy is
a mirror of the one TextDocument, kept current by `fs:changed`, and protected
from racing tabs by D10.

### D8: one gesture, one edit

The R1 glue turned each `tabsStore.setDirty(path, true)` into an edit of one
file. Generalized:

1. On `setDirty(path, true)` for **any** path, the bridge records the path
   and schedules a flush at the end of the current task (`queueMicrotask`).
   The tileset store already calls `setDirty` for the tileset in `set`, so a
   map fork marks both the map and the tileset.
2. The flush serializes each recorded path through the document's own
   serializer (section 5) and sends one `edit` with every file and its base
   revision.
3. The host applies them as **one** `WorkspaceEdit`, so a fork, an
   edit-in-place or a reorder is one undo step in every file it touched.
   Files that are not open are opened in the background by the edit, as VS
   Code's rename refactoring does. They become dirty and Save All saves
   them.
4. After the flush the documents count as clean in the webview. That is the
   generalized form of R1's `session.dirty = false` (R1 finding 3).

**Async flows.** A flow that awaits between writes spans several tasks:
meta removal reads each closed map with `await fs:read`, then writes it. It
would become several undo steps. Proposed: a small `transaction(fn)` helper
in the desktop (no-op there) that the bridge uses to hold the flush until
`fn` settles. Only two flows need it, meta removal and the unlocked sheet
import.

### D9: the host computes what other tabs must follow

The desktop's reorder bus is in-process. Relaying it between webviews would
make each map's renumbering a *separate* edit, so undoing the reorder would
leave the maps renumbered. Instead, the host does it in the same edit:

- When a batch contains a tileset whose `reorderLog` grew, the host looks at
  every **open** map TextDocument drawn with that tileset and applies the
  pending entries. These are the entries newer than the map's
  `tilesetReorderSeen`, applied with the shared `replayReorders`, which also
  moves the stamp. They are added to the same `WorkspaceEdit`.
- It is idempotent through the stamp. A map that was already renumbered in
  the batch (the map tab that started the gesture, through its own local
  bus) has the new stamp and gets nothing more.
- **Closed** maps are left alone, exactly as on the desktop: they replay the
  log when opened, and the exporter replays it before export.

This uses only shared pure functions (`replayReorders`, `remapTiles`). It is
the M1 coordinator's existing job, knowing which map uses which tileset,
extended by one rule.

Meta removal needs **no** host rule. Seen from one webview, every map not in
that webview is "closed", so `meta-removal.ts` already reads it with
`fs:read`, which now returns the live TextDocument, and writes it with
`fs:write`, which joins the batch. The map tab showing it gets `fs:changed`
and reloads. The unlocked sheet import works the same way.

### D10: stale edits

Two tabs can edit the same tileset: the tileset tab paints, the map tab forks.
Each file in a batch carries the revision its webview last saw. The M1
coordinator already refuses stale operations this way. If any file is stale,
the host refuses the whole batch, and that webview reloads the files from
their TextDocuments. The user loses one gesture, never a document.

The host takes webview messages **one at a time, in arrival order, across
every view** (`VueEditorHost.queue`). The check above is only meaningful
against edits that have landed: when each message was handled on arrival,
a second stroke sent while the first was still being applied was compared
with a document the first had not changed yet, and refused. The same race
made an editor's Export (a save, then `resources:exportOne`) export the file
as it was before the save. Both were found in the owner's check on
3 December and are pinned by tests in group "R2 step 3".

### D11: undo per document

With D8, every gesture is one multi-file VS Code edit, so VS Code's undo
already does what three desktop mechanisms exist for:

- **The tile session's `unmap`.** It republishes a reorder's exact inverse on
  undo. Not needed here: the reorder's own edit included the renumbered open
  maps, and undo reverts all of them.
- **The map session's slot-level undo (`swapTileEdits`).** It guards against
  an undo putting back a tile another editor changed since. VS Code handles
  this itself: when another edit has touched one of the files since, it
  splits the undo and warns (M1 finding 5).
- **The tile session's restart across a banked/unbanked flip.** Same reason.

The visible difference from the desktop is that undo follows the **document**,
not the tab. Cmd+Z in the tileset tab undoes the latest edit to the tileset,
even if the map tab made it (a fork), and that undoes the map's half too. That
is standard VS Code behaviour.

## 4. Each cross-file flow under this design

| Flow | Desktop today | Here |
| --- | --- | --- |
| Map: fork a tile while painting | Map session + `tilesetStore.set` | Both files dirtied in one task, one batch, one undo step (D8) |
| Map: edit a tile in place | Writes the tileset only; every cell showing it changes | One file batch; the tileset tab and other map tabs reload through `fs:changed` |
| Tileset: reorder or delete tiles | Reorder bus to open maps; log for closed ones | The tileset edit plus host-renumbered open maps, one undo step (D9); closed maps replay the log on open |
| Meta-tile: paint (copy-on-write into the tileset) | `tilesetStore.set` from the meta tab | Meta and tileset in one batch |
| Remove a meta-tile from a tileset | `onMetaRemoved` for open maps, `fs:write` for closed ones | Every other map is "closed" to the webview: `fs:read`/`fs:write` through the host, in one `transaction` (D8) |
| Owned meta saved, attached tilesets refresh | `emitAnimSaved` bus | The tileset tab reloads on `fs:changed` of the meta and re-resolves it. One open question: the desktop refreshes on *save*, but here the meta's edits reach the tileset tab at every change (section 7) |
| Sheet import, unlocked | Opens the target's tab and commits to its session | Writes the target through `fs:write`, which joins the batch; the target's tab reloads |
| Banked promotion (replaces the tileset wholesale) | `tilesetStore.set`; tile session restarts its history | One batch; nothing special |

## 5. Desktop changes needed

All are small and change nothing in the desktop's own behaviour:

1. **`external-changes.ts`:** `WatchedResource` gains `markClean()`, and the
   module exposes the registered resources by path, so the bridge can
   serialize and clean any document a webview holds without knowing its
   editor.
2. **`tilesetStore`:** registers itself through that contract. Its
   serialization, including the reorder log, moves out of `save` into
   `serialize(path)`, and it gains `markClean(path)`.
3. **The tile and map sessions** adopt `undo-route.ts`, as the sprite session
   did.
4. **A `transaction(fn)` helper** (no-op on the desktop), used by
   `meta-removal.ts` and the sheet import.
5. **Seams like R1's** (`isTypingTarget`, the terminal) wherever the
   tileset and map bundles pull in the workbench. Found as they are bundled.

## 6. Order of work, and how each step is tested

| Step | Deliverable | Proof |
| --- | --- | --- |
| 1 | The generalized bridge (D7, D8, D10) and the host's batch edit; the sprite editor moved onto it | The R1 tests unchanged, plus host tests: a two-file batch is one undo step, and a stale file refuses the batch |
| 2 | The Vue tileset editor (`.tiles.json`) | The 13 M1-B tests ported from the canvas editor (edit, undo/redo, save/revert, external change, split view, close/reopen) |
| 3 | The Vue map editor, its tileset in a separate tab | Fork and edit-in-place as one undo step across tabs; a reorder in the tileset tab renumbers the open map in the same undo step (D9); closed maps replay on open |
| 4 | Meta-tile and pose editors; meta removal; the unlocked sheet import | Meta removal with one map open and one closed, as one undo step |
| 5 | Retire the M1 canvas editors | The coordinator's document tracking remains as the host's document service |
| 6 | Remaining single-file editors (sfx, music, screen, world, bitmap tiles…) | The R1 test set per editor |

Steps 1–3 are the bulk of the risk. After step 3 the design is proven or
disproven on the hardest pair of editors.

## 7. Risks and open questions

1. **Undo follows the document, not the tab** (D11). This is the VS Code
   convention, but it differs from the desktop. **Accepted by the owner.**
2. **Live versus save-time propagation.** The desktop refreshes some things
   when a file is *saved* (an owned meta's tiles into attached tilesets).
   Here every edit reaches the TextDocument at once, so the other tabs see
   unsaved edits too. That is probably the better behaviour, but it is a
   change. **Accepted by the owner: live.**
3. **Whole-document edits on every gesture** (R1 finding 5) now also cover
   the tileset on every map fork. Measure on the largest demo map in step 3
   before deciding whether a minimal diff is needed.
4. **Bundle size.** The map session alone is 3,100 lines and imports the
   tile, meta and pose sessions. Each map tab loads all of it. That is
   acceptable, but measure it.
5. **Explicit transactions** are a rule desktop authors must remember for
   async multi-file flows. The alternative, holding the flush while any
   `fs:read` is in flight, is automatic but harder to reason about.
   Recommendation: explicit, for the two flows that need it. **Accepted by
   the owner: explicit.**

## 8. Progress

### Step 1: the generalized bridge (done 2 December)

- **Desktop.**
  - `editors/external-changes.ts`: `WatchedResource.markClean()`, and
    `watchedResourcesAt(path)` to find what each editor registered for a path.
  - The sprite session provides `markClean`.
  - `editors/transaction.ts`: `transaction(fn)` and `setTransactionHook`,
    which does nothing on the desktop.
  - Unit tests for each. Nothing changes in the desktop's behaviour:
    renderer tests 406/406.
- **Webview** (`src/webview-vue/documents.ts`, replacing `bridge.ts`):
  - It answers `fs:read`, `fs:write` and `fs:changed` for any project path,
    plus `fs:stat`/`fs:create` through the host.
  - A `setDirty(path, true)` for any path, and any `fs:write` of another file,
    joins the task's batch; a transaction holds the batch.
  - The flush serializes through what the session registered, sends one
    `edit`, and calls `markClean`.
  - The glue no longer knows about the sprite session's `dirty` flag.
- **Host** (`src/host/vue-editors.ts`):
  - Each view holds a text and a sequence number per file. A batch is checked
    file by file (D10) and applied as one `WorkspaceEdit`.
  - A file that isn't open is opened in the background by the edit. A new
    file is created, then filled. VS Code is expected to create it empty on
    disk and hold the text unsaved until a save; not tested yet (see below).
  - Files VS Code doesn't have open are watched on disk (`**/*.json`).
  - What the view will hold is recorded *before* the edit is applied, so it
    never hears its own edit back.
- **Tests.** 3 new integration tests (`R2.read`, `R2.twoFiles`, `R2.stale`)
  and the 11 R1 tests unchanged; 38/38 overall. The two-file test was checked
  by making the bridge send each file as its own edit: it then fails with
  "one undo to revert both files".
- **Not yet covered:** a new file created by an edit (`base: null`) is
  implemented, but no test exercises it until step 4's unlocked sheet import.
  The `transaction` hold is tested on the desktop side only, until meta
  removal uses it in step 4.

### Step 2: the desktop tileset editor (done 2 December)

- **Desktop**, no behaviour change (renderer tests 409/409):
  - The tileset store registers each document it holds for the bridge
    (`registerWatchedResource`, new in `external-changes.ts`, which lists a
    document without watching the file a second time). Its serialization,
    reorder log included, moved out of `save` into `serialize(path)`, and it
    gained `markClean(path)`.
  - The tile session adopts the undo route: `undo`/`redo` check it first,
    and the tab's buttons read the new `undoAvailable`/`redoAvailable`.
    Under VS Code the reorder-inverse (`unmap`) path is therefore unused, as
    D11 said.
  - Unit tests for each.
- **Webview.** The glue was split into `common.ts` (theme, undo route,
  workers, mounting, the commit hook) and one entry per editor (`sprite.ts`,
  `tiles.ts`). Vite builds both entries, with what they share in `chunks/`.
- **Host.** One provider per editor. **The Vue tileset editor is now the
  default for `*.tiles.json`**; the M1 canvas one is still available under
  Reopen Editor With….
- **Found while porting the tests:**
  - **Broken JSON.** The M1 coordinator refused operations on a document
    whose text did not parse. The bridge would instead have accepted the
    editor's next stroke and overwritten text being typed. Now the host
    refuses an edit to a file whose current text is not valid JSON, and the
    webview shows a banner while its own file does not parse (`fileProblem`).
  - **Opening edits nothing.** The editor's text differs from the demo file
    only by the `metas` key the normalizer fills in (M1 finding 3). The
    document changes only at the first edit.
  - **Reloads are coalesced.** The desktop's outside-change path waits 80 ms
    for more changes, so a change arriving within 80 ms of another is what
    the editor loads. That is harmless, but tests must wait for the reload
    before acting.
- **Tests.** 10 integration tests (group "R2 step 2"), ported from M1-B: load
  (reorder log kept), a stroke is one edit, VS Code undo/redo, the Undo
  button, a split view, broken JSON, the editor's Save (log kept on disk), a
  disk change to a clean document, a disk change to a dirty one, and close
  and reopen. 48/48 overall. The three M1-B tests that need a map (render a
  map from its tileset, fork, split undo) and edit-in-place move to step 3.

### Step 3: the desktop map editor with its tileset in another tab (done 2 December)

The design holds on the hardest pair of editors. Each of these is an
integration test in group "R2 step 3", with two Vue tabs open (tileset and
map):

| Claim | Result |
| --- | --- |
| The map opens with its tileset, read through the bridge | Same tileset text as the tileset tab; no channel unanswered |
| A stroke in the tileset tab reaches the map tab | The map's tileset store reloads |
| **A fork from the map tab is one undo step across both files** (D8) | New tile 64, cell repointed; one Cmd+Z in the map tab reverts both, and the tileset tab follows |
| An edit in place changes only the tileset, and every view follows | No cell of the map moves |
| Undoing only the tileset's half of a fork | VS Code splits the undo; the map reports the missing tile (`dangling`) |
| **A reorder in the tileset tab renumbers every open map in the same edit** (D9) | Tile 35 moved to 36: 453 level-map cells and 12 background-map cells renumbered, both maps stamped with the new log entry; one Cmd+Z in the tileset tab reverts all three files |
| A closed map is not touched by a reorder | Even while VS Code still holds its text: "open" means shown in a tab |
| The map's own Save writes the map and its tileset | Both saved, disk equals both documents |

- **Desktop**, no behaviour change (renderer tests 410/410): the map session
  provides `markClean`, takes the undo route (a floating selection still
  undoes locally, since it is not in the document), and its tab reads
  `undoAvailable`/`redoAvailable`.
- **Extension:**
  - a map entry (`map.ts`), and the Vue map editor as the default for
    `*.map.json`; the M1 canvas map is an option;
  - D9 in the host (`addConsequences`);
  - two semantics, both found by the tests (below).
- **Found:**
  - **`fs:write` means "write".** On the desktop a map's Save writes the map
    and then its tileset. Through the bridge the tileset's write had become
    an unsaved edit. Now every `fs:write` is applied, so it stays undoable,
    and then saved, as the desktop's write lands on disk. A dirty mark stays
    an unsaved edit.
  - **The pair save needs the host.** The desktop map saves its tileset only
    if the store says it is dirty, and the bridge marks it clean once VS
    Code holds the change. So when an editor saves its own document, the
    host also saves the files that editor changed and left unsaved.
  - **D9's "open" means "shown in a tab"**, not "loaded": VS Code keeps a
    document's text for a while after its tab closes. Renumbering it would
    leave a dirty map nobody is looking at.
  - **Desktop dialogs do not work in a webview.** `window.confirm` returns
    false at once, showing nothing; the webview sandbox has no
    `allow-modals` (test `R2s3.confirm`). The map asks before replaying a
    closed map's missed reorders, so in VS Code it always "declines". The
    editors had 22 `window.confirm` calls (9 in the map session), and all
    of them would answer "no" unasked. **Fixed (the owner's choice: an async
    seam).**
    - Desktop: `editors/dialogs.ts` provides `ask(message)`, which is
      `window.confirm` unless a host installs a dialog. All 22 calls became
      `await ask(...)`, and six synchronous functions became async
      (`switchToBanked`, `switchToRepeat`, `rebuildBanks`, `setIndexed`,
      `bankPicture`, `reserveBitmapTile0`), with their tests awaiting them.
      Renderer tests 412/412.
    - VS Code: the webview installs a host that asks the extension, which
      shows a modal warning with an OK button. The integration tests answer
      through a hook (`answerDialogs`) and check which questions were asked.
      The closed-map test now sees the map ask "…reorganized 1 time since
      this map was last opened…" and then renumber its 453 cells as an
      unsaved edit, as on the desktop.
    - The workbench's own confirms (explorer, git, project settings) were
      left alone: they never run in a webview.
- **Risks 3 and 4, measured.**
  - A fork sends about 29 KB (the 9.5 KB map and the 19 KB tileset), and
    the fork test, undo and both tabs updating included, takes about 220 ms.
    Not a problem at demo sizes.
  - A map tab loads about 330 KB of JavaScript (map entry, shared Vue and
    Pinia chunk, the map and tile sessions). Acceptable.
- **Running the suite.** VS Code's `undo` command needs the test window to
  have focus with the display awake. One run made while the Mac was in use
  failed every undo test, the M1 ones included, and the next run with
  `caffeinate -d -i` passed. Run the suite with `caffeinate -d -i` and leave
  the machine alone.
- **Tests:** 11 in the group (the dialog ones included), none pending; 59
  passing overall.

### Step 4: meta-tiles across tabs, poses, the unlocked sheet import (done 2 December)

| Claim | Result (group "R2 step 4") |
| --- | --- |
| A meta-tile is attached in the tileset tab and placed in the map tab | Its art becomes tiles; the map places it |
| **Removing it from the tileset tab takes it off the map in the other tab, as one undo step** | It asks first, naming the map; tileset and map change in one edit, the map renumbered with the tileset (no missing tiles); one Cmd+Z brings it back to both |
| The pose editor opens the meta-tile; a stroke is one edit; **the tileset follows it live** | The attached tileset re-resolves the new art without a save (the owner's choice) |
| The sheet import can make a new file | Written and saved, and it opens in a VS Code tab |
| The sprite list's sheet import is no longer locked | Both pickers are free (was locked since R1) |

- **Desktop**, no behaviour change (renderer tests 413/413):
  - the pose (`anim`) and bitmap-meta (`meta`) sessions provide `markClean`
    and take the undo route;
  - meta removal brackets its changes with `beginTransaction()`, a new
    lower-level form of `transaction()` that adds no tick to the caller.
    Wrapping the body in a function changed the order in which two status
    lines were written on the desktop, which a test caught.
- **Extension:**
  - a pose entry (`poses.ts`, both suffixes, the tab's mode from the file's
    name), the default editor for `*.anim-tiles.json` and `*.meta-tiles.json`;
  - an editor that opens another file (an import's target, a file it made)
    now opens it in VS Code, and the webview stays on its own document;
  - a pose file changed in another tab raises the desktop's `emitAnimSaved`
    in each webview that holds it.
- **Found and fixed:**
  - **D9 must also renumber maps in the batch.** From the tileset tab, a map
    open in another tab counts as closed, so meta removal rewrites it without
    renumbering, as the desktop does for closed maps. On the desktop the open
    map would renumber itself through the event. The host now applies
    pending reorders to maps in the batch too (`consequences`), idempotent by
    the stamp.
  - **Don't save a file the user had left unsaved.** "Write means save"
    would have saved a map open elsewhere along with its own unsaved edits. A
    written file is now saved only if it had no unsaved edits before, except
    the editor's own Save.
  - **New files are created with their text** (`createFile` with
    `contents`). An empty file filled afterwards hung on VS Code's
    "newer on disk" conflict during the save. Also, `WorkspaceEdit.size`
    does not count a file creation, so a creation-only edit was being
    skipped.
  - **A hidden tab's webview does not run.** With `retainContextWhenHidden:
    false` VS Code tears it down and rebuilds it when shown. That is fine,
    since everything lives in the documents, but a test question to a
    hidden tab never got an answer, so `nextState` now times out with a
    message saying so.
- **Observed, not fixed:**
  - A pose stroke made **both** the tileset tab and the map tab re-resolve
    the meta-tile. The map tab's edit was refused as stale, it reloaded, and
    a second refresh landed, so one stroke made two tileset edits. Nothing is
    lost, but there are two undo steps. Worth making the refresh happen in
    one place (the host, like D9) in the MVP.
  - The removal's undo failed once in four runs. Six runs with diagnostics
    in place then passed, as did two full suites. It is consistent with the
    focus-dependent undo seen in step 3. If it fails again the test records
    both files' state, and the host log now lists every edit and undo.
- **Tests:** 5 in the group; 63 passing overall, in two full runs.

### Step 5: the M1 canvas editors retired (done 2 December)

- **Removed:** the canvas webview (`src/webview/main.ts`), its provider
  (`src/host/editors.ts`), the operation protocol (`core/operations.ts`,
  `core/protocol.ts`) and the coordinator's view machinery
  (`host/coordinator.ts`), with their unit tests. They remain in git history
  (`bd890c5`). `core/documents.ts` keeps only `minimalReplace` and
  `revisionOf`.
- **Kept, as a small service:** `host/documents.ts` (`DocumentService.writeText`).
  The MCP tools write through an open document with it (a minimal edit, then
  a save), and it refuses a document with unsaved changes.
- **Moved over:**
  - "Open Prototype" became "Open Map beside its Tileset" and opens the
    desktop editors.
  - The M1-B test group, which drove canvas views, is gone; its cases are in
    groups R2 step 2 and 3.
  - The build and MCP groups (M1-C, M1-D) now make their unsaved edits and
    check their views through the Vue tileset editor.
- **Message validation carried over.** The canvas protocol checked every
  webview message with zod, and the Vue protocol had trusted its webview.
  `core/validate.ts` now checks every message, path traversal included, and
  drops malformed ones with a logged reason. It caught a real problem on its
  first run: an `invoke` with no payload (`resources:list`) arrives with no
  `args` key, because `postMessage` drops `undefined`. Zod 4 treats
  `unknown()` as required, so those calls were dropped and editors waited
  forever. `args` is optional now, with a unit test.
- **A test interaction worth knowing:** the ported build test saves the
  tileset to disk, as a build does. It first painted the pixel the step 2
  tests rely on, which made those strokes no-ops. The build and MCP tests now
  paint other pixels.
- **Tests:** 50 passing in two full runs (63 minus the 13 M1-B tests);
  extension unit tests 21 (the canvas operation tests went with the canvas,
  and validation tests were added).

### Step 6: the remaining editors (done 2 December)

Sound effects (`.sfx.json`), music (`.music.json`), screens
(`.screen.json`), worlds (`.world.json`), software sprites
(`.swsprites.json`), bitmap tilesets (`.btiles.json`) and bitmap meta-tiles
(`.meta-btiles.json`). Every resource editor of the desktop app now opens
in VS Code.

- **Desktop**, no behaviour change (renderer tests 413/413). The six
  sessions not yet adapted (sfx, music, screen, world, software sprites,
  bitmap tiles) provide `markClean` (the bitmap tileset's document is the
  tileset store's, registered since step 2) and take the undo route; their
  tabs read the route for their buttons.
- **Extension.** One generic entry, `session-editor.ts`, for any session of
  the common shape (history, `commit`, `undo`/`redo`, `saveSession`), and a
  ten-line entry per editor naming its component and session functions. The
  host maps each entry to its view type (`VUE_VIEW_TYPES`).
- **Tests.** One per editor, on a real file: the demo's `sfx.sfx.json`,
  `demo_msx2`'s `hud.screen.json` and `canyon.btiles.json` copied in, and
  blank music, world, software-sprite and bitmap meta-tile files made with
  the shared `create…` functions. Each checks four things: the editor loads
  with no channel left unanswered; an edit (its export block, a field every
  resource kind has) is one VS Code edit with nothing written to disk; VS
  Code's undo reverts it; and so does the editor's own Undo button. 57
  passing in two full runs.
- **Found and fixed:**
  - **`fs:readBinary` was unanswered.** The screen editor reads its source
    picture as bytes.
  - **The bytes then arrived as JSON, not binary.** `vscode.workspace.fs.readFile`
    returns a Node `Buffer`, which a webview message serializes as
    `{ type: 'Buffer', data: [...] }`, so the page could not decode the PNG.
    The host now returns a plain `ArrayBuffer`. A test copies the screen's
    source picture in and checks that it decodes; without that check the
    channel looked answered and the screen editor would have shipped unable
    to show its source.

### Owner's visual check (2 December): all OK

In a fresh profile with the installed VSIX, on a demo copy holding every
editor's file type, the owner checked all twelve editors and the theme
switch. Each looked like the desktop editor, and an edit, Cmd+Z and the
editor's own Undo worked. Also confirmed:

- the sprite list's sheet import opens;
- deleting a tile asks first, in a VS Code dialog;
- a map fork updates the tileset tab, and one Cmd+Z undoes both;
- pose playback works;
- painting a bitmap meta-tile adds tiles to its tileset;
- the screen's source picture shows;
- sound effects and music play;
- the editors follow a light/dark theme switch.

## 9. What R2 left for the MVP, and what was done (2 December)

- **Derived refreshes in one place: done (D12).** A pose file in a batch (an
  animated tile, a pattern meta-tile) is copied into every tileset shown in
  a tab that attaches it, and mirrored by every map shown in a tab that
  places it. The host does this in the same edit, through the exporter's own
  `refreshTileset`/`refreshMapMetas` (`consequences` → `refreshFromPoses`).
  Those functions gained an optional reader (`ReadText`, default
  `diskReader`), so the host can make them see the batch's text and open
  documents; the exporter's behaviour is unchanged. The webviews no longer
  refresh on their own. The step 4 pose test now checks that one stroke makes
  exactly one tileset edit, and that one Cmd+Z in the pose tab reverts the
  pose and the tileset together.
- **Whole-document edits: measured, and made small.** On a 256 × 192 map
  with three layers (1.75 MB of text) a fork stroke takes about 155 ms,
  against 51 ms on the 64 × 12 demo level (median of five, test "R2 MVP:
  whole-document edits"). That's fast enough. But VS Code keeps the replaced
  text of every edit for undo, and a whole-document replace would keep
  1.7 MB per stroke. The host now applies only the span that changed
  (`minimalReplace`), which also cut that map's undo from 44 ms to 6 ms.
  Diffing in the webview, to send less, is not needed at these sizes.
- **Resources in VS Code: done, in VS Code's own controls.** The desktop's
  Resources panel is not hosted. Instead:
  - an **MSX Resources** view in the Explorer lists the project by kind,
    with the desktop's labels and help; a click opens a file in its editor,
    with Export on each file and New / Export All / Refresh in its title bar;
  - **New Resource…** picks a kind, a name, and a mode for the kinds that
    have one;
  - **New Tiled Screen…** makes a tileset and a one-screen map over it.

  Both write the desktop's own defaults. Those moved from `resourcesStore`
  and `ResourcesPanel.vue` into `shared/msx/new-resource.ts`, which the
  desktop store and panel, the extension's commands and its MCP
  `create_resource` all use. The extension's old approximation (a parse of
  `{}`, and no screens at all) is gone. Tests: group "R2 MVP: resources".
- **The panels R2 left: done (3 December).** What the desktop's Resources
  and Run panels show that VS Code did not:
  - **Thumbnails.** The host renders the desktop's `thumbnailOf` to PNG
    (`core/png.ts`, nearest-neighbour, no dependency) in the workspace
    storage, remade when the file, or a map's tileset, changes on disk
    (`host/thumbnails.ts`). Each file's icon is its 32 × 32 thumbnail, its
    hover a 192 × 192 one. A tree, not a card grid (the owner's choice):
    native keyboard and theme behaviour.
  - **Import image / Import sheet.** The desktop dialogs, unchanged, each in a
    panel (`webview-vue/import-image.ts`, `import-sheet.ts`). A panel runs on
    the editors' bridge with the project file as its document, which it only
    reads (`VueEditorHost.openPanel`); closing the dialog closes the panel.
    The tracker called this "the imgRules panel", but the desktop's Import
    image is the pure-JS converter, not MSXimg; `imgRules` stay a project
    setting, and MSXimg still does not run on macOS.
    Two bridge fixes came with it, each tested: a write of a file the webview
    never read (an import over an earlier one, once the dialog asked) is now
    the desktop's unconditional write unless the file has unsaved edits; and
    a refused or unsaved *write* is reported to the person, since the dialog
    that made it has already said "saved". A refused stroke stays silent
    (D10). The case where VS Code declines a save (the file changed on disk
    first) is reported too, but only reachable by a race, so it has no test.
  - **MSX Build view.** The desktop's Run panel: machine and target, the
    build as it runs and how it went, openMSX running, and the built files
    with size and Reveal; Build, Run, Cancel and Stop in its title bar
    (`host/build-view.ts`). openMSX only, no WebMSX (the owner's choice: the
    agent's tools drive openMSX). The built files are read from disk, so the
    list is there before this session's first build. `EmulatorController`
    now notices openMSX quitting on its own (a closed window), which the
    status bar also missed.
- **Owner's check of the Resources view (3 December).** In a fresh profile
  with the installed VSIX, the owner found four problems, all fixed the same
  day with a test each that fails without the fix:
  - **New Resource and New Tiled Screen failed from the view's title bar**
    ("Cannot read properties of undefined (reading 'replace')"). VS Code
    passes its own argument to a title-bar command, and the commands took it
    for a test preset. The presets are now validated (`core/validate.ts`
    `resourcePreset`, `presetName`), and anything else means "ask". The
    earlier tests always passed a preset, so they never ran the questions.
  - **An editor's own Export exported the file as it was before the save**,
    and said nothing. The desktop's `exportNow` saves and then exports. The
    host handled the export while the save was still landing, so it read the
    old disk (see D10 for the ordering fix). The desktop reports the result
    in its Output panel, which the webview does not have, so the host now
    reports it: in the status bar, as an error message if the export failed,
    and in the MSXDEVStudio output channel (`BuildController.reportExport`).
  - **Export in the view exported the last saved text.** It now saves unsaved
    files first, as Export Resources and Build do. A map's export reads the
    tileset it mirrors, so it saves every unsaved file, not just this one.
  - **Export Resources showed as a text button** beside +: it had no icon.

  Deleting a file updated the view at once, as it should.
- **Running the suite** still needs the display awake and the test window
  focused (`caffeinate -d -i`), because VS Code routes its undo command by
  focus.
