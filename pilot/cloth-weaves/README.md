# Three optional textiles for Mogup 0.2.39

An isolated, narrow candidate on native 54b0cafd74fe2e5344c85524f2d8259ccf698aca. Selecting a fabric product exposes three additional optional material selections: Rib knit, Cotton piqué, Sport mesh. No scene changes by default; no global shader/lighting changes, no extra geometric fibres and no experimental wool/plush/velour. Jersey, linen and satin remain. Cotton piqué is most visible at close range. Mesh holes are actual fragment coverage; a second bag wall is seen through them. Logo artwork is independent from material scale; support for holes is in ordinary Filament, not offline Cycles. The existing final export warning applies.

All patterns algorithmic/original; no external texture datasets. Optical appearance was checked in two independent rounds and a production-server rerun. Ordinary browser/Filament only; no Electron desktop GPU performance claim. Reproduce from repo root:
```
node --test pilot/cloth/*.test.cjs
node --test --test-name-pattern='every script and stylesheet' tests/node/server.test.mjs
MOGUP_CHROME=/path/to/chromium python pilot/cloth-weaves/check.py /tmp/weaves-ui
MOGUP_CHROME=/path/to/chromium python pilot/cloth-weaves/proof.py /tmp/weaves-renders
MATC=/path/to/filament-1.53.4/bin/matc python pilot/cloth-weaves/compile.py
```
The proof emits 1:1 close captures on the real cotton tote and larger view on a labelled independent folded swatch. The UI check verifies actual material buttons, ink pixels, brand numeric color, independent pattern scale, undo/redo, IndexedDB persistence, and visible final-render fallback text.
