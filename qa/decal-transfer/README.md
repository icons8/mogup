# Direct print placement + live packaging reverse

Run the geometry checks with `node qa/decal-transfer/geometry.cjs`. They use shipped card and carton meshes and test the strict half-area boundary, dimensions, rotation, thin edges, and exclusion of unrelated objects.

Run `BROWSER="/path/to/chrome" python3 qa/decal-transfer/editor.py /tmp/mogup-print-review` with Python Playwright. It opens a temporary browser profile and serves the ordinary editor on loopback; no native application, API key, release or customer data is used. Captures and a JSON receipt cover dragging an image on a folding carton and text on the actual 20-card stack, undo/redo, manual placement, Cancel, disk reload, and adding/editing/generating/deleting the packaging reverse on a magnetic gift box. The existing `back_label_test` in `tests/browser/flow_test.py` separately exercises resizing the reverse area and Filament output.

A face wins only when it holds **more than half of the full rotated print rectangle in surface space**, not half its screen projection. A thin face that cannot fit half a large print never captures it. Direct transfer never stamps another object, a disconnected lid or a bent sheet. The aligned factory card stack is treated as one outer side but printed using each actual paper edge. Wrapped prints and the explicit point-placement workflow are unchanged.

New reverse labels default to a demo EU market with English copy and Inter. Neutral, US and existing regions are selectable. No migration changes existing layout, font, market or authored text.
