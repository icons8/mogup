# White studio by default

A new frame, a composition and the variants of the library start with **Light → White studio**. This is light, not a white
background: background, camera, objects and artwork do not change. "Reset light" returns to the same setup; the resets of
separate groups stay independent. A duplicated frame keeps its light, and so does a frame when you add an object. Old projects
are not migrated.

`python qa/white-studio/check.py /source/of/0.2.41 /output /path/to/chromium` compares two versions on one test profile: the setup
chosen by hand in 0.2.41 and untouched new frames in the version being tested. It goes through all starting templates, a new
frame, a duplicate, an added object, reset and undo, an old project and a saved setup, and compares the images of six mockups.
It does not measure speed or compare Filament with Cycles.
