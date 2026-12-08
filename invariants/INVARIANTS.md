# Glyphfield implicit invariants

Lane D of the 2026-12-03 overhaul: find the rules the code relies on but never
states or checks, then prove them or find counterexamples.

Base: `origin/main` at `cd353b7`. Phase 1 (this file) is read-only apart from
scratch probes, which were never committed. The phase 1 probe scripts are
kept outside the repository; the suite's tests supersede them.

## What "proved" means here

Glyphfield is about 118,000 lines of TypeScript, React and WebGL. It can't be
formally proved correct as a whole, and this file doesn't claim to. Each
invariant gets one of three checks:

- **Proved, finite domain**: the input domain is small enough to try every
  value (all 2^24 hex colors, the 181 allowed capture widths, every material
  id). The test is the proof.
- **Proved, by argument**: a short algebraic or IEEE-754 argument, written next
  to the invariant, plus a property search that guards the implementation
  against drifting from the argument.
- **Property search**: fast-check with shrinking over generated inputs. A pass
  is evidence, not proof.

An SMT solver (z3) adds nothing here: every arithmetic invariant small enough
to encode is either finite (so exhaustion is simpler and covers the real code)
or depends on IEEE-754 `%` (fmod), which z3's floating-point theory does not
model directly. z3 is not installed, and nothing below needs it.

File and line references are as of `cd353b7`, the commit phase 1 read; later
commits (lane A's deletions especially) have moved some lines.

Status values: **holds** (no counterexample found; checked as stated),
**COUNTEREXAMPLE** (confirmed by running the code; input and output given),
**precondition** (the function is wrong outside a precondition that every
current caller meets), **stated, not enforced** (a comment claims a rule that
the code does not keep).

"Reachable from" names the paths that can deliver the failing input:
**UI**, **Browser API** (`window.glyphfield.studio`, `applySource`), **import**
(project file import, `src/lib/studioProjectCreation.ts:52`), **HTTP**
(`src/app/api/**`), or **none known**.

## Summary

174 invariants in sixteen areas: 170 active and 4 dropped with deleted code.
Phase 1 found and confirmed 172; phase 2 (2026-12-03) fixed the small ones and
turned the rest into tests. Lane A reported two more (DOC-01, UI-01).

| Result | Count |
|---|---|
| Counterexamples confirmed by running the code | 59 |
| · fixed, each with a test that fails on the old code | 17 |
| · open, tracked by an `it.fails` test | 39 |
| · open, needs a browser to test (XP-01, XP-02, XP-05) | 3 |
| Counterexamples suspected from reading only (XP-10, HI-07, HI-12, HI-14, HI-23) | 5 |
| Proved by exhausting a finite domain (CO-02, CO-03, CO-06, CO-08, SL-01, SL-02, SL-04, SL-05, EX-18, EX-21, XP-11, SZ-10, SZ-25) | 13 |
| Proved by argument or by the type system (CD-09, DL-10, WS-01, WS-02, GI-01, GI-04, CO-05, SL-07, EX-24, XP-15) | 10 |
| Holds under a property search in the suite | 34 |
| Holds by the phase 1 probes or by reading, not in the suite; or a documented precondition | 47 |
| Counterexample reported by another lane (DOC-01 partly reproduced from saved pages, UI-01 not reproduced) | 2 |
| Dropped because lane A deleted the code (CD-10, CD-11, CD-12, CD-13) | 4 |

WS-01, WS-02 and GI-04 are proved over the real numbers; their phase 2
property searches check the floating-point code within a tolerance. A few
counterexamples' effects further down a call chain were traced by reading,
and say so.

Four bug classes recur, and each is better fixed once than per site:

1. **Lookups on plain objects accept `Object.prototype` names.** `x[id]`
   or `!x[id]` on an object literal treats `constructor`, `toString` and
   `__proto__` as present. It shows up in six modules: CD-02
   (`canvasDocument`), SZ-01 (`brandSource`), SZ-09 (`agentGeneration`),
   SZ-15 (`animationDocument`), SZ-16 (`studioCanvasDocument`) and EX-06
   (four expression tables). At least one is reachable with an ordinary
   input: a custom brand named "Constructor" makes every expression template
   on `/api/generate` return 500. Fix: one `ownEntry(record, key)` helper (or
   `Object.hasOwn`) and a lint rule against bracket lookups on records built
   from input.
2. **A validator accepts what a later step can't handle.** CD-02, DL-07,
   SZ-02, SZ-03, SZ-04, SZ-05, SZ-06, EX-07, EX-09, XP-01. The fix in each
   case is to have the validator call the same check the later step needs.
3. **No-op operations still change the document.** CD-11, EX-12, EX-13 and
   HI-07: each adds an undo step or an autosave write that changes nothing.
4. **A 32-bit hash used as equality.** HI-05 and HI-06: a collision makes an
   edit look saved, or freezes the Design Lab document. The odds are 1 in 2^32
   per comparison. Fix: compare the canonical strings that already exist.

## Counterexamples, most severe first

| ID | Violated statement | Shrunk input | Observed | User-visible effect | Reachable from |
|---|---|---|---|---|---|
| EX-01 | Every value written into expression SVG markup is escaped | page `background: '#fff"/><image href="x" onerror="alert(4)"/><rect fill="#fff'`; likewise a text layer's `textStyle.color` or a logo's `data.appearance.shadowOffsetX` | `<image onerror>` in the markup that `ExpressionCanvas.tsx:159` and `ExpressionLayersPanel.tsx:74` insert with `dangerouslySetInnerHTML` | **Stored XSS** on the Studio origin: a crafted design file or pasted source runs script that can read every project in local storage. A code-language label of `<b>` makes the SVG malformed, so export fails. **Fixed**, on main as `002b761` | Browser API, import, source panel, autosave restore |
| SZ-02 | An identity the brand validator accepts can be loaded | brand source without `shortName`, applied in replace mode | apply succeeds; `hydrateBrandIdentities` then throws `…reading 'replace'` | On reload the launch catch (`StudioApp.tsx:1481`) shows only the built-in identities, and the next `commitIdentities` writes that list over `glyphfield-projects-v1`: **every custom project is lost** (traced by reading). Unmerged `advisor/007` ("an unreadable list is kept") likely blocks the overwrite; the validator gap remains. **Fixed in phase 2** | UI (brand source drawer), Browser API, HTTP 500 on `/api/generate` |
| HI-02 | A draft that fails to apply does not stop autosave | stored draft whose `applySource` throws | 11 apply attempts in 10 s, 0 saves, 0 recovery writes | Every edit in that session is lost | any draft the current parser rejects, in every canvas editor |
| HI-01 | When autosave reports "saved", storage holds the current state | save S0; edit to S1; undo to S0 while the S1 write is in flight | storage holds S1, status `saved` | A crash, or the project open in another tab, shows the undone edit | UI, every canvas editor |
| EX-02 | Re-flowing a page keeps layers no layout owns | Blog or Slides: upload a background image, then pick any Surface option | image layer and asset removed (`expressionTemplates.ts:1806`) | Background images and textures vanish on a surface, format or color change; HTTP drops `backgroundImageDataUrl` when `background` is also sent | UI, HTTP |
| EX-04 | Different uploads get different asset ids | two 40 KB PNG data URLs that differ at one character `hashString` skips | both `upload:90duep`; `withAssets` overwrites the first | The first layer silently shows the second image (two color variants of a 34 KB+ SVG logo is enough) | UI, HTTP |
| HI-04 | An expression checkpoint is "saved" only when its content matches | edit (rev 3, checkpoint), undo (rev 2), different edit (rev 3) | `dirty` false | "Checkpoint Saved" with Save disabled, and "New Blank Design" skips saving: the edit is never checkpointed | UI, every expression tool |
| EX-05 | Applying a source keeps the edited layer content | edit the headline layer's `content` in source and apply | reverted to the old `state.title` | Source edits, the workflow AGENTS.md prescribes for agents, are silently undone | source panel, Browser API |
| EX-03 | Element ids are unique within a page | add a Texture layer, then pick Grid or Noise | `page-1:texture` twice in `elementIds`; the free layer is overwritten | A layer disappears; the duplicate survives save and load | UI, Browser API |
| XP-02 | An MP4 export is H.264 or fails with a reason | Animation custom size 1001×1001 | mediabunny refuses avc for odd sizes, so `encodeCanvasMp4` picks VP9 | A `.mp4` with a VP9 track that QuickTime and many editors won't play, with no warning | UI, Browser API |
| XP-03 | A GIF lasts as long as its settings say | Design Lab or Lottie GIF, 1600 ms at 30 fps | 48 frames × 30 ms = 1440 ms (60 fps: 1920 ms) | GIFs play 10 to 20% fast or slow, and differ in length from the MP4 of the same design | UI |
| SZ-08 | HTTP generation rejects remote asset URLs (AGENTS.md) | full identity in `/api/generate` with a logo at `https://remote.invalid/logo.svg` | 200; the SVG embeds the remote URL. A data-URL logo gets 400; a `//host` path gets 500 | The stated HTTP contract does not hold for full identities | HTTP |
| SZ-01 | Unknown brand fields get a warning, not a crash | `{"constructor":{"a":1}}` | `TypeError: Cannot read properties of undefined (reading 'a')` | `POST /api/brand/validate` returns 500; `identity.apply` and the source drawer throw. **Fixed in phase 2** | HTTP, Browser API, UI |
| EX-06 | Expression lookups only find real entries | custom identity named "Constructor" | `RECIPES['constructor']` is `Object`; all five templates throw | `/api/generate` returns 500 for that brand name; `data.fill: 'toString'` renders `fill="function toString()…"`. **Fixed in phase 2** | HTTP, Browser API |
| SZ-03 | The color tokens source and the brand validator accept the same identities | color name `''`, 61-character name, 33 colors, or a ref with a leading space | accepted by the color source, rejected by the brand validator | Every later `identity.apply`, even `{tagline}`, fails and names a field the caller never sent | UI (color source drawer), Browser API |
| SZ-05 | A board source accepts its own default copy | identity whose `strategy.challenge` is 700 characters (valid) | moodboard source rejects its own default tile copy (> 600) | Board edits fail, and saved board overrides are silently dropped on every render | UI |
| SZ-06 | The Lottie normalizer accepts every edit the Lottie UI makes, and is idempotent | rename a marker to three spaces; or an authored marker at frame −5 | later `lottie.edit` and source re-apply throw; `'x'×63+' y'` normalizes twice to different values | Lottie edits fail until the marker is renamed | UI |
| SZ-04 | `identity.font.add` keeps weight inside its range | `{file:'Acme[wght].ttf', weightMin:500}` | weight 400 stored with range 500–900 | Every later `identity.apply` fails | Browser API |
| XP-01 | Export aspect follows the artboard's dimensions | Design Lab source with page 1080×1080 and `metadata.ratio: 'wide'` | every export is 960×540 | A square design exports squashed | Browser API |
| SZ-07 | The effect frame key is the same in every browser | same snapshot under `en-US` and `et-EE` | different keys (`localeCompare` sorts `rotationZ` first in Estonian) | A design opened in such a browser shows its converter as "unavailable" | UI |
| EX-07 | Removing a page leaves no dangling ids | source where two pages share an element, then delete slide 1 | serialize throws "Slide 2 references a missing element" | Autosave and `readSource` stop working | Browser API, import |
| EX-10 | Switching layout A → B → A keeps content | OpenGraph `split` → `statement` → `split` with an upload | upload replaced by the brand device; asset pruned | Uploaded media lost on a layout round trip | UI |
| SZ-09 | `shader.settings` rejects unknown keys (`additionalProperties: false`) | `{"toString":"#112233"}` | copied into the 200 response | Schema contract broken. **Fixed in phase 2** | HTTP |
| DL-07 | A Design Lab document's elements carry a known `data.layerType` | Design Lab document with an element whose `data` has no `layerType` | `Cannot read properties of undefined (reading 'push')` | `applySource` or import fails with a message that names nothing. **Fixed in phase 2** | Browser API, import |
| CD-02 | A valid document's ids name own records | `pageIds: ["constructor"]`, or a page's `elementIds: ["toString"]` | parser accepts; serialize throws `page.elementIds is not iterable` | A bad source passes validation and fails later with a TypeError that names nothing. **Fixed in phase 2** | Browser API, import |
| SL-03 | An unknown material id falls back to the default material | `normalizeLiveMaterialId('unknown')` | `holo-cloth-silk`, not `shadergradient-prismatic-sphere` | A one-word unknown id in a Lottie background loads as Holo Cloth. **Fixed in phase 2** | Browser API, import |
| CO-04 | The OKLCH text the editor shows maps back to the same hex | `#0000E0` | `oklch(41% 0.284 264.1)` → `#0100E0`; 22.1% of all colors | CSS from the color tool (`colorToolSource.ts:206` writes the OKLCH value, the hex only in a comment) is one code off for a fifth of colors | UI |
| HI-05, HI-06 | Content equality is decided by content | two documents titled `Poster toqqquxg` / `Poster sazwujlp` | same 32-bit `canvasSourceContentRevision` | A false "Saved" in version controls; a typography-only change that freezes the Design Lab document | chance (1 in 2^32) |
| UC-01 | A UI capture's height is a whole, even number (comment at `uiCapture.ts:177`) | `width: 976` | height 549 (90 of the 181 allowed widths are odd) | Export rounds to 976×550 and stretches the capture by one pixel. **Fixed in phase 2** | Browser API (`design.capture` with `width`) |
| DL-05 | Design Lab source round trips | asset layer `imageCrop.zoom: 1.41794` | restored as `1.4179400000000002` | Source text and revision change on every load/save cycle | UI |
| GI-05 | A zero-delta resize changes nothing | transform `{ scale: 0.01 }`, `resize-right`, delta `{0,0}` | `widthScale 0.02` | The first pointer move on a resize handle doubles a layer narrower than 0.02 | Browser API, then UI |
| IP-03 | Floating-point noise is not crop overflow | image 3.3×11 in a 3×10 box, crop on, zoom 1, drag 1 px | `focalPointX` 0.5 → 0 | The next zoom-in pins the image to its left edge | UI |
| CD-07 | Reading a data URL's size never throws | asset `source: 'data:image/svg+xml,<svg width="100%"/>'` | `URIError: URI malformed` | Saves and exports fail. **Fixed in phase 2** with `advisor/009`'s exact hunk | Browser API, import |

The remaining counterexamples (EX-08, EX-09, EX-11 to EX-17, XP-04 to
XP-09, HI-03, SZ-12 to SZ-17, SZ-23, SZ-24) are in their sections below.

## Phase 2 results (2026-12-03)

Branch `claude/adoring-jones-691a55`, rebased on `origin/main` at `e7c5f85`.
That commit already carries the EX-01 fix (`002b761`) and fast-check
(`30469ba`, `e7c5f85`). Nothing else from this lane is on main. Lane A's
deletions were not on main when this ran, so no invariant has been dropped;
the candidates are under "Overlap with other work in flight".

Every property test imports `fc` from `src/lib/__tests__/property.ts`: a
fixed seed (20261203, `FC_SEED` overrides it), 100 runs unless a test lowers
it (`FC_NUM_RUNS` overrides it), and shrinking, so a failure prints a small
counterexample with its seed and path.

### Fixed

Each fix comes with a test that fails on the old code. That was checked by
reverting the fix and rerunning the test.

| ID | Fix | Test |
|---|---|---|
| EX-01 | Escape the text fill, page background and badge label; read logo appearance through one typed reader | `expressionSvgEscaping.test.ts` (on main as `002b761`) |
| CD-02, SZ-01, SZ-09, EX-06, SZ-15, SZ-16 | `ownEntry(record, key)` (`src/lib/ownEntry.ts`) at every lookup site in twelve modules whose key comes from input | `ownEntry.property.test.ts` |
| DL-07 | The adapter names the element whose `data.layerType` is missing or unknown | `designLabDocument.property.test.ts` |
| SL-03 | An empty legacy suffix maps to the default material | `liveMaterials.property.test.ts` |
| UC-01 | Capture widths round to a multiple of 32; the docs, the capability text and the export skill say so | `uiCapture.property.test.ts` (every integer width) |
| SZ-02 | `cloneBrandIdentity` derives a missing `shortName` from the name | `brandSource.property.test.ts` |
| SZ-06 | Marker names are trimmed after truncation, in the normalizer and in the Lottie rename; authored markers at negative frames are dropped | `lottieEditing.property.test.ts` |
| EX-03 | The texture surface gets a unique layer id | `expressionToolOperations.property.test.ts` |
| EX-11 | A partner logo aspect must be finite and positive | `expressionGeneration.property.test.ts` |
| XP-06 | The seamless-loop overlap uses `max(1, …)` | `canvasExport.property.test.ts` |
| CD-07 | `advisor/009`'s exact hunk, so a later cherry-pick of 009 applies cleanly | `canvasDocument.property.test.ts` |
| RT-03 | **Found in phase 2** by the property search: a selection that reaches past the old text gave runs past the new one (shrunk: previous `"Y"` styled 0–1, next `" Y"`, selection `{start: 0, end: 2}`). `editTextRuns` now clamps the selection to the text it came from | `richText.property.test.ts` |
| DL-03 | The stale "shaders always stay behind" comment is corrected | none |

### Holds under a property search

CD-01, CD-04, CD-05, CD-06, CD-08, CD-09; DL-02, DL-03, DL-04, DL-05
(apart from the crop zoom), DL-06; WS-01, WS-02, WS-03; GI-01, GI-02, GI-03,
GI-04, GI-08, GI-09, AR-01; IP-01, IP-02, IP-04, IP-05; UC-02, UC-03, UC-04;
RT-01, RT-02, RT-04, RT-05; CO-01, CO-05, CO-07; SL-07; HI-08 (model-based,
300 command sequences), HI-09; XP-11, XP-12, XP-18; SZ-11; EX-19 (random
editor operation sequences, 60 runs).

WS-01, WS-02 and GI-04 are also proved over the reals (see their entries); the
searches check the floating-point code to a relative 1e-9.

### Proved in the suite by exhaustion

UC-01 after the fix (every integer width from 960 to 3840), SL-01 (the 334
material ids loadable today are pinned in
`src/lib/__tests__/fixtures/loadableMaterialIds.json`), SL-02, SL-03's
identity on all 342 ids, SL-04, SL-05 (every category × source × kind),
CO-08 (all 65,536 channel pairs), SZ-10 (every built-in identity) and SZ-25
(2 to 14 cuts at both paces). CO-02 and CO-03 check every 257th color in the
suite and CO-06 every 1,028th; `INVARIANT_EXHAUSTIVE=1` checks all 2^24,
which is the phase 1 run recorded under each.

### Open, tracked by `it.fails`

An `it.fails` test asserts the correct behavior on the shrunk input, so it
passes while the bug exists and fails the day it is fixed, prompting
whoever fixes it to turn it into a plain test. In the module files: GI-05,
IP-03, DL-05 (crop zoom), CO-04, CD-14.
In `src/lib/__tests__/invariantCounterexamples.test.ts`: EX-02, EX-04, EX-05,
EX-07, EX-08, EX-09, EX-10, EX-12, EX-13, EX-14, EX-15, EX-16, EX-17,
XP-03, XP-04, XP-07, XP-09, HI-05, HI-06, SZ-03, SZ-04, SZ-05, SZ-07, SZ-08,
SZ-12, SZ-13, SZ-14, SZ-17, SZ-23, SZ-24. In
`src/hooks/__tests__/invariantCounterexamples.test.tsx`: HI-01, HI-02, HI-03,
HI-04. Each body was checked to fail on an assertion that names the wrong
value, not on setup.

Caveats, so a fix flips the right test:
- XP-07 has no single right answer; the test asks for an export aspect within
  1% of the artboard's (today it is 9.1% off).
- XP-09 tests `validateAnimationProjectDocument`; a fix made only in
  AnimationStudio's state handling won't flip it.
- HI-06 calls the same helpers ShaderLabStudio composes; a fix made only
  inside ShaderLabStudio won't flip it.
- SZ-23 may be resolved by rewording the comment instead; then delete the test.
- Where rejecting the bad input is a reasonable fix, the test accepts a throw.
- EX-19's random operation mix rarely builds the EX-03 sequence (it passed
  with EX-03 reverted at 60 runs); the dedicated EX-03 test covers that bug.

### Not made into tests

- Read, not run: XP-10, HI-07, HI-12, HI-14, HI-23. Each needs a browser or
  the whole editor component.
- XP-01 and XP-02 live in the Design Lab and Animation export paths and need
  WebCodecs, so they need a browser.
- SL-06 concerns the ordering inside a private helper.
- Preconditions every current caller meets, documented here only: CD-03,
  CD-15, DL-01, DL-08, DL-09, GI-06, GI-07.
- The remaining holding invariants (EX-18 to EX-28, XP-13 to XP-24, HI-10 to
  HI-23, SZ-18 to SZ-30) were checked by the phase 1 probe scripts, kept
  outside the repository, and are not in the suite yet.

### Gates

Run on the final branch: nine commits on `e7c5f85`, plus this document.

| Gate | Result |
|---|---|
| `pnpm typecheck` | exit 0 |
| `pnpm lint` | exit 0 (one oxlint warning in `domRaster.ts`, already on main) |
| Unit suite | 2,716 of 2,718 tests in 292 files pass. The two failures, in `brandTokens.test.ts` and `moodboardBoard.test.ts`, fail on main too, including with main's `brandIdentity.ts` |
| `pnpm build` | exit 0, 225 pages |

The new tests add about 5 seconds to the suite. The slowest are the color
proofs (CO-06 about 0.4 s, CO-02 and CO-03 about 0.3 s) and the Design Lab
round trip (about 0.4 s).

## Canvas document (`src/lib/canvasDocument.ts`)

**CD-01 Record keys equal record ids.** `elements[k].id === k`, and the same
for `pages` and `assets`. Relied on by every lookup (`document.elements[id]`).
The parser enforces it (`canvasDocument.ts:563`, `588`, `603`); mutations can
break it (CD-10). Check: property, a sequence of mutations keeps the parser
happy. Status: holds for parsed documents.

**CD-02 Ids name own records.** Every id in `pageIds` is an own key of
`pages`; every id in a page's `elementIds` is an own key of `elements`. The
parser checks `!pages[pageId]` and `!elements[elementId]`
(`canvasDocument.ts:644`, `646`) on objects built by `Object.fromEntries`, so
inherited names (`constructor`, `toString`, `hasOwnProperty`, …) pass. Breaks:
preflight and serialize then read `.elementIds` / `.bounds` of a function.
Check: property, ids drawn from a list that includes `Object.prototype` names.
Status: **COUNTEREXAMPLE** (table). Fix: `Object.hasOwn`. Small and clearly
right.

**CD-03 Unchecked references and uniqueness.** Not checked anywhere:
`element.children ⊆ keys(elements)`; `element.assetId ∈ keys(assets)` (only
preflight, only for visible elements of listed pages); `textStyle.fontId ∈
keys(assets)`; no duplicates in `pageIds`, in a page's `elementIds`, or among
guide ids; an element on at most one page. Breaks: the Design Lab adapter
restores a duplicated element id as two layers; a dangling child is ignored.
Check: property, generate duplicates and dangling ids and record what each
adapter does. Status: not enforced; consequences mapped in phase 2.

**CD-04 Serialization is canonical.** For every valid document `d`,
`serialize(parse(serialize(d))) === serialize(d)`, and `serialize(d)` does not
depend on key insertion order (`stableJson` sorts keys,
`canvasDocument.ts:697`). Check: property with key-order shuffles. Status:
holds by construction.

**CD-05 Parse after serialize is the identity on known fields.**
`parse(serialize(d))` deep-equals `d` for documents whose numbers are finite.
Unknown fields on elements, pages, assets and the envelope are dropped; only
`data` and `metadata` keep unknown keys. AGENTS.md's "preserve unknown fields"
therefore holds only inside `data` and `metadata`. Check: property. Status:
holds as stated.

**CD-06 Non-finite numbers.** A non-finite number in a typed field makes
serialize throw (JSON writes `null`, the parser wants a finite number). Inside
`data` or `metadata` it silently becomes `null`, and the Design Lab adapter
then reads its fallback (`numberValue`). Check: property. Status: holds.

**CD-07 Data URL size reading is total.** `dataUrlDetails` must not throw for
any string; it calls `decodeURIComponent` on non-base64 payloads
(`canvasDocument.ts:422`). Status: **COUNTEREXAMPLE** (table). Fix: catch the
`URIError` and count the raw payload's UTF-8 bytes. Small and clearly right:
`byteLength` is informational. The unmerged branch
`advisor/009-contain-editor-errors` already makes exactly this change.

**CD-08 Embedded asset metadata matches its source.** For data-URL assets,
`byteLength` and `mimeType` equal what `dataUrlDetails(source)` computes. The
parser never checks this. The base64 length formula
`floor(len·3/4) − padding` is exact for well-formed base64. Check: property
against `Buffer.from(payload, 'base64').length`. Status: holds for
well-formed base64; stale metadata in a source is accepted.

**CD-09 Revision numbers are in [1, 2^32−1].** `canvasRevisionFromSignature`
returns `(hash >>> 0) || 1`. Proved by argument: `>>> 0` yields
[0, 2^32−1] and `|| 1` maps 0 to 1. It is a 32-bit hash, so different content
can share a revision; where that matters is a history/autosave question.

**CD-10 Mutations keep a document valid.** For a valid `d` and a mutation
whose ids exist, `parse(JSON.stringify(applyCanvasMutation(d, m)))` succeeds.
Breaks three ways: an `update-element` patch may carry `id` (the type allows
it); `resize-element` with `lockAspectRatio` divides by the old width
(`canvasDocument.ts:996`), so width 0 gives `Infinity`; `delete-elements`
leaves deleted ids in other elements' `children`. Check: property, random
mutation sequences. Status: **COUNTEREXAMPLE**, unreachable today:
`applyCanvasMutation`, the history helpers and `saveCanvasVersion` are called
only from tests, and `content/docs/studio/editor-systems.mdx:109` says no tool
uses them yet. They are candidates for lane A; if they stay, the property
test guards them.
**Dropped** when lane A deleted the canvas mutation and history helpers, which had no product caller (`71f3e9b` and the commits before it). The entry is kept for the record.

**CD-11 No-op mutations return the same object.** `commitCanvasChange` adds a
history entry unless the result `=== history.present`
(`canvasDocument.ts:1053`). `delete-elements` always calls `updateDocument`;
`resize-element`, `set-lock` and `replace-asset` on an unchanged or locked
element do too, through `mutateElement`. Status: **COUNTEREXAMPLE**,
unreachable today (see CD-10).
**Dropped** when lane A deleted the canvas mutation and history helpers, which had no product caller (`71f3e9b` and the commits before it). The entry is kept for the record.

**CD-12 History algebra.** For a history `h` and a mutation `m` that changes
`h.present`: `undo(commit(h, m)).present` equals `h.present`;
`redo(undo(h)).present` equals `h.present` when `h.past` is not empty;
`commit` empties `future`; undo and redo each move exactly one entry; no two
entries share an object. Check: model-based property over command sequences.
Status: holds by construction (every entry is a `structuredClone`).
**Dropped** when lane A deleted the canvas mutation and history helpers, which had no product caller (`71f3e9b` and the commits before it). The entry is kept for the record.

**CD-13 `move-elements` moves each element once.** Duplicate ids in
`elementIds` move an element twice. Status: precondition (callers pass
unique ids); checked in phase 2 if the function has a production caller.
**Dropped** when lane A deleted the canvas mutation and history helpers, which had no product caller (`71f3e9b` and the commits before it). The entry is kept for the record.

**CD-14 A portable source embeds every referenced asset.**
`serializeCanvasDocument(d, { portable: true })` should refuse any document
whose elements reference a missing or remote asset. Preflight skips hidden
elements and elements not listed on a page, so a hidden image with a remote
asset passes. `preparePortableCanvasSource` embeds every asset first, so only
direct callers are exposed. Check: property. Status: holds for the prepare
path; gap at the function level.

**CD-15 Preflight assumes bounds in page pixels.** The `clipped` warning
compares `x + width` with `page.width`. Design Lab elements store a centered
offset and scale factors in `bounds` (`designLabDocument.ts:132`), so the
warning is meaningless for them. Status: holds for non-Design Lab documents;
harmless unless Design Lab shows preflight warnings.

## Design Lab adapter (`src/lib/designLabDocument.ts`)

**DL-01 Layer ids are unique across the five layer lists.**
`createDesignLabCanvasDocument` indexes layers by id in one map
(`designLabDocument.ts:269`); a later list (assets) silently replaces an
earlier one (text) with the same id, and that layer vanishes from the source.
The `shader-`, `text-`, `logo-` and `asset-` prefixes make collisions unlikely
but nothing checks them. Check: property. Status: precondition.

**DL-02 `layerOrder` lists every layer exactly once.** Layers missing from
`layerOrder` are dropped from the source; duplicates are restored twice.
Both production callers pass `reconcileDesignLabLayerOrder` output
(`ShaderLabStudio.tsx:3247`, `3376`) or an empty project
(`studioProjectCreation.ts:32`). Status: holds at every caller.

**DL-03 Layer order reconciliation.** The output is the deduplicated stored
order restricted to live ids, with missing shader ids inserted before the
first content layer and other missing ids appended (text, logos, assets,
effects). It is idempotent, and it lists each live id exactly once when every
input list is itself duplicate-free (`shaders: ['s','s']` yields
`['s','s']`). The docstring's "shader layers always remain behind content" is
true only for newly added shaders. Check: property. Status: holds under the
duplicate-free precondition; comment **stated, not enforced** (fix the
comment).

**DL-04 Group reconciliation.** `reconcileDesignLabLayerGroups` returns groups
that are disjoint, contain only live ids, have at least two members, keep
member order, and are idempotent. Group ids are not deduplicated. Check:
property. Status: holds.

**DL-05 Source round trip.** For a Design Lab input `x`,
`designLabSourceFromCanvasDocument(createDesignLabCanvasDocument(x))` restores
every layer equal to its input up to the documented canonical form: rotation
in (−180, 180] and omitted at 0, `locked` omitted when false, `visible` and
`opacity` explicit, transform scale keys canonical (DL-06). Check: property
over generated layers. Status: **COUNTEREXAMPLE** for crop zoom: the adapter
stores crop size `1/zoom` and restores `1/(1/zoom)`, which differs in the last
bit for 51,371 of 300,001 sampled zooms in [1, 4]. Fix: keep `data.imageCrop`
when it maps to the same treatment, the way `restoredTransform` keeps the
previous transform. Small; listed for review.

**DL-06 `bounds` owns the geometry.** `bounds.x`, `y`, `width`, `height` and
`rotation` hold the transform's x, y, width scale, height scale and rotation;
`data.transform` holds only the rest. `restoredTransform` rebuilds the layer
transform from `bounds` (`designLabDocument.ts:318`). For every finite
transform with positive scales, the restored transform equals the canonical
form of the input. Check: property, exact equality. Status: holds as far as
read.

**DL-07 Every element has a known layer type.** `restoreLayer` indexes
`sourcesByType` with `data.layerType`; the canvas parser never checks it
(`designLabDocument.ts:354`, `402`). Status: **COUNTEREXAMPLE** (table). Fix:
throw a TypeError that names the element. Small and clearly right.

**DL-08 A library asset id names one image.** Layers that share a
`libraryAssetId` share the asset `brand-asset:<id>`, and `registerCanvasAsset`
keeps the last layer's url. Status: precondition (the library maps an id to
one url).

**DL-09 Asset and logo layers have a url.** A layer with an empty url still
gets `assetId: resource:<id>` but no asset record, so a portable serialize
fails with "not portable". Status: precondition; phase 2 checks whether a
placeholder layer without a url can exist.

**DL-10 Shader blend modes match.** The `ShaderBlendMode` union
(`designLabModel.ts:24`) equals the adapter's accepted list
(`designLabDocument.ts:237`), so shader blend modes round trip. Check: proved
by the type system once the list is typed `satisfies readonly
ShaderBlendMode[]`.

## Workspace geometry (`src/lib/designWorkspace.ts`)

**WS-01 Reparenting keeps the world-space box.** For surfaces with positive
dimensions and a layer with positive scales,
`designLayerWorldBounds(to, reparentDesignLayer(L, from, to, o))` equals
`designLayerWorldBounds(from, L)` shifted by `o`. Proved by argument: a
layer's local center is `dimensions/2 + transform.{x,y}` because
`baseX + baseWidth/2 = width/2`; the new transform's center maps to the same
world point, and the new width scale times the target base width times the
target display scale equals the old size times the old display scale; rotation
is copied. Property search checks the floating-point implementation within a
relative tolerance.

**WS-02 Reparenting keeps world-space type size.** The resolved font size,
every run's `fontSize`, and outline and shadow sizes all scale by
`scaleA / scaleB`. Proved by argument: `resolveDesignLabFontSize` multiplies
by `transform.scale`, and the reparented `fontSize` divides by it, so the
scale cancels. Precondition: `transform.scale > 0`, which
`normalizeCanvasLayerTransform` keeps (minimum 0.01). Property search checks
the code.

**WS-03 Workspace packing round trips.** `unpackDesignWorkspace(
packDesignWorkspace(A, id))` lists the same artboards, the canvas last, with
`activeArtboardId === id`; the JSON pair does the same. Two artboards that
both carry `artboard-canvas` keep only the first. Check: property. Status:
holds when at most one artboard has the canvas id.

## Canvas interaction (`src/lib/canvasInteraction.ts`)

**GI-01 Rotation normal form.** `normalizeCanvasRotation` returns a finite
value in (−180, 180], never −0, and is idempotent. Proved by argument:
`turned = ((d % 360) + 360) % 360` is in [0, 360); when `turned > 180`,
`turned − 360` is exact (Sterbenz: 180 ≤ 360 ≤ 2·turned), so a second call
adds 360 back exactly and returns the same value. It is not the identity on
inputs already in range (−0.1 → −0.10000000000002274), so a saved negative
rotation changes once, by about 1e-14 degrees, on its first load. Property
search checks range, sign of zero and idempotence.

**GI-02 Rotated hull.** `rotatedCanvasExtent` contains the four rotated
corners, touches at least one on each side, and is symmetric under θ → −θ and
θ → θ + 180. Check: property. Status: holds.

**GI-03 Selection bounds and alignment.** `canvasSelectionBounds` contains
every item's hull; `alignCanvasSelection` moves every item by one shared delta
and puts the chosen selection edge on the canvas edge. Check: property.
Status: holds.

**GI-04 Box resize keeps the opposite side fixed.** For every rotation and
mode, the edge or corner opposite the dragged one keeps its world position
under `resizeCanvasLayerBox`. Proved by argument: the center moves by
`rotate(shift, θ)` with `shift = Δsize/2` along the layer's axes. Property
search checks the code.

**GI-05 One minimum scale.** `normalizeCanvasLayerTransform` clamps scales to
0.01; `resizeCanvasLayerBox` and `resizeCanvasLayerScale` clamp to
`MIN_CANVAS_LAYER_SCALE` (0.02). Status: **COUNTEREXAMPLE** (table). Fix:
clamp a resize to `min(MIN_CANVAS_LAYER_SCALE, start)`, or raise the load
clamp; that is a product choice, so it is listed for Kevin.

**GI-06 `sameCanvasLayerBox` ignores rotation.** Precondition: both transforms
have the same rotation. The only caller (`EditableCanvasLayer.tsx:753`)
compares a move or resize preview with its commit, which never changes
rotation. Status: holds at the caller.

**GI-07 Snapping measures the unrotated box.** `snapCanvasLayer` gets the
rotated hull as its frame from `movementSnapFrame`
(`EditableCanvasLayer.tsx:918`). Status: holds at the caller.
`alignCanvasLayer`, which also ignored rotation, had no production caller
and was deleted by lane A (`2a06a4c`).

**GI-08 Selection toggling.** `nextCanvasLayerSelection` never returns
duplicates when its inputs have none, and an additive click on the same
targets twice returns the original selection. Check: property.

**GI-09 Uniform resize keeps the aspect ratio.** `resizeCanvasLayerScale`
multiplies both box scales by the same factor. Check: property.

**AR-01 Distribution** (`src/lib/designLabArrange.ts`). After a distribute,
neighbouring gaps are equal and the first and last units (by start edge) stay
put. Check: property.

## Image placement (`src/lib/imagePlacement.ts`)

**IP-01 The crop rectangle lies inside the image and has the box's aspect
ratio.** Check: property.

**IP-02 Rendered bounds invert the crop.** `imageCropRenderedBounds` maps the
crop rectangle exactly onto the box. Check: property.

**IP-03 Crop drags.** Focal points stay in [0, 1], and a drag followed by its
reverse restores the focal point when neither clamps. Two exceptions: an axis
with no overflow resets its focal point to 0.5 (the stored value is lost), and
an overflow of 4e-16 from rounding counts as overflow, so a 1 px drag sends
the focal point to 0 or 1. Status: **COUNTEREXAMPLE** (table). Fix: treat an
overflow below a small epsilon as none; whether a no-overflow drag should keep
the stored focal point is a product choice.

**IP-04 `normalizeImageCropSettings` is idempotent and in range.** Check:
property. Status: holds.

**IP-05 Fit to canvas.** `fitImageLayerToCanvas` keeps the image's aspect
ratio and fits it to 62% of the canvas, touching that limit on one axis.
Check: property.

## UI capture (`src/lib/uiCapture.ts`)

**UC-01 Capture height is whole and even.** The comment at `uiCapture.ts:177`
says a width rounded to a multiple of 16 gives a whole, even 16:9 height. A
multiple of 16 gives `height = 9·(width/16)`, which is even only when
`width/16` is even. **COUNTEREXAMPLE**, proved by exhaustion: 90 of the 181 allowed widths
give an odd height (976 → 549). Rounding to a multiple of 32 makes every height
even, and the limits (960, 3840) and default (1600) are already multiples of
32. Effect: every Design Lab export rounds to even dimensions (XP-11), so a
976 capture exports at 976×550, stretched vertically by 550/549 rather than
failing; the UI uses the default width, so only `design.capture` with a
`width` reaches it. Fix: round to 32 and correct the comment. Small and
clearly right.

**UC-02 The capture box** lies inside the padded area, is centered, and has
the image's aspect ratio. Check: property.

**UC-03 The capture layer renders at the capture box.**
`canvasLayerBounds` of the asset layer that `uiCaptureArtboardSnapshot` builds
equals `uiCaptureBox`. Check: property.

**UC-04 Capture requests are validated.** Unknown fields, `height`, numbers
out of range and unknown materials are rejected. Check: property (fuzz).

## Rich text (`src/lib/richText.ts`)

**RT-01 Formatting yields valid runs.** For integer offsets in range and a
valid patch, `formatTextRange` output passes `validateTextStyleRuns`.
Fractional offsets produce fractional boundaries, which the validator
rejects. Check: property. Status: holds for integer offsets (precondition:
DOM selections are integers).

**RT-02 Formatting semantics.** After `formatTextRange(v, runs, [s, e), p)`,
the style at offset `i` is the old style merged with `p` (font role and font
id replaced together) when `s ≤ i < e`, and the old style otherwise.
Formatting twice equals formatting once. Check: property.

**RT-03 Editing text keeps formatting.** `editTextRuns(prev, next, runs, sel)`
returns valid runs for `next`; characters outside the edit keep their style;
inserted characters take the style at the insertion point. Check: property
with generated splices and consistent selections. A selection that reaches
past `prev.length` can produce runs past `next.length`; phase 2 shrinks a case
and clamps the selection if one exists.

**RT-04 Clearing styles.** `clearTextStyleProperties` removes exactly the
patched keys (role and font id together), keeps ranges, and returns valid
runs. Check: property.

**RT-05 Segments partition the text.** `textStyleSegments` returns contiguous,
non-empty segments covering [0, length]. Check: property.

## Color (`src/lib/color.ts`)

**CO-01 `normalizeHex`** is idempotent and returns `#RRGGBB` in upper case.
Check: finite domain plus a property for whitespace and `#`.

**CO-02 HSV round trip.** `hsvToHex(hexToHsv(h)) === h` for every 8-bit hex
color. **Proved, finite domain**: all 16,777,216 colors, no failures
(a phase 1 probe script kept outside the repository, 503 s). The suite runs a
stride sample; the full run sits behind an environment flag.

**CO-03 OKLCH round trip.** `oklchToHex(hexToOklch(h)) === h` for every 8-bit
hex color. **Proved, finite domain**: all 2^24 colors, no failures.

**CO-04 Displayed OKLCH round trip.** `oklchToHex(parseOklch(formatOklch(h)))
=== h`. Status: **COUNTEREXAMPLE** (table). Unchanged text is never committed
(`ColorControl.tsx:134`), so viewing a color is safe; editing or copying the
text is not, and the color tool's CSS output uses the rounded value. Measured
over every fourth color (4,194,304), with L% / chroma / hue decimals:
1/3/1 (today) fails 22.1%; 2/3/1 20.9%; 1/4/1 5.7%; 2/4/1 3.3%; 3/4/2 0.06%;
**2/5/2 and 3/5/2 fail none**. Fix: format with 2/5/2, after a full 2^24 run
confirms it. Listed for Kevin, since it changes displayed and exported
text.

**CO-05 Contrast range.** `colorContrastRatio` is symmetric and in [1, 21].
Proved: relative luminance is a convex combination (coefficients sum to 1) of
linearized channels, each in [0, 1] (checked over all 256 channel values).

**CO-06 Readable fallback.** When `minimumRatio ≤ 4.58`,
`resolveReadableColor` returns a color that meets it. **Proved, finite
domain**: over all 2^24 backgrounds, the worst best black-or-white contrast is
4.582576 (`#CF0DCC`). The only caller asks for 4.5
(`componentLibrary.ts:178`).

**CO-07 Gamut mapping.** `gamutMapOklch` returns an in-gamut color with the
same lightness and hue, chroma no larger than the input, and within
2^-24 · chroma of the gamut boundary (the sRGB cross-section along a chroma
ray is an interval, so bisection is correct). A NaN chroma passes through.
Check: property.

**CO-08 Mixing endpoints.** `mixHexColors(a, b, 0) === a` and
`mixHexColors(a, b, 1) === b`. Check: finite domain per channel (256² pairs).

## Shader library (`src/lib/shaderLab.ts`, `src/lib/liveMaterials.ts`)

**SL-01 Retired ids stay loadable.** Every id in `RETIRED_MATERIAL_IDS`, and
every Paper definition in a retired family, is in
`SHADER_LAB_LOADABLE_MATERIAL_IDS`. Beyond that, the loadable set may only
grow: phase 2 pins today's 334 loadable ids in a fixture and checks it is a
subset. Lane A's deletions are the main risk to this rule. Check: finite
domain.

**SL-02 Material ids are unique.** **Proved, finite domain**: 342 ids, 342
distinct. Paper ids are built from slugs, so a new family could collide; the
phase 2 test keeps checking.

**SL-03 Material id normalization.** `normalizeLiveMaterialId` is the identity
on every known id (true for all 342) and maps an unknown id to the default.
Status: **COUNTEREXAMPLE** (table): an id with no hyphen has an empty legacy
suffix, which every id ends with. Fix: return the default when the suffix is
empty. Small and clearly right.

**SL-04 Featured, default and scene ids are library materials.** 14 of 14
featured ids resolve and are library materials. Check: finite domain.

**SL-05 Listing is a permutation.** For every category, source and kind,
`shaderLabMaterials('', …)` lists each matching library material exactly once,
and its length equals `shaderLabCategoryCount`. Check: finite domain.

**SL-06 Family spreading.** In the ordered listing, two neighbours share a
Paper family only when every later material in that run has the same family.
That is what the greedy `spreadFamilies` guarantees; its comment promises
more ("never two in a row while another material can go between"), which a
best-first order cannot always keep. Check: finite domain on the real catalog.

**SL-07 Motion rate.** `liveMaterialMotionRate` is in [0, 2.572] and does not
decrease as speed grows; its `min(3, …)` never binds because
√1.5 · 2.1 ≈ 2.572. Proved by argument.

## Expression documents (`src/lib/expression*.ts`)

Confirmed by phase 1 probe scripts kept outside the repository.

**EX-01 Renderer output is escaped.** Every value written into SVG markup is
escaped or validated. Four sinks are not: a text layer's fill falls back to
`textStyle.color` raw (`expressionSvg.ts:174`, `205`); `page.background` is
raw (`expressionSvg.ts:808`); `readAppearance` spreads `data.appearance`
without type checks (`expressionSvg.ts:257`, into `logoAppearance.ts:86`); the
code language badge is unescaped (`expressionSvg.ts:503`). The editor inserts
this markup with `dangerouslySetInnerHTML` (`ExpressionCanvas.tsx:159`,
`ExpressionLayersPanel.tsx:74`). Status: **COUNTEREXAMPLE** (table). Also: a
numeric `borderColor` crashes rendering (`value.replaceAll is not a
function`). **Fixed** on this branch: the text fill, page background and badge
label are escaped, and appearance goes through one typed reader,
`readLogoAppearance` in `logoAppearance.ts`, which replaces the private copy
in `expressionWorkspaceSource.ts`. Escaping leaves every legitimate color
unchanged. `src/lib/__tests__/expressionSvgEscaping.test.ts` parses the
markup the way the editor does, and fails on the old code. Still open:
`normalizeExpressionDocument` accepts non-hex `textStyle.color` and
`page.background` (EX-28), which now render as invalid colors instead of
markup.

**EX-02 Re-flow keeps unowned layers.** `applyExpressionLayout` removes every
slotted layer the new layout does not use (`expressionTemplates.ts:1806`), so
`background-image` and `texture` go on any surface, format or color change.
Status: **COUNTEREXAMPLE** (table). Fix: exclude those two slots from
`removed`.

**EX-03 Element ids are unique within a page.** `setLegacySurface` and "Add
texture layer" both insert the fixed id `${pageId}:texture`
(`expressionToolOperations.ts:98`, `expressionOperations.ts:199`);
`insertElements` never checks. Status: **COUNTEREXAMPLE** (table; found 4
times in 250 random operation runs). Fix: `uniqueElementId`.

**EX-04 Upload ids are injective.** `hashString` samples every
`floor(len/4096)`-th character (`expressionSource.ts:97`), and `withAssets`
overwrites an id whose source differs (`expressionModel.ts:420`). Status:
**COUNTEREXAMPLE** (table). Fix: hash every character; refuse to overwrite an
id with a different source.

**EX-05 Source edits to mirrored layers stick.** `applyMirrors`
(`expressionSource.ts:502`, `596`) copies `state.title/body/code/language`
over the layer whenever they differ, so editing the layer's `content` reverts,
and `title: ''` is ignored. Status: **COUNTEREXAMPLE** (table). No small fix;
one option is to record a signature of the mirrored values at serialization
and apply a flat field only when it changed.

**EX-06 Lookups find only real entries.** `RECIPES[id]`
(`expressionTemplates.ts:217`), `resolveExpressionColor`
(`expressionModel.ts:140`), the layer id lookup (`expressionOperations.ts:332`)
and, unrun, `CODE_SAMPLES`, `LEGACY_CODE_SAMPLES`, `FONT_WIDTH_FACTORS` and
`LOGO_ARTWORK` index plain objects. Status: **COUNTEREXAMPLE** (table): a
custom brand named "Constructor" gets id `constructor` and every template
returns 500; a source surface of `constructor` makes later layout operations
throw `value.trim is not a function`. Fix: `Object.hasOwn`.

**EX-07 Page removal leaves no dangling ids.** The parser allows one element
on two pages; `removePage` (`expressionModel.ts:616`) then deletes it while
the other page still lists it. Status: **COUNTEREXAMPLE**. Fix: reject shared
elements in the parser, or keep elements another page lists.

**EX-08 Tab and partner ids are unique.** `readCodeTabs` assigns `tab-N`
defaults that can equal explicit ids (`expressionModel.ts:188`); duplicate
partner ids are accepted. Then `tab.remove` throws a TypeError, and
`removeLockupPartner` leaves an empty lockup (its length guard runs before
the filter). Status: **COUNTEREXAMPLE** (source apply, then UI).

**EX-09 Page sizes are positive.** Normalize accepts `width: 0`
(`expressionSource.ts:582`); a format change then scales a free layer to
`x: Infinity` and serialize throws. `roundBounds` turns a NaN width into NaN
(`Math.max(1, NaN)`). Status: **COUNTEREXAMPLE** (source apply).

**EX-10 Layout A → B → A keeps content.** Uploaded media is replaced by the
brand device when B has no media slot, and the asset is pruned; the stash
keeps only text (`expressionTemplates.ts:1809`). Slide `number-N` and
`quote-mark` specs ignore the stash (`:1138`, `:1201`). Status:
**COUNTEREXAMPLE** (UI, `layout.apply`).

**EX-11 Partner logo aspect is finite.** `dataUrlAspect`
(`expressionGeneration.ts:186`) returns NaN for `viewBox="0 0 . 10"`, and the
lockup is written with `width="NaN"`. Status: **COUNTEREXAMPLE** (HTTP
`partnerLogoDataUrl`). Fix: return null unless finite and positive.

**EX-12 No-op operations return the same document.** History skips a commit
only when the document object is unchanged (`useExpressionDocument.ts:42`).
These return a new revision with no visible change: `updateExpressionLayer(id,
{})`, a 0,0 move, aligning an aligned layer, `setCodeTab`/`removeCodeTab`
with an unknown tab, partner calls with an unknown id, re-applying the current
layout or format. Status: **COUNTEREXAMPLE** (extra undo steps and autosave
writes).

**EX-13 Normalize keeps the revision.** `touchDocument(normalized, {
revision })` (`expressionSource.ts:596`) intends to keep it, but
`touchDocument` overrides the patch, so every parse yields revision + 1 and a
new `updatedAt`. Status: **COUNTEREXAMPLE** (one extra autosave write per
load).

**EX-14 `roundBounds` is idempotent.** Rotation 179.996 rounds to 180, then to
−180 on the next call (`expressionModel.ts:396`). Status: **COUNTEREXAMPLE**.

**EX-15 Code layers have a text style.** A code layer without `textStyle`
passes normalize and renders nothing (`expressionSource.ts:590`,
`expressionSvg.ts:571`). Status: **COUNTEREXAMPLE** (source apply).

**EX-16 A slot names one layer per page.** `layer.update {data:{slot:
'headline'}}` creates a second headline; controls use the first, and the next
re-flow keeps the last and deletes the template headline. Status:
**COUNTEREXAMPLE** (Browser API).

**EX-17 Assets are pruned.** Version-1 migrations keep the old Display font
asset although nothing references it (17 cases across built-in identities),
contrary to `pruneAssets`' contract. Status: **COUNTEREXAMPLE** (size only).

**EX-18 Fresh documents round trip.** For every built-in identity and all
five kinds, `parse(serialize(doc))` equals `doc` apart from revision and
`updatedAt`. Proved, finite domain.

**EX-19 Edited documents round trip.** After random operation sequences,
serialize → parse → parse is idempotent, no id dangles, `state.pages` keys
equal `pageIds`, no asset is unreferenced, and bounds are at least 1. Property
(250 runs × 10 operations): holds apart from EX-03.

**EX-20 Version-1 migrations round trip** once keys are compared
order-insensitively. Property: holds.

**EX-21 HTTP asset paths are complete.** `expressionGenerationAssetPaths`
covers every local file the renderer reads, for every identity × template ×
layout × format. Proved, finite domain.

**EX-22 Applying the same layout twice equals applying it once.** Property:
holds (the first re-apply on a new slide only adds `stash.items`).

**EX-23 True no-ops.** `removeElements([])`, `duplicateElements([])`, reorder
and `movePage` to the same index, `setPageNotes` with the same value and
align with no ids return the same object. Property: holds.

**EX-24 `wrapCodeLines` terminates** (each step advances by at least one
character while text remains). Proved by argument.

**EX-25 Fresh id generators.** `uniqueElementId` and `uniquePageId` never
return an id in use. Property: holds.

**EX-26 Reorder index (unstated contract).** `layer.reorder`'s numeric `to` is
a bottom-first index into `elementIds`, while `document.describe` lists layers
top-first. No document says which.

**EX-27 Inspector and API limits disagree.** Font size 8–400 vs 4–1200,
tracking −0.1–0.2 vs −0.2–0.5, line height 0.7–2.4 vs 0.6–3. A value set
through the API is clamped or misshown by the inspector.

**EX-28 Color formats.** The renderer accepts `#RRGGBBAA`; `validColor`
accepts only six digits; `applySource` checks neither (EX-01 is the worst
case).

## Export sizes and the export pipeline

Confirmed by phase 1 probe scripts kept outside the repository.

**XP-01 Export aspect follows the artboard.** The export aspect comes from
the preset named by `ratio` (`ShaderLabStudio.tsx:3207`, `3223`); source apply
takes dimensions from the page and ratio from metadata independently, and
neither validator compares them (`ShaderLabStudio.tsx:903`, `934`). Status:
**COUNTEREXAMPLE** (table). The UI sets both together. Fix: take the export
aspect from `canvasDimensions`.

**XP-02 MP4 is H.264 or fails with a reason.** `encodeCanvasMp4` tries
`['avc', …other codecs]` (`canvasExport.ts:445`); mediabunny refuses avc and
hevc for odd sizes, so VP9 wins. With no VP9/AV1/VP8 encoder the error blames
the browser. Animation never rounds its MP4 canvas (`AnimationStudio.tsx:2807`).
Status: **COUNTEREXAMPLE** (table). AGENTS.md says MP4 failures are reported,
not substituted; whether the non-H.264 fallback should exist is Kevin's call.
Fix either way: round the Animation canvas to even, and report the codec used.

**XP-03 GIF duration matches settings.** `encodeCanvasGif` passes an
unrounded frame delay (`canvasExport.ts:371`) and gifenc rounds it to whole
centiseconds. Status: **COUNTEREXAMPLE** (table). Animation's GIF path already
spreads the error (`normalizeGifDuration`, `distributeDuration`). Fix: reuse
it, with a 2 cs minimum.

**XP-04 HTTP and Studio agree on export settings.** HTTP `design-sequence`
accepts any integer `durationMs` in 1200–4000 and fps in {12, 15, 24, 30}
(`agentGeneration.ts:902`); Studio resets any duration outside {1200, 1600,
2400, 4000} to 1600 (`designLabModel.ts:418`) and offers 60 fps. Status:
**COUNTEREXAMPLE**. Fix: one shared list.

**XP-05 Reported raster size is the real size.** `renderElementPng` reports
`round(size × pixelRatio)` (`brandElementExport.ts:82`), but rasters are
capped at 4800 px (`download.ts:32`): a podcast cover at 2× reports 6000×6000
and is 4800×4800. Status: **COUNTEREXAMPLE** (UI, Browser API).

**XP-06 The seamless-loop memory cap caps memory.** `max(2, floor(96 MB /
frameBytes))` (`canvasExport.ts:167`) holds 112.5 MiB at 3840×3840. Status:
**COUNTEREXAMPLE**. Fix: `max(1, …)`.

**XP-07 Even rounding keeps the aspect.** Width and height are rounded to even
independently; a 3491×120 artboard at width 320 exports 320×10 where 11.0 is
true (9.1% squash). Status: **COUNTEREXAMPLE** (UI). No obviously right fix.

**XP-08 Lottie GIF loops evenly.** 90 frames at 60 fps (1500 ms) is 37.5 GIF
frames at 25 fps, rounded to 38: the loop seam steps 1.2 Lottie frames instead
of 2.4. Status: **COUNTEREXAMPLE** (cosmetic).

**XP-09 Animation export settings from a source.** The GIF canvas uses raw
`settings.width` (`exportGif.ts:65`) while MP4 and PNG use `max(120, …)`; the
reported size is `settings.width/height`, not the canvas size; `fps` is never
validated (GIF clamps to 1–60, MP4 throws on 0 and encodes 120). Status:
**COUNTEREXAMPLE** (source apply only).

**XP-10 Export failures are current and exports are exclusive** (read, not
run). `exportForAutomation` can rethrow a stale error from an earlier export
when a pending frame capture blocks it, and throws a generic error instead of
"busy". Lottie `downloadPng` does not take `exportJobRef`, so it can run
during a motion export and capture at that export's clock time.

**XP-11 Export dimensions are even and at least 2.**
`resolveExportDimensions` (`canvasExport.ts:97`). Proved, finite domain
(artboards 120–4096 × preset widths). Every Design Lab export goes through it,
which is why UC-01 only stretches by a pixel.

**XP-12 Frame table.** `buildMotionFrames` gives at least two frames and
excludes t = duration; preview, scrub and export share it, and the
frame-count formulas at `DesignLabChrome.tsx:81` and
`ShaderLabStudio.tsx:6124` are identical. Property: holds.

**XP-13 MP4 duration.** frames × frame duration differs from the duration for
some presets (1200 ms at 12 fps is 1166.7 ms). Accepted rounding.

**XP-14 Seamless GIF closure.** The last frame equals the anchor frame
because the blend at the last frame is exactly 1; the existing check never
inspects the quantized GIF, so it can't fail. The seamless GIF starts at the
overlap frame, so it covers a different time window from the MP4.

**XP-15 GIF has no audio.** No audio field exists in the GIF APIs. Proved by
the type system.

**XP-16 Missing MP4 support is reported** (no video or no audio codec raises
an error). Holds; see XP-02 for the codec substitution.

**XP-17 GIF palette helpers.** `gifSampleFrameIndices` returns sorted,
unique indices including both ends (proved for counts up to 2,000);
`quantizeGifPalette` stays within size, keeps protected colors, has no
duplicates (property).

**XP-18 Artboard dimensions.** `normalizeStudioArtboardDimensions` returns
integers in 120–4096 and is idempotent. Property: holds.

**XP-19 Shader zoom slider round trip is exact.** Property: holds.

**XP-20 Motion exports are serialized per tool** (`exportJobRef`), apart
from XP-10's Lottie PNG gap. No lock is shared across tools.

**XP-21 Export height is unbounded** (not run). A 120×4096 artboard at width
3840 asks for 3840×131072; Story at 3840 is 3840×6826. Nothing checks encoder
or canvas limits.

**XP-22 Export width is per project.** `design.capture` sets it for every
artboard (`ShaderLabStudio.tsx:7361`). Unstated.

**XP-23 Shader backgrounds in Animation and Lottie exports are copied from
the preview canvas and stretched** (`animationShaderExport.ts:78`). Not
verified.

**XP-24 Loop length.** ShaderGradient loops on a fixed 1600 ms whatever the
export duration; only seamless mode hides the seam. Not verified.

## Undo, redo, autosave and revisions

Confirmed by phase 1 probe scripts kept outside the repository.

**HI-01 Autosave ends at the newest state.** `useCanvasDocumentAutosave.ts:152`
compares the current state with the last completed write, not the last
queued one. Status: **COUNTEREXAMPLE** (table; 2 of 200 random edit
sequences). Fix: track the last queued snapshot per key; report `saved` only
when the last completed write equals the current state.

**HI-02 An unappliable draft does not block autosave.**
`useCanvasDocumentAutosave.ts:111` treats a failed apply like a failed read:
it retries every second and `hydrated` stays false, so neither save nor the
pagehide flush runs. Status: **COUNTEREXAMPLE** (table). Fix: quarantine the
draft and continue as hydrated.

**HI-03 A failed persistent write keeps the newest value readable.**
`usePersistentState.ts:61` deletes the pending value before `setItem`; when
`setItem` throws (quota), reads fall back to the old value, contrary to the
comment at line 60. Status: **COUNTEREXAMPLE** (only with full localStorage,
which large recovery copies can cause). Fix: delete after success.

**HI-04 Checkpoint "saved" means same content.** Expression revisions go back
on undo, and `DesignVersionControls.tsx:549` trusts a matching revision.
Status: **COUNTEREXAMPLE** (table). Fix: a monotonic revision, or compare
content whenever a checkpoint is active.

**HI-05 Version controls compare content, not a hash.** The fallback
(`DesignVersionControls.tsx:559`) and the Animation and Lottie revisions
(`AnimationStudio.tsx:1286`, `LottieStudio.tsx:276`) are a 32-bit FNV. Status:
**COUNTEREXAMPLE** (a colliding pair found in 33k tries; by chance only in
use). Fix: compare `canvasSignatureFromValue` strings.

**HI-06 Typography changes reach the Design Lab document.**
`projectTypographyRevision` goes through `canvasRevisionFromSignature`
(32-bit) into the history signature and `compositionSignature`, which alone
keys the `designLabDocument` memo (`ShaderLabStudio.tsx:3376`). Status:
**COUNTEREXAMPLE** (colliding typographies `Sans 9563` / `Sans 37558`): a
colliding typography change adds no history entry and leaves the old fonts in
source, autosave and export. Fix: use the `immutableJsonSignature` string at
`ShaderLabStudio.tsx:2860`.

**HI-07 Only user edits create Animation history entries** (read, not run).
`useAnimationActionHistory.ts:26` treats every new value reference as an
edit; audio peaks computed during playback replace `audioState`
(`AnimationStudio.tsx:1603`), which likely adds an "Edited animation" entry
and clears redo.

**HI-08 Checkpoint history is a cursor over states.** Undo after commit, redo
after undo, commit clearing redo, an unsaved live edit undone first, a
39-entry cap (`canvasCheckpointHistory.ts`). Property (3,000 runs × 80
steps): holds.

**HI-09 Re-checkpointing an unchanged Design Lab state adds no entry.**
Holds, apart from HI-06.

**HI-10 Autosave writes run one at a time per key, in call order**, each with
the state current when queued (`useCanvasDocumentAutosave.ts:68`). Holds.

**HI-11 A remounted editor waits for the previous flush** (`:108`). Holds
within one tab; across tabs the last writer wins with no revision check
(unstated rule: one editor per project per browser).

**HI-12 Pagehide flushes the newest edit** (read). The flush skips when the
source is null (`:172`), so an edit whose assets are still embedding is lost.
Unmerged `advisor/011` targets this.

**HI-13 Recovery copy vs IndexedDB.** The recovery copy wins only when
strictly newer (`savedDesigns.ts:342`); a same-millisecond tie keeps the
IndexedDB copy. Holds in practice.

**HI-14 Hydration does not overwrite edits made while loading** (read). It
does: the Browser API waits for loading (`ShaderLabStudio.tsx:4059`), the UI
does not.

**HI-15 Embedding assets keeps revision and `updatedAt`**
(`canvasDocument.ts:843`). Holds.

**HI-16 A hydrated source re-serializes to itself**; otherwise the first edit
after opening adds a spurious undo entry. Not checked; phase 2 property.

**HI-17 Signed snapshots are immutable.** `immutableJsonSignature` and the
WeakMaps at `ShaderLabStudio.tsx:519` cache by object identity; a change
after signing goes undetected (confirmed), though no in-place change was
found. NaN, Infinity and null sign alike, as JSON writes them; a `Map`, `Set`
or `Date` signs as `{}`.

**HI-18 A duplicated project shares no objects with the original.** Holds
for every built-in identity, but relies on the hand-written field list in
`cloneBrandIdentity` (`brandIdentity.ts:582`).

**HI-19 Identity ids never contain `:`**; prefix matching depends on it
(`savedDesigns.ts:31`, `studioProjectDuplication.ts:25`). Holds (UUIDs and
slugs).

**HI-20 Storage key prefixes match their helpers.** They are re-typed in
`useCanvasDocumentAutosave.ts:24`, `studioProjectSnapshots.ts:12` and
`studioProjectDuplication.ts:27`, `39`. Holds; a one-line test per literal
would guard it.

**HI-21 Revisions are not monotonic.** Design Lab, Lottie and Animation
revisions are hashes; Expression's go back on undo. Only autosave, which also
compares the source, is immune.

**HI-22 History is bounded.** Checkpoint history: 39 past entries plus the
present; Expression: 120; Color: `UNDO_LIMIT`, no redo. Holds.

**HI-23 Undoing a Design Lab source apply restores everything** (read). It
does not restore the export settings set at `ShaderLabStudio.tsx:6116`
(`restoreDesignHistoryEntry` leaves them out).

## Other serializer/validator pairs

Confirmed by phase 1 probe scripts kept outside the repository.

**SZ-01 Unknown brand fields get a warning.** `spec.fields[key]`
(`brandSource.ts:573`, `735`) matches inherited names. Status:
**COUNTEREXAMPLE** (table; also `"toString":"x"` returns "toString must be an
object"). Fix: `Object.hasOwn`. Small and clearly right.

**SZ-02 Accepted identities load.** `shortName` is not required
(`brandSource.ts:379`), but `hydrateBrandIdentities` and `auditBrandHealth`
read it. Status: **COUNTEREXAMPLE** (table). Fix: default it in
`cloneBrandIdentity` (`shortName ?? shortNameFromName(name)`), which also
repairs stored identities; optionally make it required.

**SZ-03 Color tokens source and brand validator agree.**
`parseColorToolSource` (`colorToolSource.ts:112`, `162`) is looser than the
brand validator on names, usage, refs and counts, and stricter on unknown
color roles. Status: **COUNTEREXAMPLE** (table; reverse case:
`identity.apply {colorSystem:{light:{accentText:'ink'}}}` succeeds, then the
unchanged color source no longer applies). Fix: validate the merged identity
with `validateBrandIdentitySource` in `applySource`; trim refs before
storing.

**SZ-04 `identity.font.add` keeps weight in range**
(`brandIdentityActions.ts:204`). Status: **COUNTEREXAMPLE** (table; also
`weightMin 800, weightMax 200` is stored). Fix: reject min > max, clamp the
default weight.

**SZ-05 A board source accepts its own defaults.** `parseCopy` checks 600
characters before comparing with the default (`moodboardBoard.ts:679`), while
identities allow 2,000. Status: **COUNTEREXAMPLE** (table). Fix: skip the
check when the value equals the default.

**SZ-06 Lottie edits.** The UI keeps a whitespace marker name
(`LottieStudio.tsx:1515`) and an authored negative frame, both of which
`normalizeLottieEdits` rejects; `normalizeMarker` truncates after trimming,
so it is not idempotent (`lottieEditing.ts:266`). Status: **COUNTEREXAMPLE**
(table). Fix: `.trim().slice(0, 64).trim()`; drop or clamp `tm < 0`.

**SZ-07 The effect frame key is locale-independent.** `sorted()` uses
`localeCompare` (`effectFrameDocument.ts:21`). Status: **COUNTEREXAMPLE**
(table). Fix: compare by code unit; check stored keys of ordinary snapshots
first.

**SZ-08 HTTP full identities are validated.** `fullIdentityValue` only
hydrates (`agentGeneration.ts:451`). Status: **COUNTEREXAMPLE** (table). Fix:
validate and return a 400; inline data-URL logos; read only paths that start
with one `/`.

**SZ-09 `shader.settings` rejects unknown keys.** `output[key]`,
`controls[key]` (`agentGeneration.ts:388`). Status: **COUNTEREXAMPLE**
(table). Fix: `Object.hasOwn`.

**SZ-10 Color tokens round trip.** Applying the source back reproduces it for
every built-in identity. Proved, finite domain.

**SZ-11 Brand apply is a fixed point** after one step, and
`normalizeBrandIdentity` is idempotent, for built-ins and
`createBrandIdentity`. Property: holds.

**SZ-12 Color system scales are objects.** `scales: [null]` throws a raw
`…reading 'id'` (`colorToolSource.ts:119`). Status: **COUNTEREXAMPLE** (error
quality).

**SZ-13 Validator ranges match render clamps.** `darkest 0.5, lightest 0.5`
passes both validators; rendering silently uses darkest 0.4
(`colorSystem.ts:69`). Status: **COUNTEREXAMPLE**.

**SZ-14 Animation source ids are unique.** Duplicates produce pageIds
`["anim:frame:same","anim:frame:same"]`, which `parseCanvasDocument` accepts;
the second element overwrites the first. Status: **COUNTEREXAMPLE**
(precondition nothing checks; see CD-03).

**SZ-15 Animation audio asset ids name own records.** `assetId:
"constructor"` resolves to `Object`, so the track is named "Object"
(`animationDocument.ts:140`). Status: **COUNTEREXAMPLE** (cosmetic; project
file).

**SZ-16 Studio canvas layer ids.** Id `constructor` is reported as
duplicated. Status: **COUNTEREXAMPLE**, unreachable (ids are constants).

**SZ-17 Clipboard ids are unique across layer collections.** An id shared by
two collections collides in the id map (`designLabClipboard.ts:294`) and
drops a layer from `layerOrder`. Status: **COUNTEREXAMPLE** (crafted clipboard
text only).

**SZ-18 Clipboard round trip.** Parsing what `serializeDesignLabClipboard`
emits never returns null. Property: holds (NaN transforms come back as null).

**SZ-19 Clipboard frame dimensions are checked before import.** They are
checked after `importShaderFrameAssets` stores the frames; only orphan
content-addressed records result.

**SZ-20 Shader frame import.** For data-URL assets the id is the PNG's
sha256 and its dimensions match the snapshot (enforced). For
`glyphfield-shader-frame:` sources the dimensions are not compared.

**SZ-21 The effect key cache assumes snapshots are never mutated** (WeakMap by
identity; see HI-17).

**SZ-22 `pruneUnreferencedShaderFrames` is idempotent and conservative.**
Holds by reading.

**SZ-23 `inspectSourceText`.** When it reports valid, `JSON.parse` succeeds on
its output and the length is kept (property, 20,000 strings: holds). Its
comment promises the same line layout, but U+2028 becomes `\n`. Status:
**COUNTEREXAMPLE** to the comment.

**SZ-24 Font axes.** `readFontAxes` never rejects (3,000 random headers).
`parseFvar` does not check `axisSize ≥ 20` (0 repeats the first axis) or
`min ≤ max`. Status: **COUNTEREXAMPLE**.

**SZ-25 Shader sequence timeline** starts at 0, is contiguous and has
positive durations for 2 to 14 cuts at both paces. Proved, finite domain.

**SZ-26 Agent API schema matches the code.** The schema says template `body`
maxLength 1000; the code allows 4,000 for `terminal`. Mismatch (read).

**SZ-27 Design export width** accepts any positive finite number (0.5, 1e9) in
`normalizeDesignExportSettings`. Whether export clamps it is not verified.

**SZ-28 Lottie source without `edits`** keeps the current edits rather than
clearing them; `speed`, segment bounds, `cornerRadius` and `strokeWidth` are
unclamped. Unstated.

**SZ-29 Locked brand fields** (`restoreLockedFields`, id-keyed merges) behave
as documented. Holds by reading.

**SZ-30 Moodboard tile and board ids** come from templates and are looked up
through `Map`s. Holds.

## Reported by other lanes

Lane A (dead-code deletion) found these while comparing builds and checking
the UI. Lane D has not reproduced them.

**DOC-01 Docs code highlighting is a function of the code text.** The same
`content/` and lockfile should always prerender the same highlighted HTML,
and within one highlight call the light and dark themes should split a line
into the same tokens. Docs use fumadocs-mdx's default `rehypeCode` (Shiki)
with no explicit themes or languages (`source.config.ts`). Reported:
- Two builds from identical inputs emitted different light-theme colors on
  20 of 66 prerendered docs pages (1,256 spans).
- The light and dark themes disagree on token boundaries: in a build at
  `002b761`, four spans were light `#032F62` (a string) and dark `#F97583`
  (a keyword), and branch builds colored the
  `url('/brand/launch-background.svg')` line on
  `/docs/artifacts/download-and-use` wrongly. Lane A did not keep those
  builds, so these examples cannot be checked.

Lane A saved the evidence outside the repository: the prerendered
`download-and-use` page from three production builds, with a README listing
the ten pages that differ between `68a89cb` and its branch. Checked here from
those files: the `url(...)` line is consistent in all three (string
`#032F62` light, `#9ECBFF` dark). But the
`cd353b7` build splits one span differently from the two later builds, and
that span pairs light string `#032F62` with dark plain text `#E1E4E8`. So the
token split does vary between builds, and light and dark can disagree.

Effect: docs code samples change color between deployments, and light mode
can highlight a string as a keyword. Check: a build-to-build diff of the
prerendered docs, plus a unit test that highlights one line in both themes
and compares the token boundaries. Status: **COUNTEREXAMPLE**, reported, partly
reproduced from the saved pages. Likely direction: pin the Shiki themes and preload the languages
in `rehypeCodeOptions`. Not fixed; listed for Kevin.

**UI-01 Opening a control never scrolls a clipped workspace.**
`.lab-workspace` has `overflow: hidden`, so its scroll position should stay
0. Reported: in the slide templates, opening the "Brand background asset"
select scrolls it by 406 px, which leaves a blank band below the panels until
reload. It happens on main. Effect: the editor layout breaks until reload.
Check: a browser test that opens each select in the template tools and reads
`scrollTop` of `.lab-workspace`. Status: **COUNTEREXAMPLE**, reported, not
reproduced; needs a browser. Not fixed; listed for Kevin.

## Overlap with other work in flight

- Lane A (dead code) deleted the canvas mutation and history helpers
  (`applyCanvasMutation`, `createCanvasHistory`, `commitCanvasChange`, undo,
  redo, saved versions) and their tests, which drops CD-10 to CD-13. The
  Design Lab tests build their fixtures with a local helper instead. SL-01's subset fixture will fail if a deletion removes a loadable
  material id; that failure is intended.
- Speed lane: HI-05 and HI-06 suggest comparing canonical strings instead of
  32-bit hashes, which touches the same memo keys a speed change might.
- Lane C (bug-fix property tests): shares the fast-check setup
  (`src/lib/__tests__/property.ts`, on main) and the arbitraries in
  `src/lib/__tests__/arbitraries/`. Lane D owns `canvasDocument`,
  `designLab`, `geometry`, `richText` and `color`. Both lanes add
  `liveMaterials`, `canvasExport`, `imagePlacement`, `canvasInteraction`,
  `lottieEditing` and `designLabDocument` property files; the lane that lands
  second merges each pair into one file and keeps every describe block.
- Unmerged improve-audit branches: `advisor/009-contain-editor-errors`
  (and every later branch built on it) already fixes CD-07 with a `try`
  around `decodeURIComponent` that measures the raw text. A phase 2 fix on
  main should use the same hunk, so a later cherry-pick of 009 applies
  cleanly. `advisor/011` and later add `preparePortableCanvasSourceNow` to
  `canvasDocument.ts`; it shares CD-14's preflight gap. `advisor/004` changes
  only `ShaderLabStudio.tsx`. `advisor/007-guard-project-storage` ("an
  unreadable list is kept") likely blocks SZ-02's overwrite of stored
  projects, though not the validator gap. `advisor/011` targets HI-12.
  `advisor/006`, `011`, `013`, `017` and `018` all change
  `useCanvasDocumentAutosave`, so the HI-01 and HI-02 fixes should be made on
  top of them, not on main alone.
