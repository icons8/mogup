# Dot — editor integration
Dot is an experiment that only the publisher's own test build shows. The published app, a build without a channel and the browser version do not name it anywhere. In the test build the editor model selector includes Dot. Its answers and edits use the owner's actual connected Dot subscription, not an API-model substitute. If unavailable, the editor explains how to connect and never reports a fictitious send. A one-time, revocable active-frame consent permits only the currently visible editor frame; switching frames, detaching or closing cancels outstanding work, and stale revisions cannot write to a new frame. Preview images are not implicitly granted. User questions do not mutate the frame; explicit edits return a verified revision and support undo.

## Verification
Desktop release tests, native trust and frame permissions, durable storage/revocation, upgrade-only migration and independent synthetic IPC tests are in the source tree. Run them before a release; test actual paired normal editor as a separate acceptance gate. No synthetic fixture proves a public connector or an actual user subscription. For source review, the exact generic archive can be reproducibly rebuilt and compared by SHA-256 without installing or launching it.

## An image attached to a chat request

A compatible editor/preload and trusted runtime both advertise local `referenceImagesVersion: 1`. With an already paired,
pixel-enabled connection, pressing Send on an image and text transfers only the selected canvas-encoded JPEG pixels and
the unchanged text. The active job's authenticated `job_get` returns the text and the references as separate MCP image
blocks; the event only carries IDs. Reading an attachment does not edit the frame, generate anything, capture the desktop
or forward a file path. Other claims, other jobs, cancelled jobs and unshared frames cannot retrieve those bytes.
The runtime neither persists attachments nor sends them to an image provider. It accepts up to six photos, with bounds
on dimensions and total encoded size. Video and PDF are not part of this route.

This changes no external tool schema, event, pairing flow or permission. A signed, already installed Catalog64 runtime
does not gain attachment support by refreshing the tool list or changing the editor alone. Its existing behavior keeps
the draft and refuses to send a text-only substitute. A publisher must deliver and verify a compatible trusted runtime
through the appropriate platform release process. On macOS this is outside the ordinary editor-only release lane:
do not replace the authorized helper or alter its trust policy from the editor. Installed upgrade evidence is still
required; source-level fixtures are not evidence of a signed upgrade or live provider support.
