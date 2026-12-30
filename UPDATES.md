# Building, installing and updating Mogup

To use Mogup, download an installer: [README.md](README.md#install) says which file to take and what the system asks at the first launch. You can also [run the editor from source](GUIDE.md#run-the-editor). This document explains how to build the desktop app yourself, how updates work and how the publisher makes a release.

In the examples, `X.Y.Z` stands for a version number.

## What the desktop app contains

The app for Windows, macOS and Linux contains the whole editor: the model library, PDF import, the chat and image export. You do not need a model provider account to work by hand. Projects are stored in a local profile, separately from the app, so replacing the app does not touch them.

## Build the app without an update channel

This needs no keys and no settings. You need [Node.js 24](https://nodejs.org/), which includes npm, and an internet connection: the first build downloads dependencies and Electron.

```sh
cd native/desktop
npm ci
node build.mjs --no-channel
```

The command builds for the system it runs on. The result is a folder with a ready app:

| System | Command | Result in `native/desktop/dist` | Also needed |
| --- | --- | --- | --- |
| Windows x64 | `node build.mjs --windows --no-channel` | `Mogup-win32-x64/Mogup.exe` | nothing |
| Linux x64 | `node build.mjs --linux --no-channel` | `Mogup-linux-x64/mogup` | nothing |
| macOS, the architecture of your Mac | `node build.mjs --no-channel` on a Mac | `Mogup-darwin-<arch>/Mogup.app` | `codesign` from the Xcode command line tools |

`--no-channel` guarantees that the app has no update channel. Without the option the build uses the channel set in `native/desktop/public-feed.mjs` and accepts only updates signed with the publisher's key.

Every build also writes `dist/editor-X.Y.Z.asar`, the editor package used by automatic updates. To build only this package, run `node build.mjs --editor-only`. The version comes from `native/desktop/package.json`.

Run the tests with `node --test *.test.mjs` in `native/desktop`. Mogup does not build or test in GitHub Actions: this runs on your own computer.

## Build an installer

| System | Command in `native/desktop` | Result in `dist` | Needed |
| --- | --- | --- | --- |
| Windows | `node windows-installer.mjs` after `node build.mjs --windows` | `Mogup-Setup-x64.exe` | [NSIS 3](https://nsis.sourceforge.io/), `makensis` in `PATH` or its full path in `MAKENSIS` |
| macOS, Apple silicon | `node installers.mjs --mac` after `node build.mjs`, on a Mac with Apple silicon | `Mogup-arm64.dmg` | the Xcode command line tools |
| Debian, Ubuntu x64 | `node installers.mjs --linux` after `node build.mjs --linux` | `Mogup-amd64.deb` | `dpkg-deb`; no Mac |
| All three | `node installers.mjs` on a Mac with Apple silicon, after building for all three systems | `Mogup-arm64.dmg`, `Mogup-Setup-x64.exe`, `Mogup-amd64.deb` | `makensis` and `dpkg-deb` |

The Windows installer works per user, without administrator rights, and installs into `%LOCALAPPDATA%\Programs\Mogup`, or into `Mogup Public` beside it if the app has the public channel. Install the Debian package with `sudo apt install ./Mogup-amd64.deb`: `apt` also brings the libraries it needs.

### Signatures

- **Windows.** The app and the installer are signed by Icons8 LLC. SmartScreen may still warn about a new app.
- **macOS.** `build.mjs` gives the app only a local ad hoc signature. Gatekeeper blocks a downloaded copy until the app is signed as described below. The published `Mogup-arm64.dmg` is signed by Icons8 LLC and notarized.
- **Linux.** The `.deb` package is not signed.

The Ed25519 signature of an update package, described below, does not replace a system signature.

### Sign the Mac app

An app for other people needs a Developer ID and Apple's notarization. `mac-sign.mjs` signs the app, makes the DMG of it and signs that too, as [Apple advises](https://developer.apple.com/documentation/xcode/packaging-mac-software-for-distribution). Apple checks both.

```sh
node build.mjs
node mac-sign.mjs dist/Mogup-darwin-arm64/Mogup.app --dmg=dist/Mogup-arm64.dmg --team=TEAMID --notary-profile=PROFILE
node installers.mjs --mac
```

`TEAMID` is the ten-character Apple team identifier. `PROFILE` is a name saved earlier with `xcrun notarytool store-credentials`. The certificate stays in the keychain of the Mac that signs. The script needs nothing else from the repository, so the app can be carried to that Mac and the DMG brought back; then replace the app in `dist` with the one from the DMG. If Apple or the network fails, run the same command again: it goes on from where it stopped. `--adhoc` instead of the two options goes through the same steps without a certificate or Apple, for a test.

For an app signed with a Developer ID, `installers.mjs` does not make the DMG again. It checks that the one from `mac-sign.mjs` is signed, has Apple's ticket and holds the same app.

## How updates work

### With an update channel

The app checks the channel at startup and every six hours. It downloads a new editor package in the background and uses it at the next launch. To check for a version or apply a downloaded package yourself, open **Settings → General**. When the channel has nothing newer or does not answer, the app asks GitHub for the number of the latest release and shows a link to a newer installer.

The channel of public builds is made of two parts:

- `https://icons8.github.io/mogup/v1/latest`, a small signed description of the latest version on GitHub Pages;
- `editor-X.Y.Z.asar`, the package itself, attached to the `vX.Y.Z` release on GitHub.

Before installing, the app checks the Ed25519 signature, version, size and SHA-256 of the package. A package can be at most 24,000,000 bytes. The checks on the saved file are repeated before launch. If a new package fails on its first two launches, the app skips it and goes back to the previous one. If a package that already worked gets damaged on disk, the app needs the network to download it again.

An automatic update replaces the editor: the interface, local server, editing logic and materials. It does not replace the Electron shell, the bootstrap code, the app icon or the trusted public key. For those, download a new installer from [Releases](https://github.com/icons8/mogup/releases) and run it over the installed app.

### Without an update channel

The app never downloads or installs anything by itself. It only asks GitHub for the number of the latest release and, when there is a newer one, shows a link to the download page in **Settings → General**.

## Releases, for the publisher

Public updates are signed with the Icons8 key. The apps are built locally on a Mac; signing and publishing run in GitHub Actions of `icons8/mogup`. The rules for that workflow:

- the private key is stored only in a protected environment that can be used from `main` and nowhere else;
- one person starts the workflow and another approves every signature and every publication; bots and apps never start it;
- runs from forks and pull requests have no access to the key;
- the workflow compares the hashes of the built files before it signs them.

The workflow is [`.github/workflows/release.yml`](.github/workflows/release.yml); its first lines describe every step. Never add a private key to the repository.

### Turn on the public channel

1. Check that `PUBLIC_KEY` in `native/desktop/public-feed.mjs` is the Ed25519 public key of Icons8 (SPKI DER in Base64). This line turns the channel on for new builds.
2. Set up `icons8/mogup` in this order. Required reviewers need a public repository on our plan, so make it public first.
   1. Protect `main` with two rulesets. The first allows changes only through a pull request approved by another person; only the two maintainers can bypass it. The second blocks deletion and force pushes, with no bypass for anyone.
   2. Create the environments `release` and `publish`. In each, add the required reviewers, turn on **Prevent self-review**, turn off **Allow administrators to bypass configured protection rules**, and under **Deployment branches and tags** choose **Selected branches and tags** with the single branch `main`. GitHub creates a missing environment without any rules, so the workflow stops if one of these settings is different.
   3. Set **Pages → Source** to **GitHub Actions** and open the environment `github-pages` to `main` only.
   4. Start the **Test the release approvals** workflow from `main` with an account that is one of the reviewers and try to approve each of the two requests with the same account. GitHub must refuse both times. Then another reviewer approves both. A green run alone proves nothing: what counts is the two refusals. Repeat this after every change of the environments.
   5. Only now add the signing key: the secret `UPDATE_SIGNING_KEY` of the environment `release`, not of the repository.

The key is built into every app. An app with one key does not accept packages signed with another, so changing the key means installing the app again.

### Version numbers

- Public versions start at 0.3.0, and every later number is public too: 0.3.1, 0.3.2, 0.4.0, 1.0.0.
- Numbers below 0.3.0, such as 0.2.70, are left for the publisher's private builds.

So a number is never used twice. The publishing scripts refuse a number of the other kind.

### The published app and your own build on one computer

An app built with `--no-channel` stands beside the published one, and the two can be open together. Each has its own projects and settings, and neither sees the projects of the other.

- **macOS.** Both are called `Mogup.app`, so keep the second one in another folder, for example `Applications` in your home folder.
- **Windows.** The published app installs into `%LOCALAPPDATA%\Programs\Mogup Public`. Its shortcut is called Mogup, or Mogup Public if your own build is already there. If your own build came second and took the shortcut, run the published installer again.
- **Linux.** Both are the package `mogup`, so the one installed last replaces the other. The projects still stay apart.

### Publish a version

Set a [public version](#version-numbers), higher than every published one, in `native/desktop/package.json` and `package-lock.json`.

Before every release, both maintainers read the whole list of changes since the previous version in one view, up to the commit that will be released: `git diff vPREVIOUS..COMMIT`, or `https://github.com/icons8/mogup/compare/vPREVIOUS...COMMIT` on GitHub, which shows at most 300 files. Approvals of single pull requests do not replace this. If the commit changes, they read the new changes too. Only then build and sign.

Run in `native/desktop`:

```sh
npm ci
node --test *.test.mjs
node build.mjs
node build.mjs --windows
node build.mjs --linux
node mac-sign.mjs dist/Mogup-darwin-arm64/Mogup.app --dmg=dist/Mogup-arm64.dmg --team=TEAMID --notary-profile=PROFILE
node installers.mjs
```

Until automatic updates are turned on, public versions are released as installers only, without a signed package: 0.3.0, 0.3.1 and 0.3.2 are such versions. `v1/latest` appears with the first signed update. After that this no longer applies, and every version needs a signed package.

An update is not signed until the [Dot compatibility check](release/compatibility/DOT-PROMOTION-GATE.md) has confirmed results of an ordinary update on macOS and Windows. There are no such results yet, so no version passes at the moment. Do not work around the check.

A release takes two people, because GitHub does not let the account that started the workflow approve it. Only a person starts it, from their own account, never a bot or an app: the owner of a bot could approve its run alone.

1. The first builds the files. `installers.mjs` must print `Update channel of the three apps: public`; the workflow cannot check this. Then they compare the contents of the installers with the built apps, start the Windows app on Windows and put `editor-X.Y.Z.asar` and the three installers into a draft release that points to the full commit they were built from. They send the output of `shasum -a 256` for the four files to the second person, outside GitHub.
2. The second builds the package again from the same commit on another computer and runs `node compare-packages.mjs editor-X.Y.Z.asar SECOND.asar`. The two files may differ in how they are compressed, so compare them with this script, not by hash.
3. The second starts the **Release** workflow from `main` with the version and the four hashes.
4. The first compares the hashes in the summary of the run with their own files and approves the signature, then the publication.

The workflow signs the package, publishes the release and puts `v1/latest` on GitHub Pages. Apps see the new version from this moment.

### Publisher settings

`publish.mjs` and the [relay](native/desktop/relay/README.md) serve the publisher's test builds and need files that are not in the repository. They live in `~/.mogup` on the publisher's Mac:

| File | Contents |
| --- | --- |
| `release-channel.json` | `url`, `channel` and `pub` of the channel to sign for |
| `publisher.json` | the settings below |

`publisher.json` can be kept elsewhere: set `MOGUP_PUBLISHER_CONFIG` to its absolute path. Its fields:

| Field | Meaning |
| --- | --- |
| `repository` | `owner/name` of the repository with these builds |
| `downloads` | path of the installer downloads on the relay: `/get/`, 32 lowercase hexadecimal digits, `/` |
| `relayProject` | identifier of the project that hosts the relay |

If a setting is missing or invalid, the command stops and names the setting, never its value.
