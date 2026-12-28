# Rules for coding agents

Do not use GitHub Actions for building or testing Mogup. Builds run locally on a Mac, Windows checks run locally on Windows.

GitHub Actions has one job, and only in `icons8/mogup`: to sign and publish updates with the Icons8 key. The key lives in a
protected environment that only `main` can use, and a person approves every signature. Runs from forks and pull requests must
never reach it.
The one addition to this job is a rehearsal of its approvals, `release-approval-test.yml`: a person starts it by hand, it has
no key and no write permission.

Only the publisher releases signed builds, following [UPDATES.md](UPDATES.md). Never add private signing keys,
personal data or client files to the repository. Public versions start at 0.3.0; lower numbers are for the publisher's
private builds.

All work happens in this repository. One change is one branch from the latest `main` and one pull request. Merge it with
**Rebase and merge**, so that its commits and their authors stay in the history. Do not squash a pull request and do not put a
whole version into one commit. If several people wrote a commit, name the others in its message with `Co-authored-by`.

The two maintainers, [@Eugenius-S](https://github.com/Eugenius-S) and [@flagman](https://github.com/flagman), may also commit
to `main` directly. Everyone else needs a pull request approved by someone other than its author. Nobody force pushes to
`main`.

Before adding an image, texture, font, light map or model, check the right to redistribute it and record the source and the
license in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md). The rules for contributors are in
[CONTRIBUTING.md](CONTRIBUTING.md).

Interface text, comments, documentation and commit messages are in English.

## Installing Mogup

When asked to "install Mogup", run the editor from source as described in [README.md](README.md#run-from-source), then check that
the case library and the editor open. Do not build `native/tauri-metal` and do not use CI artifacts for this: that folder is
a technical test of one mug, it cannot import projects or receive updates.
