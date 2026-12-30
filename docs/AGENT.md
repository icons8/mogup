# Connecting a model

Mogup works without a connected model: the library, manual editing, export and a few short commands in the chat run locally.
Connect a model for a free conversation, reading attachments, building new shapes and generating images.

The chat is on the home screen, in a case and in the editor. Try "Make me a keyring mockup", then "White background, no
floor". A model proposes changes to the scene; clear commands are applied at once, suggestions wait for your confirmation.
Its edits to a frame can be undone with Ctrl+Z or ⌘Z.

## ChatGPT subscription

1. Open the desktop app. From the source, install Node.js 24, start the editor with `node server.mjs --codex` and open the
   address it prints. On a Mac you can double-click [mogup.command](../mogup.command) instead.
2. Open Settings, then Connections, and choose GPT. Without the [Codex CLI](https://developers.openai.com/codex/cli/) there is an Install
   button. It downloads the installer of OpenAI and runs it for your user, without administrator rights. A Codex you already
   have is never replaced or updated.
3. Sign in with ChatGPT if you are asked to. If Codex is already signed in, there is usually nothing to do.

OpenAI does not describe a manual check of the installer. Mogup accepts it only over HTTPS from OpenAI, and the installer
compares the checksum of the program with the release data before it installs it.

An existing sign-in with an API key is left as it is. When Mogup runs on the subscription, API keys from the environment are
not used for the chat. The model menu shows the models of your local Codex catalogue, which can differ from the ChatGPT app.
Each request uses the limits of your account. Requests run one at a time and wait up to five minutes. There are no automatic
retries through a paid API.

Some things to try:

- Attach a brand guide in PDF (up to 80 MB, 32 pages at a time) and ask for a brand kit and a laptop mockup with the first
  logo. ChatGPT receives images of the pages. For a confidential document use the local PDF import, which sends nothing.
- "Turn the laptop by 12°, soften the shadow, use daylight".
- "Export a PNG".
- "Make the light overcast and the bottle glass", "Turn on RT", "Make the final render and download it".
- "Put these mockups on a board, square, dark background, save it as a PDF". Attach a picture to add it to the board.
- "Save this frame to drafts". A frame that is not saved yet is never saved or discarded unless you ask.

**Generated images.** Open Generate next to the canvas and choose what to make. "Background only" sends grey silhouettes and
returns a background, while Mogup renders the objects and artwork itself. "Entire frame" sends the render with your logo and
artwork, if they are visible in the frame. Mogup puts your original artwork over the result if the product and the artwork are
still in place, otherwise it marks the image "Check frame". Compare signs and text with the original before you use the
result. One model writes the prompt and another calls GPT Image; both can be changed in Settings, under Models.

**What runs.** Mogup starts `codex exec` in a temporary folder with a read-only sandbox, without your Codex configuration, a
shell or subagents. Image generation is off for the chat, and web search is on only when you ask for a new object, to find
public dimensions. The agent is told to keep private data out of the search query. Generated originals can stay in
`~/.codex/generated_images`. A new version of the Codex CLI can change its output format, and then this connection needs an
update.

## Another model

Everything is added in Settings, under Connections. A model without images edits the scene, and its Generate button stays grey
with the reason next to it.

| Connection | How it signs in | Images |
| --- | --- | --- |
| ChatGPT (Codex CLI) | Subscription | Yes |
| MiniMax (`mmx` CLI) | Subscription | Yes, MiniMax-H3-Image |
| OpenAI API | Your key, paid per image | Yes, GPT Image |
| Google API | Your key, paid per image | Yes, Nano Banana |
| MiniMax API | Your key, paid per image | Yes, MiniMax-H3-Image |
| Claude Code | Subscription | No, edits the scene |
| Another Chat Completions API | Your key, if it needs one | No, edits the scene |
| [Your own command-line program](SCENE-CLI.md) | Its own | No, edits the scene |

**Checked on a live account.** ChatGPT: the sign-in from Codex and one generated image, on Windows. Claude Code: scene edits,
on a Mac and on Windows; the sign-in in the browser, on a Mac. Not checked on a live account: the sign-in to Claude Code on
Windows, anything in Claude Code on Linux, and its installation from Mogup; MiniMax, neither `mmx` nor the API; the Google API
(Gemini), neither the sign-in with a key nor images.

**MiniMax by subscription**

1. Install the official CLI: `npm install -g mmx-cli`.
2. Sign in: `mmx auth login`.
3. In Settings, under Connections, choose Other and add MiniMax.
4. Choose a MiniMax model in the model menu.

Mogup starts `mmx` and does not read its keys. Images use the limits of your MiniMax plan; `mmx quota show` prints them.

**OpenAI, Google or MiniMax by API key**

1. Create a key on the site of the provider.
2. In Settings, under Connections, choose Gemini for a Google key, or Other for OpenAI and Anthropic, and paste the key. For
   MiniMax and the rest choose Other, then Another, and enter the address from the list below, the ids of the chat models and the key.
3. Choose the model in the model menu. "Paid images" there means that every image is charged to your key.

```text
https://api.openai.com/v1
https://generativelanguage.googleapis.com/v1beta/openai
https://api.minimax.io/v1
```

HTTPS is required except for a local address. The key stays in the memory of the local server until you stop it, and never
returns to the page.

**Claude Code**

You need a paid Claude plan or a Claude Console account.

1. In Settings, under Connections, choose Claude and press Install. Mogup runs the official installer of Anthropic and checks the
   signature of the program before using it. You can also
   [install Claude Code yourself](https://code.claude.com/docs/en/setup).
2. Press Open Claude Code and sign in there, in its own window. Mogup connects it after a first short reply. If you are signed
   in already, press Connect.

It accepts text only. Mogup does not read or keep its sign-in, and Disconnect leaves you signed in to Claude Code. If Claude
Code uses a token or a key from its own settings, a new sign-in does not replace it.

**Limits.** Each image is requested once. If the connection breaks, Mogup does not repeat the request, because the provider
may already have charged it. Photo references need ChatGPT or an API key. Stickers with transparency need ChatGPT, or an
OpenAI or Google key. "Suggest" and the pictures made inside the artwork editor need ChatGPT.

## Settings at start

The same can be set with environment variables before the server starts. To keep keys off the command line, put them into a
file outside the project folder that only you can read:

```sh
node --env-file="$HOME/.mogup.env" server.mjs
```

OpenAI, for the chat and for turning recordings into text. `OPENAI_MODELS` is shown with its default value:

```dotenv
OPENAI_API_KEY=your_key
OPENAI_MODELS=gpt-5-mini,gpt-6.3-astra
```

Your own server. It gets `model` and `messages` and returns text in `choices[0].message.content`. For attachments it has to
accept `image_url` blocks with data URLs. Add `MOGUP_AGENT_KEY` if it expects a Bearer token:

```dotenv
MOGUP_AGENT_URL=http://127.0.0.1:1234/v1/chat/completions
MOGUP_AGENT_MODELS=local-model
```

Both can be used together. Opening the page does not spend any quota: access is checked with the first message.

## What is sent

- **Chat.** The recent text messages of this chat, instructions and, in the editor, the parameters of the scene, including the
  text of the artwork. Pictures of the scene and project files are not sent on their own.
- **Attachments**, when you send the message. Images are reduced to JPEG of at most 1024 pixels on the long side, a video
  becomes three still frames without sound. Up to six pictures per message, 100 MB per file. File names stay on your
  computer, and the pictures are not sent again with the next message.
- **Generation**, only when you start it: a JPEG up to 1280 pixels, the chosen reference photos, your text and the format. Every
  variant is a separate request.
  - "Entire frame": your logo and artwork are in that JPEG if they are visible in the frame. The model that writes the prompt
    and the image model both get it.
  - "Background only": the JPEG shows gray silhouettes without your artwork.
  - "Suggest" sends a JPEG of the frame with the artwork in both modes.
  - A generation started from the chat follows the same rules. If Mogup first asks you to confirm one request, that request
    goes without your artwork.

  To keep a logo that is not public yet away from the models, use "Background only" without "Suggest", or do not generate.
- **Dictation.** Without an OpenAI key the browser recognises speech, and it can send the sound to its own service. With a key,
  the recording goes to OpenAI when you ask for the text.

Requests can cost money. How the data is stored is up to the provider. The local server is made for one person on a trusted
computer: other programs on that computer can reach its port. See also [SECURITY.md](../SECURITY.md).

## Checking the connection

[http://127.0.0.1:49172/agent](http://127.0.0.1:49172/agent) lists the connected providers and the available CLI profiles.
`node --test tests/node/*.test.mjs` runs the tests with fake keys and a fake CLI, without calling any service.

## Dictation

The microphone records into the message field, never sends a message on its own. With an official OpenAI API connection, **Stop** finishes recording locally. **Transcribe** sends that recording to OpenAI; cancel discards it. Mogup does not reuse Dot or tunnel credentials for speech. A supported installed browser language pack can transcribe on-device. Browser-hosted recognition requires a separate **Start** click. If desktop has no supported speech service, use keyboard dictation.
