# Contributing to Mogup

Bug reports, fixes and models you made in Mogup are welcome. A model goes to
[community-models](community-models/README.md), one per pull request. For anything larger than a small fix, open an
[issue](https://github.com/icons8/mogup/issues) first, so nobody spends a day on something that does not fit.

The interface, the code comments and the documents are in English; please write issues and pull requests in English too.

## Run it

You need desktop Chrome with WebGL 2 and Node.js 24. The editor has no build step and no npm dependencies.

```sh
node server.mjs           # http://127.0.0.1:49172, the editor with the local server
node server.mjs --codex   # the same, with your ChatGPT subscription through the Codex CLI
```

`index.html` opened straight from disk works too, without models and online search.

## Tests

```sh
(cd native/desktop && npm ci --ignore-scripts)   # needed by the tests of the desktop package
node --test tests/node/server.test.mjs           # one file
node --test $(git ls-files '*.test.mjs' '*.test.cjs')   # all of them
(cd model-lab && node test.cjs)                  # the models
```

Some tests need more than a clone:

- `dot-runtime/dot-v3-durable`, `dot-runtime/tests/update-trust`, `dot-runtime/tests/upgrade-existing` and parts of
  `dot-runtime/windows/{dpapi,provisioning}` need the secure storage or the folders of macOS and fail on Linux;
- `release/compatibility/dot-historical-scope` replays an old release and is skipped when its commit is not in the clone.

If one of them fails for you, compare with a clean checkout before looking for the reason in your change.

### Browser tests

The files in `tests/browser` open the editor in Chrome with a temporary profile and never call a model. They need Google
Chrome, Python 3, Playwright and Pillow. `inspector_layout_test.py` and `fonts_test.py` also start the server, so `node` must
be in `PATH`.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install playwright pillow   # on Windows the program is .venv\Scripts\python
.venv/bin/python tests/browser/case_menu_test.py    # one test, the shortest
for f in tests/browser/*_test.py; do .venv/bin/python "$f" || echo "FAILED $f"; done   # all of them
```

`playwright install` is not needed: the tests use the Chrome you have, and no window opens. Run them from the root of the
repository, one or two at a time, because without a graphics card each takes several processor cores.

All pass on a Linux machine without a graphics card. Most take from half a minute to five minutes there, and `flow_test.py`
about 20. A test that fails on a busy computer, above all with a `TimeoutError`, may only have been slow: run it again on its
own before looking for the reason in your change.

## Desktop app

In `native/desktop`, after `npm ci`, `node build.mjs --no-channel` builds a complete app for your system, without keys or
settings; such an app never updates itself. Without the option the build uses the update channel set in
`public-feed.mjs`. Add `--linux` or `--windows` to build for that x64 system. `node build.mjs --editor-only` packs only
the editor. `node installers.mjs --mac`, `--linux` or `--windows` then makes the installer. On Ubuntu the app does not start
straight from `dist`, because `chrome-sandbox` there lacks the permissions it needs: build the `.deb` package and install it.
[UPDATES.md](UPDATES.md) lists what each installer needs and describes how the publisher releases.

## Translations

A language is one file, `i18n/<code>.json`, for example `i18n/ru.json`. In Mogup open Settings, General, Language: let your agent
translate, or put a file of your own into the languages folder, named by the language code. Then press **Send to GitHub**, paste
the copied text on the page that opens and propose the change. Lines you leave out stay in English.

## Pull requests

- One change per pull request, on a branch from the latest `main`, with a test when it fixes a bug and a picture when it
  changes how something looks.
- A pull request needs an approval before it is merged. Only the two maintainers, @Eugenius-S and @flagman, may also commit to
  `main` directly.
- We use **Rebase and merge**: your commits go into `main` one by one and keep your name, so give each a clear message. If
  someone wrote a commit with you, add a `Co-authored-by` line for them.
- Generated files (`assets/filament-data.js`, `assets/composer.js`, `assets/products.js`, `model-lab/models/*.glb` and
  the like) are rebuilt with the script named in the nearest README, not edited by hand.
- **Rights to materials.** Add only what you made yourself or what may be redistributed, including commercially. Name the
  source and the license of every picture, texture, font and light map in
  [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
- No keys, personal data, client files or paths of your computer, in screenshots too.

By sending a pull request you agree that your contribution is licensed under the [Apache License 2.0](LICENSE).
Everyone taking part follows the [code of conduct](CODE_OF_CONDUCT.md). Security problems go to
[private reporting](SECURITY.md), not to issues.
