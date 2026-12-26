# Dot: upgrade without repeating onboarding

**Contract.** A normal Mogup editor update must preserve the existing trusted device, connection, settings directory and decisions. A signed editor starting successfully is not evidence a request reached Dot. Never use a ready file or the presence of a Keychain item as end-to-end proof.

| State from native sources | Chat and scope |
| --- | --- |
| Restored, paired; broker previously granted scene access; no pixel decision | Accept ordinary queries and edits. Never transmit a preview, start an image job or mark pixel permission as granted. Offer an optional single confirmation in Settings only when pixels are wanted. |
| Restored, paired; same-scope V2 preview is true; broker grants scene access | First explicit send works with preview, no repeated onboarding. Connection is verified only by a real completed job. |
| Current grant explicitly false, storage cannot be read, broker revoked, or subscription disconnected | Do not grant by default, reconstruct permission or prompt during startup/status polling. Explain frame access, storage fault, pending connection, or genuine disconnection as appropriate. |

Use the current nonsecret profile-local pixel receipt **unchanged** across editor versions. Missing receipt does not equal revocation and does not grant pixels. A value of false includes previous explicit revocation, even when a stale runtime reports success. Account switching/disconnect must keep using the native revocation path. A genuinely wider future scope must not rename/invalidate the prior grants; add/consent the additional scope separately. No OS prompts or permission bypass in this migration.

**Source-level gate** (synthetic fixture, no network, Keychain, user profile or live app):
```sh
node --test dot-runtime/tests/upgrade-frame-scope.test.mjs dot-runtime/tests/native-editor-gate.test.mjs qa/delegation-settings.test.mjs dot-runtime/tests/upgrade-existing.test.mjs
```
The upgrade fixture instantiates a clean ordinary native editor twice against the same real-format test profile and exercises the ordinary chat renderer with a stub transport. It asserts unchanged device, unbroadened scope, no new prompts, working first send, explicit revoke and corrupt-state behavior. It is not an installed-app or real Keychain test.

**Mandatory installed-artifact release gate** (dedicated test account and disposable Mac/Windows profile):
1. From the previous **publicly released** build, pair once. Test three fixtures separately: old structured-only approval; current confirmed pixel access; explicit revoke. Use the ordinary production updater, not a development runner. Cold-launch candidate, then advance to another correctly signed test build on the same channel/profile.
2. At each upgrade verify the same device/subscription, profile directory, credential holder, signer and canonical path; authorize the matching signed editor under normal policy. On macOS do not replace, re-sign or version-rename the authorized credential helper as part of an editor-only update. Do not widen a Keychain ACL or renew a device allowance with the user's API key. Confirm on Windows that the same user's existing protected store is reopened.
3. From the ordinary editor send a harmless structured query and one reversible edit, verify actual reply and scene readback; for confirmed preview test a real pixel request too. For structured-only explicitly verify no image transfer. In the revoked profile verify all frame requests remain disabled, and in a fresh unrelated profile verify it remains unpaired. Require zero login, credential, OS, or pairing prompts after the original consent. Startup markers alone cannot pass this gate.
4. Distinguish policy/lease renewal from pairing and permissions. If the candidate cannot establish authenticated transport or its signed device allowance will expire during rollout, hold the upgrade; preserve the last working authorized combination. Test scheduled renewal and rollback with test credentials. This change does not implement that renewal and cannot promise recovery from a user's explicit revocation, a reset Keychain, a device change, or expiration of credentials.

No production data, generic always-grant flag, new helper or app version is required for the source tests.

The [enforced publisher gate and protected-runner contract](../release/compatibility/DOT-PROMOTION-GATE.md) bind those installed results to the actual candidate. The forward control is private; no second user-visible release is needed.
