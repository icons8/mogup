# Cumulative 04: Home chat, dictation and composer
Isolated UI regression for A1–3 on Mac/Windows. No production profile, account, keys, real mic or paid endpoint. In a Python environment with Playwright + Pillow and its Chromium installed:

    python qa/cumulative-chat-voice.py
    node --test tests/node/server.test.mjs qa/capability-routing.test.mjs qa/delegation-settings.test.mjs qa/hosted-image-transfer.test.mjs

CHROMIUM_EXECUTABLE can point to an existing headless Chromium. MOGUP_CHAT_EVIDENCE sets output directory. SKIP_BEFORE=1 skips checking out baseline assets for the comparison. Optional MOGUP_QA_AUDIO / MOGUP_QA_RECORD_MS replace the synthetic 16 kHz mono WAV and recording duration. A saved capture is synthetic test input only, never a microphone recording. On Windows the output defaults to the OS temporary directory. No private app data should be used.

Verified by the browser fixture: HOME drag/drop, attached image bytes to two supported agents, failed send restores draft/attachment, an unpaired Dot guide preserves inputs, an old paired Dot never claims to transmit a standalone file, and sending text from HOME opens an independent frame without appending to projects. The draft adapter is supplied by stage 02; the isolated test supplies it only if absent. Dot job replies, agent replies and remote transcription are synthetic receipts, not live provider calls. Real media capture uses Chromium's fake microphone device, captures the supplied signal with MediaRecorder and uploads only on explicit transcription; retry, cancel and denial exercise real UI state.

The signed .64 companion can request a preview of the currently shared frame. It cannot transport a separately attached file. The UI therefore offers another image-capable model and never silently modifies the scene, discards a file, downgrades to text, or pretends to have sent it. No MCP schema, tool, pairing or permission changed. A subscription or tunnel key does not imply voice API access. Chromium with a verified on-device language pack or a connected official OpenAI transcription service can dictate; ordinary Chrome/Safari without an offline pack can use browser speech after confirmation. Desktop without either service gives a specific inline explanation and a keyboard-dictation fallback, not a fabricated transcription.

Reference acceptance is separate from the legacy refusal. The browser fixture also checks the newer helper path:
a synthetic PNG survives the model switch, a real Send from Home reaches the mock preload with JPEG pixels that
Pillow independently decodes and compares against the teal source. `node --test dot-runtime/tests/reference-images.test.mjs`
exercises the full renderer/preload/native-editor path with a paired, local MCP recipient: text and the exact fixture
image must appear in `job_get`, not simply in the UI. All endpoints used by that test are synthetic or loopback.
