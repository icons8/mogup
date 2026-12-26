# Ordinary Dot updates: promotion evidence, not a promise

**State:** the canonical publishers enforce this gate. **HOLD** until protected disposable macOS and Windows runners are enrolled and deliver genuine installed-app results. There are no enrolled keys and no installed-OS PASS in this source change. It neither publishes, signs a release, updates a real machine, nor changes the current .64.

## What executes

- `native/desktop/publish.mjs sign|release|mirror` runs `assertOrdinaryPromotion` before production signing, before marking GitHub stable and before each channel promotion. The full-installer lane additionally binds exact shipped DMG/EXE bytes and validates uploaded draft digests. `native/desktop/publish-editor-only.mjs` is the reviewed canonical counterpart of the operational editor-only script. It calls the same gate before outputs, directly before promotion and directly before mirror write. Gates cannot be disabled by a CLI flag/environment variable or a claimed generation count. Rechecks refuse changes to the real baseline during a promotion.
- On the signing host, compare the actual ASAR's packed/minified service, imports and editor/native contracts to the reviewed reproducible build. Compute the full tool and event schemas/descriptions fingerprint from that committed service, never by executing candidate-supplied JS on the signing host. A one-character description change is sufficient to stop. Each real runner separately measures the actual catalog over the authenticated installed transport at both hops.
- Baseline = latest genuinely published ordinary predecessor in the release repository (not a draft/prerelease or a version supplied by a receipt). Download exact GitHub metadata ASSET and ASAR ASSET, authenticate metadata using the publisher's trusted public release key and verify the entire body. Verify that the ordinary signed updater feed agrees. For retry after draft promotion, the feed may show the same published candidate. An inconsistent or unknown head holds; no silent fallback.
- One exception, for the first update of the public channel: its predecessor was released as installers only and has no signed description. Then the baseline comes from `installerReleases` in `dot-promotion-gate.mjs` (version, SHA-256 and size of the ASAR inside those installers, added by a reviewed pull request after the release). It must be the last published version, no other published version may have a signed description, and `v1/latest` must answer 404. The installed-app results are required as always. The list is empty until such a release exists.
- **Two prospective hops**: verified public baseline → exact proposed candidate → private higher-version control. Control and candidate are different ASAR hashes. Compare every original packaged file, executable bit and integrity record; only one inert, non-executable control marker may be added. The protected publisher refuses to sign or publish any archive with this marker. The forward control is never tagged, pushed to a public feed, or offered to real users.
- The historical .45-era structured consent → .64 bug is a separate reproduction from the real archived .64 source. Its failure is *not* a required pass for either prospective hop. To seed the structure-only fixture for .64, the disposable harness can prepare it through the genuine older onboarding/update path, then take the baseline measurement without 'fixing' the old profile by writing a grant file.

## Provisioning: services, not the user

1. Release engineering provisions dedicated disposable macOS + Windows builders with separate narrowly-scoped attestation identities held in protected CI/KMS. Separate fixture-feed signing identities authorize only an isolated test channel, not the public channel. Register each attestation public key (canonical Ed25519 SPKI DER Base64) in `dot-installed-fixtures.mjs` by protected code review. No private keys or OS grants in source; the user never copies keys.
2. CI builds the exact final candidate ASAR from the reviewed release revision. From its *identical* staging tree, add only root `fixture-upgrade-control.json` with the exact UTF-8 bytes of `JSON.stringify({schema:'mogup-fixture-control-v1',candidate:{version,sha256,size},version:controlVersion})`, no trailing newline, and repack. `controlVersion` must exceed the candidate. The two hashes must differ. For each disposable test feed use normal updater signature verification with fixture-only signing keys; never disable signature/peer checks or use a 'load arbitrary ASAR' switch. The test bootstrap may point only to the isolated fixture channel. Observe the active version/hash inside the running app after each cold launch, not simply a file in a download directory.
3. Prepare four independent disposable profiles per OS: previously granted scene-only, granted same-scope pixels, explicitly revoked, and fresh/unpaired. Use real prior UI/verified setup, not handcrafted positive consent bytes. Only the initial setup may ask for consent. Across both hops collect stable synthetic profile, device, subscription and credential-holder fingerprints (same canonical path/signing identity/OS item identity), startup and task prompt count, permission writes, attempted read/preview/edit, actual receipt+readback and restoration of the reversible edit. Negative profiles must actually attempt each forbidden operation and observe denial or zero transfers, not skip it. Include a native Keychain/Windows credential-prompt observer; do not count only app-renderer dialogs. Reset test devices after upload. Never use live customer credentials or underlying IDs in the traces. Installed runners and prompt observers are **required work**, not implemented by this source guard.
4. The runner exports a sanitized measured trace. Its protected attester signs `UTF8("mogup/installed-editor-upgrade/v1" followed by one NUL byte) || raw UTF-8 JSON payload` using standard Ed25519. The wire envelope is exactly `{"payload":"<base64>","signature":"<base64>"}`. Payload schema/required observations are enforced in `dot-promotion-proof.mjs`; `dot-promotion-proof.test.mjs` is a synthetic field-layout example only, **never a generator of publishable receipts**. The trusted runner is responsible for capturing measurements and signing only completed uncontaminated runs. Each OS must have a different signing identity; results expire after 7 days.
5. Upload immutable results beside the publisher's editor:
   ```
   installed-upgrade-results/<candidate ASAR SHA256>/
     control/manifest.json              # {version,sha256,size} for private control ASAR
     control/editor.control.asar
     editor-only/macos.json             # signed receipt; testedInstaller:null
     editor-only/macos.trace.jsonl      # exact bytes bound by signed traceSha256
     editor-only/windows.json
     editor-only/windows.trace.jsonl
     installers/{macos,windows}.json    # signed receipt; exact DMG or Setup.exe SHA256
     installers/{macos,windows}.trace.jsonl
   ```
   Editor-only promotion and initial editor signing consume the editor-only run. A full release/mirror also needs the installer lane, which instruments the exact built installer bytes with ordinary updates; the editor-only PASS is not a full-installer PASS. This gate specifically covers the macOS/Windows Dot upgrade, not Linux smoke testing or separate product QA. Missing evidence or real regressions block publication. No time-based or manual 'green' bypass.

## Local verification

From the repo root with the pinned desktop dependencies installed:
```sh
node --test release/compatibility/dot-promotion-proof.test.mjs native/desktop/dot-promotion-gate.test.mjs
# Separate, read-only historical check, requires the actual ac17e2e Git object:
node --test release/compatibility/dot-historical-scope.test.mjs
```
The tests create disposable test data/keys and real miniature ASARs; they do not run a live install or prove native upgrades. They exercise all canonical publisher entry points failing closed, recorded identities / attempted operations, authentic previous-release metadata and exact candidate/control contents, plus description drift that leaves the same number of tools.

The [disposable runner](../fixtures/installed-dot/README.md) now provides control construction, real signed-updater component tests, a measurement orchestrator and an authenticated guest client. The protected native observation services are still required.
