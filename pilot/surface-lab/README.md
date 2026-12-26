# Print relief: stable QA

In a disposable browser profile, run `MOGUP_ELECTRON=/path/to/electron python3 pilot/surface-lab/check.py /tmp/print-relief` from the editor checkout. Compares ink, raised, debossed, blind and rim finishes on flat and round surfaces under two light directions. Checks separate ink coverage, undo/redo, saved state, transparent PNG/SVG, and absence of experimental paper-stock controls. Every printable surface uses the existing base material unless it has an explicit press finish.

For paired Cycles CPU checks, run `python3 pilot/surface-lab/cycles_cpu.py pilot/cycles.py /tmp/print-relief/blind.json /tmp/print-relief/cpu.png`. This uses the production CPU policy with safe defaults and no denoise.
