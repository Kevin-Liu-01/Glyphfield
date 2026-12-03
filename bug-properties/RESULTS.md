# Fixed bugs as property tests: results

Lane C, phase 2 (2026-12-03). The branch is based on origin/main `0e68f6e`, which
already holds lane D's invariant properties. The inventory of fixed
bugs and why each row is or is not testable is [INVENTORY.md](INVENTORY.md).
The per-group results files in [results/](results/) give each property in a
sentence and every judgement call.

## Summary

- **Scope.** 119 fix commits give 354 bug rows: 157 property-testable, 147
  e2e-only and 50 not testable.
- **Properties.** 155 of the 157 testable rows have a fast-check property that
  passes on main and fails where its bug existed.
  - 83 fail when run on the fix's parent commit.
  - 72 fail on a saved mutant. A mutant is a patch in
    [mutants/](mutants/) that puts the pre-fix logic back into today's code.
    This is used where the fix created the helper under test, or where the
    parent cannot load the test.
- **Proofs are re-checked independently.**
  - `node bug-properties/replay.mjs` re-ran every replayable proof from the
    results files, after rebasing onto lane D and again on top of lane A's
    deletions; each still fails where its bug existed.
  - `3fe722c-r` patches an installed dependency, so it was replayed by hand,
    following its patch header. It fails with the mutant package and passes with
    the real one.
- **Dropped: 2.** Lane A deleted the code under these rows as unused.
  - `075e542` guarded `readyLiveMaterialCanvas`, which had no production
    caller after `c22ee79`.
  - `7f99591-j` guarded `liveMaterialFrameIsDue`. Its property was proven
    first and went with the function.
- **Narrowed: 2.** Lane A deleted half the code under these rows, and each
  keeps a proven property for the half that is still live.
  - `c07aea8-a` lost `resolveLoopedMotionFrame` and now covers
    `resolveMotionFrame`, with a regenerated mutant.
  - `e49b087-a` lost `buildImageSvgFilter` and now covers the logo filter.
- **Retargeted: 3.** `4de277e`, `c07aea8-b` and `eb50fc0-h` were written against
  the deprecated `resolveShaderGradientMotionClock`. They now test what actually
  feeds the Prismatic sphere at HEAD: `ShaderGradientSurface`, with
  `createLiveMaterialClock` and `shaderGradientPathRadius`.
- **Properties that miss their bug: 0.** Where a first draft passed on the
  parent, its generator or assertion was sharpened until it failed there. The
  results files record these cases (for example `e4251b6`, `ef1e719-e`,
  `dbc5ed8-c`).
- **Product code changed: none.** No internal helper was exported. Every
  property drives a public function or mounts the component.
- **Suite cost.** Lane C added 91 test files (90 after lane A deleted one) and
  put its blocks into 7 of lane D's files. After lane B switched Vitest to
  worker threads, with lane A's deletions applied, the suite runs 378 files and
  2906 tests in 26.7 s. The measurements below are from before both changes.
  - Measured on this Mac: main (`0e68f6e`) runs 292 files and 2718 tests in
    21.3 s of wall time. This branch runs 383 files and 2962 tests in 33.1 s.
  - Running the properties themselves takes about 15 s of CPU across all files.
    The rest of the added time is per-file setup: importing each module's graph
    (+67 s of CPU) and creating 30 happy-dom environments (+47 s of CPU). Every
    one of those 30 files fails without happy-dom.
  - The heaviest imports are `BrandSettingsStudio.property.test.tsx` (about
    7 s to collect), `ShaderLabStudio.property.test.ts` (about 8 s) and
    `StudioApp.property.test.ts` (2–3 s). Existing tests import the same
    components.
- **Determinism.** Every property imports `fc` from
  `src/lib/__tests__/property.ts`: seed 20261203, 100 runs, and failures shrink
  to a minimal counterexample.
  - `FC_SEED` and `FC_NUM_RUNS` override the seed and the run count. The
    properties were also run with seeds 1, 777 and 31337 at 400 runs.
  - Properties that mount React or open IndexedDB use 25 runs or fewer.

## Bugs found on main

Each bug below is pinned as an `it.fails` test (the first by lane D). The suite stays green, and the
test flips to a failure when someone fixes the bug, which is the cue to change
it to `it`.

1. **Autosave reports "saved" for an undone edit while storage holds the edit**
   (found by the `7f99591-c` property).
   - Repro: hydrate stored draft A. Edit to B and let the debounce start
     `saveAutosavedDesign(B)`. Undo to A before that write settles, then let it
     settle.
   - Expected: the state is `saving`, then A is written.
   - Actual: the state goes to `saved` at the undo and stays there. Storage
     holds B while the canvas shows A. Nothing writes A until the next edit,
     unmount or `pagehide`.
   - Cause: `src/hooks/useCanvasDocumentAutosave.ts:153-155` compares the
     snapshot only with the last settled write, ignoring the write in flight.
     The completion handler at lines 77-86 never re-queues the current
     snapshot.
   - Test: lane D found the same bug independently and pins it as HI-01 in
     `src/hooks/__tests__/invariantCounterexamples.test.tsx`, so lane C does
     not repeat it. Lane C's `7f99591-c` property covers the other case, a
     new edit made during a write.
2. **A moodboard web tile's button covers its body copy on wide, short tiles**
   (`1694e3e-b`).
   - Repro: General Translation, web/hero tile 1520×160, headline and body
     "build".
   - Actual: the body slot spans y 76.0–84.0, but the button starts at y 51.4.
   - Cause: `renderWeb`, `src/lib/moodboardSvg.ts:597-605`. `fitText` still
     sets one line when the space left is smaller than one line at the minimum
     sizes.
   - Reachable through a custom layout: with every showcase tile set to 12
     columns, the web tile is 1520×93. Default layouts are safe.
   - Test: `src/lib/__tests__/moodboardSvg.property.test.ts`.
3. **"Apply recommended tracking" cannot clear the Code tracking warning**
   (`1412da9`).
   - Repro: General Translation with Code `letterSpacing` −0.1 px (−0.0083 em
     at its 12 px size).
   - Actual: `typographyGuidance` reports `Code-tracking-negative`, but
     `rolesOffTracking` returns `[]`, so the Apply button is hidden.
   - Cause: `src/lib/typeSystem.ts:118` flags Code only beyond ±0.01 em, while
     line 129 warns below −0.005 em.
   - Test: `src/lib/__tests__/typeSystem.property.test.ts`.
4. **The card tile's `front` variant offers edit areas for text it never
   draws** (found while checking `0028a44-b` per tile kind; no past fix
   covers it).
   - Repro: General Translation, card/front tile 496×302.
   - Actual: it records headline, body and caption slots at y 305, 345 and 464,
     below the tile. `DesignBoard.tsx` shows edit buttons for them.
   - Cause: `src/lib/moodboardSvg.ts:521` builds the card's back for `front`,
     then line 522 drops that markup.
   - Test: `src/lib/__tests__/moodboardSvg.property.test.ts`.
5. **A scene whose keyframes share one time settles on the wrong pose**
   (`dc08f3c-a`, low severity).
   - Repro: keyframes `{atMs 500, opacity 0}` and `{atMs 500, opacity 1}`,
     hold 2000.
   - Actual: `sceneSettledTime` returns 500, where `resolveKeyframePose` gives
     the first keyframe (opacity 0). From 501 ms on, the layer shows opacity 1.
   - Cause: `src/lib/animationMotion.ts:175` returns the first keyframe for
     `timeMs <= first.atMs`, and `normalizeKeyframes` (line 117) accepts equal
     times.
   - Reachable only from edited or imported sources.
   - Test: `src/lib/__tests__/animationMotion.property.test.ts`.
6. **The keyframe label and keyframe snapping disagree** (`dc08f3c-b`, an
   e2e-only row, so it has no test).
   - What happens: `AnimationMotionControls.tsx:164` says "Editing the keyframe
     at" within a fixed 25 ms. Edits snap within
     `AnimationStudio.keyframeTolerance()` = max(4, 500/fps) ms, and the two
     agree only at 20 fps.
   - At 30 fps, a playhead 20 ms from a keyframe says it edits the keyframe, but
     the edit adds a new one.
   - At 12 fps, a playhead 30 ms away says it adds one, but the edit updates the
     existing keyframe.

### Noted, not counted as bugs

Each is recorded in its results file.

- **Held pointer forgotten.** `useDeferredRuntime` keeps its held-pointer set
  inside the effect. Toggling `enabled` while a pointer is held admits the
  runtime mid-drag (`results/g7-hooks-persistence.md`).
- **Bracket key mismatch.** `layerOrderShortcut` maps the `BracketLeft` key
  typing `]` to "forward"; no known layout does that.
- **Origin path dropped.** `absoluteUrl` drops a path in
  `NEXT_PUBLIC_STUDIO_URL`, which is documented as an origin.
- **Infinite speeds.** `shaderGradientPathRadius(+∞)` and
  `liveMaterialMotionRate(+∞)` return 0. `resolvePaperShaderFrame` returns NaN
  for an infinite preset speed. No product path reaches either.
- **Shallow redraw check.** The suspected nested `effectProps` redraw bug
  (`ad12384-a`) is ruled out: no host rebuilds nested values on each render.
  `sameEffectProps` is still shallow, so a future host could bring it back.
- **happy-dom differences.** happy-dom ignores the case-insensitive `i` flag in
  attribute selectors, which browsers honour. Its events have no `isTrusted`.
  Properties that depend on either avoid them, and the results files say so.

## e2e-only rows

The 147 e2e-only rows were not turned into new Playwright checks.
- Each spec needs a production build and server, and the suite runs Chromium,
  WebKit and Firefox in series, so no row was cheap.
- The speed lane is cutting suite time, which argues against adding more.

Coverage today:

- **Covered by an existing Playwright spec (28):** `d2e07cc-a`, `d2e07cc-b`, `694baca-a`, `ad12384-d`, `15ff12a-a`, `15ff12a-b`, `7219c73-a`, `1775fb3-c`, `1775fb3-d`, `48370d4-a`, `3fe722c-f`, `3fe722c-k`, `3fe722c-l`, `3fe722c-q`, `3fe722c-s`, `b72019d-a`, `84b89d2-a`, `84b89d2-h`, `84b89d2-n`, `84b89d2-o`, `dbc5ed8-g`, `dbc5ed8-h`, `dbc5ed8-i`, `dbc5ed8-m`, `dbc5ed8-o`, `07c79dc-b`, `07c79dc-e`, `07c79dc-l`.
- **Covered only by a unit or component test (60):** `f8fb740`, `2a2221f-b`, `110be86-a`, `4939ab6`, `b588ea6`, `0344cd0-a`, `bda9e0c-a`, `0202b5a-c`, `1775fb3-e`, `357db4e`, `b75c740-a`, `b75c740-b`, `3fe722c-g`, `3fe722c-h`, `3fe722c-j`, `3fe722c-m`, `3fe722c-n`, `3fe722c-o`, `3fe722c-p`, `84b89d2-f`, `84b89d2-g`, `84b89d2-j`, `84b89d2-k`, `84b89d2-l`, `84b89d2-m`, `dbc5ed8-n`, `dbc5ed8-p`, `dbc5ed8-q`, `dbc5ed8-r`, `dbc5ed8-s`, `07c79dc-g`, `2575319`, `e9a466e-a`, `e9a466e-b`, `9a2eb9a-c`, `eb50fc0-i`, `eb50fc0-x`, `eb50fc0-y`, `eb50fc0-z`, `eb50fc0-aa`, `eb50fc0-ab`, `7f99591-g`, `7f99591-r`, `7f99591-t`, `7f99591-ab`, `7f99591-ac`, `c07aea8-c`, `c07aea8-d`, `c07aea8-f`, `fd3de5e-a`, `70d3688-c`, `be8d1d4-c`, `297b6c3-a`, `297b6c3-b`, `e49b087-b`, `e49b087-d`, `d6eefd2-a`, `d6eefd2-b`, `ef1e719-d`, `85cd773-d`.
- **No test at all (59):** `41190b9-a`, `41190b9-b`, `2c93442`, `456cba4`, `2a2221f-a`, `5049aaa-b`, `694baca-b`, `08be2d3-b`, `e5190e0-a`, `3fe1fcc-b`, `ba5f934`, `422be73-b`, `422be73-e`, `8e41d27`, `5b29928`, `c0915d8`, `67709e0-b`, `8d96e6e-d`, `2bc09e6-a`, `bf6ffb9-c`, `cdc1b89-b`, `cdc1b89-c`, `b1e66b1`, `541b94f`, `dc08f3c-b`, `0344cd0-c`, `eb48aab-c`, `e16126f`, `7b4435d`, `ad12384-b`, `ad12384-c`, `3763d1b`, `0202b5a-b`, `7219c73-b`, `3fe722c-i`, `84b89d2-d`, `84b89d2-i`, `dbc5ed8-t`, `dbc5ed8-u`, `eb50fc0-g`, `7f99591-h`, `7f99591-i`, `7f99591-l`, `7f99591-p`, `7f99591-q`, `7f99591-s`, `7f99591-u`, `7f99591-w`, `7f99591-x`, `7f99591-y`, `7f99591-z`, `7f99591-aa`, `7f99591-ad`, `7f99591-ae`, `c07aea8-e`, `ef1e719-f`, `f506a2d-d`, `0944ee2-a`, `8cb1b9b-a`.

## How to re-run

```bash
pnpm exec vitest run $(find src -name '*.property.test.ts*')
```

```bash
FC_SEED=1 FC_NUM_RUNS=400 pnpm exec vitest run $(find src -name '*.property.test.ts*')
```

The proofs run in scratch worktrees, never in this one. Create them with
`wt add <name>`, then run:

```bash
node bug-properties/replay.mjs <slot> [<slot> ...]
```

To prove one row on its parent, or against its saved mutant:

```bash
bug-properties/prove.sh <slot> parent <sha> <test-file> 'bug <id>:'
```

```bash
bug-properties/prove.sh <slot> mutant <id> <test-file> 'bug <id>:'
```

## Results by row

Inventory order, newest first. "Where the bug existed" is how the property was
shown to fail: `(parent)` on the fix's parent commit, `(mutant)` with
`mutants/<id>.patch` applied.

| ID | Area | Test file | Where the bug existed | Main | Shrunk counterexample |
|---|---|---|---|---|---|
| 002b761 | expressions | `expressionSvgEscaping.property.test.ts` | PROPERTY-FAIL (parent) | PASS | background `"rect`; language `<`; appearance `{"shadowColor": false}` |
| e4251b6 | animation | `renderFrame.property.test.ts` | PROPERTY-FAIL (parent) | PASS | widths all 10, kerning `{"AA": -1}`, text "AA": the parent placed the second A 1 px right of the kerned string. |
| b2e8d72 | export | `domRaster.property.test.ts` | PROPERTY-FAIL (parent) | PASS | One 1 × 1 `<img>` with `object-fit: contain`: the parent output still contained `<img`. |
| 5049aaa-a | export | `canvasPaintFonts.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | One opsz axis (0, 0, 0) with no instances: null instead of a copy. |
| 110be86-b | design-lab | `designLabClipboard.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | n = 0, locked: the mutant returned `'chosen-layer'`. |
| 110be86-c | lottie | `lottieEditing.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | 64 markers `{duration 0, frame 0, name "!"}` plus one more: 65 markers, which `normalizeLottieEdits` rejects. |
| 110be86-d | lottie | `lottieExamples.property.test.ts` | PROPERTY-FAIL (parent) | PASS | One stroke with `w.k` 0 became `NaN`. |
| 8407294-a | expressions | `layerOrderShortcut.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | `BracketRight` with key `""`, unshifted, gave null. The `}` braces case fails too. |
| 8407294-b | studio | `sourceEditor.property.test.ts` | PROPERTY-FAIL (parent) | PASS | key `""` on `KeyF`: the parent returned null. The Ï case fails the same way. |
| 08be2d3-a | seo | `seo.property.test.ts` | PROPERTY-FAIL (parent) | PASS | env unset, path `/`: the parent used `https://studio.generaltranslation.com`. |
| 08be2d3-c | seo | `sitemap.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | Empty sidebar with one hidden page, `/docs/studio/design-lab/layers/moved`: the mutant listed it. |
| 08be2d3-d | docs | `gitLastModified.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | One fetched commit that changes nothing, then a boundary commit that lists every file: the mutant dated every file with the boundary date. |
| 08be2d3-e | docs | `agentReadableDocs.property.test.ts` | PROPERTY-FAIL (parent) | PASS | one page `/docs` with an empty sidebar: the parent wrote `Canonical page: /docs`. |
| dbdddf0 | shaders | `liveMaterials.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | speed 0.0566893…: the mutant's radius, 2.1·√s, is just above 0.5. |
| 128effc | studio | `src/components/__tests__/StudioConfirmDialog.property.test.tsx` | PROPERTY-FAIL (parent) | PASS | cancel `!`, confirm `"`, title `Cancel`: two exposed buttons were named `!`. |
| e5190e0-b | api | `agentCatalog.property.test.ts` | PROPERTY-FAIL (parent) | PASS | Speed 1.5 with M = 2: its rate was the same as at 2. |
| e5190e0-c | shaders | `shaderEffectsProps.property.test.ts` | PROPERTY-FAIL (parent) | PASS | `shader-effects-text.fontWeight` had no min. The parent accepted weight 900.0000000000001. |
| 3fe1fcc-a | design-lab | `designLabShortcuts.property.test.ts` | PROPERTY-FAIL (parent) | PASS | ⌘ with `BracketRight`, key `""`: the parent returned null. Backspace with no modifier also returned null. |
| 3fe1fcc-c | canvas | `canvasViewport.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | key `"f"` with no modifier: the mutant returned null. |
| b5f94f5 | design-lab | `src/lib/__tests__/landingRenderQuality.property.test.ts` | PROPERTY-FAIL (parent) | PASS | 5.6 s at 23 ms, 13.3 s at 17 ms, 1 s at 23 ms: at 19.1 s the parent was still lowered where the model had recovered. |
| 051aec5 | design-lab | `designLabImageEffectRuntime.property.test.ts` | PROPERTY-FAIL (parent) | PASS | `shader-effects-glass`, an all-`#000000` palette, no edits: the parent rendered with the default palette. |
| 32d8a1e | lottie | `lottieCanvasDocument.property.test.ts` | PROPERTY-FAIL (parent) | PASS | provenance `"glyphfield example"` with no `brandLogo`: the parent restored `undefined`, not `false`. |
| 84f7669 | animation | `animationAutomation.property.test.ts` | PROPERTY-FAIL (parent) | PASS | `{scale: 0}`: the parent stored 0, but a saved keyframe keeps 0.05. |
| e9a0eab | studio | `src/components/__tests__/ResizableSidebar.property.test.tsx` | PROPERTY-FAIL (mutant) | PASS | No actions, the first `localStorage` access throws: the mutant threw `SecurityError` during mount. |
| ccb3472 | brand-elements | `brandElementExport.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | 40 × 40 artboard and "41×41": 1 instead of 1.025. |
| 422be73-a | expressions | `src/lib/__tests__/expressionTemplates.property.test.ts` | PROPERTY-FAIL (parent) | PASS | Id `acme-project`, name `O'Brien & Sons`, snippet `build`: the parent's code tab was GT's `import { tx } from 'gt-next'` sample. |
| 422be73-c | brand-elements | `src/lib/__tests__/brandEmailHtml.property.test.ts` | PROPERTY-FAIL (parent) | PASS | Starter with its default settings: the newsletter body began with the `What changed` kicker. The invitation facts read `[['Date', 'build'], …]`, label first. |
| 422be73-d | api | `src/components/__tests__/BrandSettingsStudio.property.test.tsx` | PROPERTY-FAIL (parent) | PASS | Cloudflare with the patch `{colorPairings: [{background: 'ink', foreground: 'ghost-color', usage: 'build'}]}`: the parent's validate returned ok, but apply ref… |
| bcf59a6 | shaders | `src/lib/__tests__/ambientPointer.property.test.ts` | PROPERTY-FAIL (parent) | PASS | A 1×1 surface at the origin, a real move 1 px to its left, drive at once: the parent paused. |
| 2120bfa | expressions | `src/lib/__tests__/expressionTemplates.property.test.ts` | PROPERTY-FAIL (parent) | PASS | Basement, 4:3, quote `build build build system`: the attribution was at y 344. The quote wraps to two lines in Basement Grotesque capitals, so y must be at lea… |
| 1694e3e-a | moodboard | src/lib/__tests__/moodboardBoard.property.test.ts | PROPERTY-FAIL (parent) | PASS | Pairing tile 280×240, headline "build", body "build": no `data-field="headline"` text. Specimen board: the pairing sample "Every view shows what we know, what… |
| 1694e3e-b | moodboard | src/lib/__tests__/moodboardSvg.property.test.ts | PROPERTY-FAIL (parent) | PASS; it.fails (bug on main) | Product variant 537×168, headline "build build build system build build build", body "build": body bottom 123.6 > button top 108.65. |
| 1694e3e-c | moodboard | src/lib/__tests__/moodboardSvg.property.test.ts | PROPERTY-FAIL (parent) | PASS | 200×160, paper tone: accent right edge 150.1 > signal x 141.35. |
| ab1388d-a | expressions | `src/lib/__tests__/expressionTemplates.property.test.ts` | PROPERTY-FAIL (parent) | PASS | Starter, 16:9, title slide: the logo was 28 px tall, below the 33.1 px bound. |
| ab1388d-b | expressions | `src/lib/__tests__/expressionTemplates.property.test.ts` | PROPERTY-FAIL (parent) | PASS | Basement on OpenGraph 1200 × 630: the website fill was `paper`. |
| 1f75b78 | expressions | `src/lib/__tests__/expressionTemplates.property.test.ts` | PROPERTY-FAIL (parent) | PASS | Starter, OpenGraph 1200 × 630, `announcement`: the lockup was 57 px tall and the headline 58 px. |
| 8d96e6e-a | foundations | src/lib/__tests__/componentTemplates.property.test.ts | PROPERTY-FAIL (parent) | PASS | Sidebars, default state: `gf-eyebrow` present. |
| 8d96e6e-b | foundations | src/components/__tests__/TypographyViews.property.test.tsx | PROPERTY-FAIL (parent) | PASS | Display role: `fontKerning` undefined; gf-root CSS lacks `font-kerning`. |
| 8d96e6e-c | foundations | src/components/__tests__/typographyStore.property.test.tsx | PROPERTY-FAIL (parent) | PASS | `[{ path: "/fonts/brands/a.woff2", outcome: null }]`: null while loading. |
| 1412da9 | foundations | src/lib/__tests__/typeSystem.property.test.ts | PROPERTY-FAIL (mutant) | PASS; it.fails (bug on main) | Starter identity, Display letterSpacing unset (−3 px at 61 px, −0.049em): `rolesOffTracking` = [Display], old guidance flags nothing. |
| 0028a44-a | brand | src/lib/__tests__/brandOutputKit.property.test.ts | PROPERTY-FAIL (mutant) | PASS | `trackingFor(7.x, 0.0356)` = 0.01 > 0; masthead at 18 px with Display's default −3 units: letter-spacing −1 < −0.45. |
| 0028a44-b | moodboard | src/lib/__tests__/moodboardSvg.property.test.ts | PROPERTY-FAIL (parent) | PASS | Voice/quote tile 496 wide: caption at y 18, headline ends at 160.57. Cover/device tile: caption "build" drawn as "BUILD". |
| bf6ffb9-a | foundations | src/components/__tests__/ColorViews.property.test.tsx | PROPERTY-FAIL (parent) | PASS | Swatch #F7F7F7 labelled #FFFFFF; expected #111111. |
| bf6ffb9-b | foundations | src/lib/__tests__/componentMarkup.property.test.ts | PROPERTY-FAIL (parent) | PASS | gf-scrim background `color-mix(in oklab, var(--brand-foreground) 45%, transparent)`; Tailwind lacks bg-black/45. |
| 52ef84d | animation | src/lib/__tests__/animationStarters.property.test.ts | PROPERTY-FAIL (parent) | PASS | brand-intro starter, no logo: grain 32. |
| cdc1b89-a | brand-book | src/lib/__tests__/brandBookModel.property.test.ts | PROPERTY-FAIL (parent) | PASS | Person {name "build", role "build"}: stationery shows "Alex Morgan". |
| a35b78c-a | expressions | `src/lib/__tests__/expressionSvg.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | A 20 × 20 box at (0, 0), align start, aspect 0.2: the mutant drew the full box with `xMinYMid meet`. |
| a35b78c-b | expressions | `src/lib/__tests__/expressionSvg.property.test.ts` | PROPERTY-FAIL (parent) | PASS | Base 12 px, width 420, no chrome or line numbers, code `const const "https://api.example.com/v1/transactions?page_size=25"`: the parent drew the line past the… |
| a35b78c-c | expressions | `src/lib/__tests__/expressionTemplates.property.test.ts` | PROPERTY-FAIL (mutant); also PROPERTY-FAIL (parent) | PASS | Parent `a35b78c^`: Starter, 16:9, comparison: the headline started at y 144, above the logo bottom (159). Mutant: Starter, 16:9, metrics: the headline at y 135… |
| a35b78c-d | expressions | `src/lib/__tests__/expressionTemplates.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | Starter, 16:9, quote `build`: the attribution sat 431 px below the quote, but one to three lines measure 71, 142 or 213 px. |
| a35b78c-e | expressions | `src/lib/__tests__/expressionTemplates.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | Starter with no numeric proof: `metricFigures` returned `98.7%`. |
| a35b78c-f | expressions | `src/lib/__tests__/expressionTemplates.property.test.ts` | PROPERTY-FAIL (parent) | PASS | Starter with no proof assets: the parent defaulted to the Ramp identity's wordmark. |
| a35b78c-g | expressions | `src/lib/__tests__/expressionSvg.property.test.ts` | PROPERTY-FAIL (parent) | PASS | `Mono`: the parent ended the stack in `sans-serif`. |
| dc08f3c-a | animation | `animationMotion.property.test.ts` | PROPERTY-FAIL (mutant) | PASS, plus one `it.fails` (bug on main) | tracking-in entrance with `durationMs` 2, hold 3, text `"A"`: the mutant returns 0, before the entrance ends. |
| 144fccf | brand-book | src/components/__tests__/brandBookPages.property.test.tsx | PROPERTY-FAIL (parent) | PASS | Cell on #000000 drawn with color #000000 (its foreground) instead of #FFFFFF. |
| 0344cd0-b | brand-elements | `src/lib/__tests__/brandElements.property.test.ts` | PROPERTY-FAIL (parent) | PASS | shortName `A`, name `build`: the parent's headline was `A`. |
| 3454fe7-a | moodboard | src/lib/__tests__/moodboardSvg.property.test.ts | PROPERTY-FAIL (parent) | PASS | Headline "build", promise "“quoted”", positioning "place", phrases [], 900×420: rows "build \| “quoted” \| “quoted”". |
| 3454fe7-b | moodboard | src/lib/__tests__/moodboardSvg.property.test.ts | PROPERTY-FAIL (parent) | PASS | Figures variant, headline "ships", body "ships ships", caption "", no logos, 320×260: heading "TRUSTED BY". |
| eb48aab-a | brand-book | src/lib/__tests__/brandBookModel.property.test.ts | PROPERTY-FAIL (mutant) | PASS | Tagline "build", no promise or concept, blank positioning, no phrases, no mission: phrase "build" (the tagline again) instead of "". |
| eb48aab-b | brand-book | src/components/__tests__/brandBookPages.property.test.tsx | PROPERTY-FAIL (mutant) | PASS | deviceHero/full, paper tone: `--page-bg` #000000 (the tone surface) instead of the device base #000100. |
| eb48aab-d | brand | src/components/__tests__/BrandSystemDiagram.property.test.tsx | PROPERTY-FAIL (mutant) | PASS | Starter identity (its own rules forbid diagram boxes): connectors drawn. A colour-only mutant also fails: stroke #000000 on paper #000038. |
| 075e542 | export | — | dropped (dead code: `readyLiveMaterialCanvas` has no caller since c22ee79; skipped as the brief says) | — | — |
| ad12384-a | shaders | `shaderEffects.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | Any inputs and their clone (all defaults, effectProps undefined): the mutant reported a change. |
| 0202b5a-a | studio | `studioProjectDuplication.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | One live snapshot on `material`: the copy had no `material:autosave:autosaved-draft` record. |
| 59819f6-a | export | `src/lib/__tests__/canvasTextLayout.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | One 0.001×0.001 rect: the mutant returned the union. |
| 28c40f7 | shaders | `paperShaderControls.property.test.ts` | PROPERTY-FAIL (parent) | PASS | Smoke Ring "Cloud" (`colors: ['#ffffff']`) with an all-`#000000` palette: the parent returned one colour. Perlin Noise "Moss" (`colorBack`, `colorFront`) with… |
| 1775fb3-a | shaders | `pausedCompositionRedraw.property.test.ts` | PROPERTY-FAIL (parent) | PASS | Two ready surfaces and one skeleton at the root: no draw. |
| 1775fb3-b | shaders | `pausedCompositionRedraw.property.test.ts` | PROPERTY-FAIL (parent) | PASS | One ready surface with one canvas: the flag was undefined after registration, and no draw followed. |
| d382fe8 | studio | `src/lib/__tests__/imageAssets.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | `new Error("quota exceeded")`: the mutant showed the raw message. |
| 3fe722c-a | studio | `usePersistentState.property.test.tsx` | PROPERTY-FAIL (parent) | PASS | Default `0`, not lazy, nothing stored, no updates: the parent committed twice on mount. |
| 3fe722c-b | animation | `useCanvasDocumentAutosave.property.test.tsx` | PROPERTY-FAIL (parent) | PASS | No steps, nothing stored, delay 1 ms: the parent loaded the autosave at mount. |
| 3fe722c-c | canvas | `usePortableCanvasDocumentSource.property.test.tsx` | PROPERTY-FAIL (parent) | PASS | Parent crashed on the null mount: `Cannot read properties of null (reading 'assets')`. |
| 3fe722c-d | landing | `useDeferredRuntime.property.test.tsx` | PROPERTY-FAIL (parent) | PASS | Disabled mount, then enabled and urgent: the parent was not ready. |
| 3fe722c-e | animation | `useTimelineFollow.property.test.tsx` | PROPERTY-FAIL (mutant) | PASS | Width 1, content 2, playing, tick at 0: scrollLeft stayed 0 while the playhead was at 10. |
| 3fe722c-r | i18n | `gtLocaleResolution.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | `approved ["en-US"]`, locale `"en-US"`. |
| b72019d-b | theme | `src/lib/__tests__/appTheme.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | Only `glyphfield-appearance-v1` = `{"theme":"light"}`, storage healthy, light OS: the mutant gave `system:light`, not `light:light`. |
| b72019d-c | theme | `src/lib/__tests__/appTheme.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | Light OS, nothing stored, `setTheme('dark')`: the attribute was never set. |
| 84b89d2-b | export | `ShaderLabStudio.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | Box 1 × 0.05, image 1 × 1: fitted in the 1 × 1 buffer, then mapped back to 1 × 0.05 (20:1 instead of 1:1). |
| 84b89d2-c | export | `canvasSvgViewport.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | `<svg viewBox="0.00 0.00 1 0.500">` at 1 × 1 kept no width or height. Keys for (`a","b`, 1, 1) and (`a","b`, 1, 40) were equal. |
| 84b89d2-e | studio | `useDismissibleMenu.property.test.tsx` | PROPERTY-FAIL (parent) | PASS | One `Escape` on document, already handled: the parent dismissed. |
| dbc5ed8-a | shaders | `liveMaterialClock.property.test.ts` | PROPERTY-FAIL (parent) | PASS | Paper engine, rate 0.01, one 64.0000001 ms gap: the parent capped the gap at 64 ms. |
| dbc5ed8-b | animation | `animationDocument.property.test.ts` | PROPERTY-FAIL (parent) | PASS | Frames `[text "", image "!"]`: the parent's `createCanvasPage` threw on the empty page name. |
| dbc5ed8-c | export | `avcColorRange.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | Baseline SPS `07 42 00 00 fb 04` (no VUI, so b = false), no `colorSpace`: the metadata stayed without a range, and the muxer got the encoder's metadata. |
| dbc5ed8-d | export | `shaderFrameAssets.property.test.ts` | PROPERTY-FAIL (parent) | PASS | 4096 × 4096, no trailing bytes: the parent put the `blob` record, the patched put threw, and the write rejected with `AbortError`. |
| dbc5ed8-e | export | `shaderFrameDocument.property.test.ts` | PROPERTY-FAIL (parent) | PASS | `canvas-shader-0` captured to a fresh asset id: the parent kept two frame assets nothing referenced (4 assets where 2 were expected; `prepare…` wrote 3 where 1… |
| dbc5ed8-f | export | `captureShaderFrames.property.test.ts` | PROPERTY-FAIL (parent) | PASS | One live request, `getContext` throws: the parent left the scratch canvas at 20 × 10. |
| dbc5ed8-j | shaders | `shaderNumericFilter.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | 1 × 1 pixel `[0,0,32,0]` with `brightness(0)`: the destination received the unfiltered pixel, not `[0,0,0,0]`. |
| dbc5ed8-k | shaders | `shaderFramePresentation.property.test.ts` | PROPERTY-FAIL (parent) | PASS | 3 × 3 box, scale 0.5, grain: the parent's intermediate was 3 × 3, not 2 × 2. |
| dbc5ed8-l | animation | `renderFrame.property.test.ts` | PROPERTY-FAIL (parent) | PASS | One scene, 20 × 20 output, 1 × 1 image, presentation `{}`: the parent never called `drawShaderFramePresentation`. |
| 07c79dc-a | studio | `useDeferredRuntime.property.test.tsx` | PROPERTY-FAIL (parent) | PASS | Advance 150 ms with `useIdleCallback`: the parent called `requestIdleCallback`, which was set to undefined, and threw. |
| 07c79dc-c | canvas | `canvasCheckpointHistory.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | present `" "`, future `["!"]`, live `"\""`: the mutant left `future = [live, "!"]`. |
| 07c79dc-d | canvas | `canvasCheckpointHistory.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | present `" "`, future `["!"]`, live signature `"\""`: the mutant redid over the live edit. |
| 07c79dc-f | canvas | `src/lib/__tests__/canvasInteraction.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | One `div[contenteditable=plaintext-only]`: the mutant said not editing. |
| 07c79dc-h | design-lab | `src/lib/__tests__/designLabCanvasPreview.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | Workspace 0 active with a pressed layer, workspace 1 active and empty, preview on workspace 1: the mutant returned workspace 0's layer. |
| 07c79dc-i | api | `src/lib/__tests__/studioAutomation.property.test.ts` | PROPERTY-FAIL (parent) | PASS | Register on owner 0, then make its project `inert`: the parent still returned the hidden editor's handle. |
| 07c79dc-j | api | `src/lib/__tests__/studioAutomation.property.test.ts` | PROPERTY-FAIL (parent) | PASS | Unscoped handle, one `Add text` button in an `inert` workspace: the parent listed it. |
| 07c79dc-k | api | `src/lib/__tests__/studioAutomation.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | Two workspace layers, one registration in the first: the mutant returned it for a drawer in the second. |
| 9a2eb9a-a | text, export | `ShaderLabStudio.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | Canvas 100 × 100, output 50 × 50, default size, scale 0.02: 18 px from the floor instead of 0.17 px. |
| 9a2eb9a-b | design-lab | `src/components/__tests__/DesignLabRangeControl.property.test.tsx` | PROPERTY-FAIL (mutant) | PASS | One keyboard input of 0: no commit. With only the window listeners removed (checked ad hoc, not saved), a drag to 0 ended by a window `pointerup` never committ… |
| eb50fc0-a | design-lab | `designLabDocument.property.test.ts` | PROPERTY-FAIL (parent) | PASS | No frame references at all: the parent's restored source had no `frameAssets`. Removal: deleting a referenced asset did not throw. |
| eb50fc0-b | design-lab | `shaderFrameAssets.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | 4096 × 4096 PNG truncated to 16 bytes and re-hashed: the mutant imported it. Document: a 1 × 1 PNG under a snapshot 2 px wide was accepted. |
| eb50fc0-c | shaders | `liveMaterialPreview.property.test.ts` | PROPERTY-FAIL (parent) | PASS | `{engine: "webgl", frame: 0, timelineTimeMs: 0, version: 2}`: the parent returned undefined. |
| eb50fc0-d | shaders | `liveMaterialClock.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | Paper clock with anchor {frame ≈ 1e-9, t 0}, rate 0, capture at 0: the mutant returned 0. |
| eb50fc0-e | shaders | `liveMaterialClock.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | WebGL version 2 anchor with pointer {0, 0}, material `holo-cloth-silk`: the mutant returned undefined. |
| eb50fc0-f | shaders | `liveMaterialClock.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | (didRender, null, unpaused, rate 0, Δ 0) gave true. A capture draw at 5e-324 moved the Fluid frame. |
| eb50fc0-h | shaders | `src/components/__tests__/ShaderGradientSurface.property.test.tsx` | PROPERTY-FAIL (parent) | PASS | speed 5e-324, no capture, loop 400: paused `uSpeed` was 0, playing was 4.67e-162. |
| eb50fc0-j | shaders | `shaderSequence.property.test.ts` | PROPERTY-FAIL (parent) | PASS | Final `holo-cloth-silk`, 6 cuts, offset 17: the parent's intro included `pavel-fluid-energy`. |
| eb50fc0-k | export | `captureShaderFrames.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | One live request, no failure: the mutant returned with no copy made (`drawn` empty). |
| eb50fc0-l | shaders | `liveMaterialPreview.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | A pattern preview whose base is the clamped zoom and whose value differs, at scale 0: the mutant returned false. Holding channel `design-lab` let a settings ev… |
| eb50fc0-m | design-lab | `compositionEffectPreview.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | One visible `ascii` layer whose preview edits `background`: the mutant did not throw. |
| eb50fc0-n | export | `shaderFramePresentation.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | No filter, grainOpacity 5e-324, 3 × 3 box: the mutant drew the raw image with no grain composite. |
| eb50fc0-o | export | `withCapturedShaderImages.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | One saved 1 × 1 capture whose image fails to load: the mutant still called compose. |
| eb50fc0-p | design-lab | `pausedCompositionRedraw.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | Publish, frame, publish, frame: the revision was not raised. |
| eb50fc0-q | design-lab | `effectFrameDocument.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | One `effect-0` layer remapped to `effect-pasted-0`: the key changed. Paint edit: one asset layer's opacity 0 → 0.5 left the key unchanged. |
| eb50fc0-r | design-lab | `shaderFrameDocument.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | Captures for an artboard other than the workspace's active one: the mutant did not throw. |
| eb50fc0-s | design-lab | `designLabClipboard.property.test.ts` | PROPERTY-FAIL (parent) | PASS | Empty selection over `asset-0` and `logo-0`: the parent copied both layers. |
| eb50fc0-t | design-lab | `designLabClipboard.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | An applied shader on `asset-0` with a paper clock at 0 ms, t = 5e-324: the mutant left it at 0. |
| eb50fc0-u | design-lab | `designLabClipboard.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | ClipboardItem present, source `""`, write ok, no writeText: the mutant called `write` only after the source settled. |
| eb50fc0-v | canvas | `usePortableCanvasDocumentSource.property.test.tsx` | PROPERTY-FAIL (parent) | PASS | One frame source, present: the parent sent it to `imageUrlToDataUrl`. |
| eb50fc0-w | shaders | `shaderMotionCapabilities.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | `paper-fluted-glass-folds` (a static family) offered seeking. The catalog entry for `paper-gem-smoke` had no `motion`. |
| 7f99591-a | studio | `useCanvasDocumentAutosave.property.test.tsx` | PROPERTY-FAIL (parent) | PASS | Nothing stored, no intermediate edits: the reopened editor loaded before the closing editor's write landed. |
| 7f99591-b | studio | `useCanvasDocumentAutosave.property.test.tsx` | PROPERTY-FAIL (parent) | PASS | One failed read, no steps: the parent did not retry at 1000 ms. |
| 7f99591-c | studio | `useCanvasDocumentAutosave.property.test.tsx` | PROPERTY-FAIL (parent) | PASS (new edits); undo case is lane D's HI-01 | Stored draft, one edit: the parent reported `'saved'` during the debounce. |
| 7f99591-d | studio | `usePersistentState.property.test.tsx` | PROPERTY-FAIL (parent) | PASS | Nothing stored; `schedulePersistentWrite(k0, {})`: the parent's read returned the fallback. |
| 7f99591-e | studio | `savedDesigns.property.test.ts` | PROPERTY-FAIL (parent) | PASS | IndexedDB missing; an accepted save then a refused save: the parent rejected the accepted save. |
| 7f99591-f | studio | `savedDesigns.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | One design without a revision; the newer save adds revision "": the rename restored the old record. |
| 7f99591-j | shaders | — (deleted with the function) | dropped (lane A deleted `liveMaterialFrameIsDue`; proven by mutant before that) | — | f 24, lastDrawn 5e-324, gap 41.666…: not due under the strict check. With zero jitter from start 1, floating-point rounding made a 60 Hz gap 16.666666666666664… |
| 7f99591-k | shaders | `liveMaterialFrameLoop.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | Paused: invalidate, paint, wait 104 ms, paint. The mutant drew again without an invalidate. |
| 7f99591-m | shaders | `paperShaderTime.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | Frame 0 at time 0, preset `{}`: the mutant returned 1, the fixed epoch. |
| 7f99591-n | export | `liveMaterialReadiness.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | One child in `error`: the mutant resolved. |
| 7f99591-o | shaders | `liveMaterialReadiness.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | Capture at 0, enabled, active workspace, neither visible nor kept active: the mutant returned false. |
| 7f99591-v | studio | `src/components/__tests__/StudioApp.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | Identities `…, project-.LF, project-Mf\`, open `[Mf\, .LF]`, warm both, no active: the mutant returned them in tab order `[Mf\, .LF]`. |
| c07aea8-a | design-lab | `canvasExport.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | `resolveMotionFrame(1, 8, NaN)` gave index `NaN`; finite: d 92 ms at 60 fps, frame 4.5. (Looped half deleted by lane A.) |
| c07aea8-b | shaders, export | `src/components/__tests__/ShaderGradientSurface.property.test.tsx` | PROPERTY-FAIL (mutant) | PASS | speed 0, t 0, L 400: `uSpeed` was 1, not 0. With only the time-scaling half of the mutant (ad hoc), speed 0 and t 1 gave `uTime` 0 instead of 0.001. |
| 8de1f0a-a | export, design-lab | `imagePlacement.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | Box 0.01 × 0.01, image 1 × 0.01: stretched to the box. |
| 8de1f0a-b | design-lab | `savedDesigns.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | One autosave: the load returned null. |
| 70d3688-a | studio | `src/lib/__tests__/clipboard.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | Text `""`, no Clipboard API, copy command denied: the mutant never tried the fallback (no textarea). |
| 70d3688-b | design-lab | `savedDesigns.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | One IndexedDB design, no legacy key: the mutant returned `[]`. |
| 70d3688-d | shaders | `shaderZoom.property.test.ts` | PROPERTY-FAIL (parent) | PASS | 1.01: the parent printed `1×`. |
| 70d3688-e | shaders | `paperShaderControls.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | Preset scale `undefined`, zooms 0.1 and NaN (which becomes 1), no flags: the mutant's ratio was 1, but 0.1 was expected. |
| 88583ec-a | api | `agentGeneration.property.test.ts` | PROPERTY-FAIL (parent) | PASS | `{"x- ": {}}` with no kind: the parent generated a default template. |
| 88583ec-b | api | `agentGeneration.property.test.ts` | PROPERTY-FAIL (parent) | PASS | Width 64, height NaN: the parent returned the code `invalid_request`. |
| be8d1d4-a | canvas | `src/lib/__tests__/canvasInteraction.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | scale 0.02, delta 0: the mutant raised scale to 0.2. |
| be8d1d4-b | canvas | `src/lib/__tests__/canvasInteraction.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | scale 0.02, mode `resize`, zero delta: the mutant raised both axes to 0.2. |
| e49b087-a | brand | `logoAppearance.property.test.ts` | PROPERTY-FAIL (parent) | PASS | Shadow on, everything else off, `showSource` false: the parent used `feDropShadow`. (Image-filter half deleted by lane A.) |
| e49b087-c | brand | `src/lib/__tests__/expressionTemplates.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | Starter with near-black colours (ink `#000000`, paper and emphasis `#000001`): the mutant set ink text on an ink chip. The built-in Starter also fails: ink tex… |
| 4de277e | shaders, export | `src/components/__tests__/ShaderGradientSurface.property.test.tsx` | PROPERTY-FAIL (mutant) | PASS | speed 5e-324, unpaused, loop 400 ms, captures at 0 and 1 ms: `uSpeed` was 0. |
| ef1e719-a | export | `canvasExport.property.test.ts` | PROPERTY-FAIL (parent) | PASS | 60 ms at 4 fps (N = 2), 1 × 1 canvas, no protected colors: the parent rendered `[0, 1]` with no sample pass, so the palette came from frame 0 only. |
| ef1e719-b | animation, export | `exportGif.property.test.ts` | PROPERTY-FAIL (parent) | PASS | One text source "A", `foreground` `#000`, 2 × 2 output, 32 colors, 4 fps, hold 60 ms, no transition: `[0,0,0]` was missing from the parent's table. |
| ef1e719-c | export, design-lab | `canvasExport.property.test.ts` | PROPERTY-FAIL (parent) | PASS | 60 ms at 4 fps (N = 2), 1 × 1 canvas, global palette: the parent rendered only 0..N−1, so k = 0. |
| ef1e719-e | shaders | `liveMaterials.property.test.ts` | PROPERTY-FAIL (mutant) | PASS | speed 5e-324: the linear mutant's rate equals the speed instead of exceeding it. |
| f506a2d-a | brand, fonts | src/lib/__tests__/identityPresets.property.test.ts | PROPERTY-FAIL (parent) | PASS | Starter, Accent role: fontId undefined (no bundled face). |
| f506a2d-b | fonts | src/lib/__tests__/brandIdentity.property.test.ts | PROPERTY-FAIL (parent) | PASS | Fonts [] (the default assets): `font-display:block`. |
| f506a2d-c | brand-elements | `src/components/__tests__/brandElementPreviews.property.test.tsx` | PROPERTY-FAIL (mutant) | PASS | Starter, the first element, Display role at weight 100: the mutant set `--el-body-weight` 100 where the Body role is 400. |
| 85cd773-a | shaders | `materialFinish.property.test.ts` | PROPERTY-FAIL (parent) | PASS | The string `"000000"`: the parent spread its characters into keys `'0'` to `'5'`. With objects alone, `{presetId: null}` fails. |
| 85cd773-b | shaders | `materialFinish.property.test.ts` | PROPERTY-FAIL (parent) | PASS | `"1"`: the parent returned `rgba(16, 0, 0, 0)`. |
| 85cd773-c | shaders | `materialFinish.property.test.ts` | PROPERTY-FAIL (parent) | PASS | `{glassEnabled: true}`, 1×1 bounds, alpha 0: the parent drew `ctx.canvas` onto itself. |
