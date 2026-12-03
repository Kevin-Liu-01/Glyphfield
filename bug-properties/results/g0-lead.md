# Lane C results: g0-lead

Written by the lane C lead: the worked example for the other groups, and the
fix that landed on main after the inventory (002b761).

| ID | Test file | Property (one line) | Where the bug existed | Main | Shrunk counterexample where it failed | Notes |
|---|---|---|---|---|---|---|
| e4251b6 | `renderFrame.property.test.ts` | With any kerning-aware font (pairs measured together are narrower), glyph-stagger draws each glyph so its right edge is where the whole string up to it ends, and tracking-in spaces glyphs by their kerned places plus one constant step. | PROPERTY-FAIL (parent) | PASS | widths all 10, kerning `{"AA": -1}`, text "AA": the parent placed the second A 1 px right of the kerned string. | Widths must be kerning-aware; with additive widths the parent passes. |
| 002b761 | `expressionSvgEscaping.property.test.ts` | Injecting any string built from markup pieces (quotes, brackets, tags, handlers) into a page background, a text colour, a code language or any logo appearance field leaves the parsed markup's elements and attribute names the same as with a harmless value, with no `on*` attribute. | PROPERTY-FAIL (parent) | PASS | background `"rect`; language `<`; appearance `{"shadowColor": false}` | All four tests fail at cd353b7. The appearance comparison swaps only strings for a harmless one, because numbers legitimately change the filter (a zero border draws none). The code-language baseline is `qq`, which has no icon. |
