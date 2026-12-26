# Mogup · Comparing message fields

[Interactive editor](index.html)

Open it in Chrome with WebGL 2. Keys **1**, **2** and **3** switch the look and the message field, **T**
switches the theme. The chosen background colour is kept; the original one follows the theme. Projects in the main app are
not affected, and changes in the demo last until you reload it. Export saves a PNG of the current scene.

The field at the bottom understands a few local commands for trying the interface, such as adding a can, a light blue
background or a top view. No outside models are connected. The + button replaces the image on the selected object, or on the
first visible one.

The layout of panels and tools was guided by the
[Spline editor layout](https://docs.spline.design/basics/understanding-splines-ui). The message field uses components from
three kits. Each variant has its own styles for the toolbar, library, tabs and properties.

To rebuild, run `npm ci --ignore-scripts && npm run build` in `ui-kits`. Scene definitions in `models.js` are a fixed
copy from the editor. To check the build, run `python3 smoke.py` with Playwright and Chrome installed.

## Message fields

[Composer.jsx](Composer.jsx) switches between three React components. In all of them + passes one chosen file to
`onFile(file)`, Enter or the send button passes a non-empty command to `onPrompt(text)`, and Shift+Enter adds a line. The
editor handles the command and places the image. The components need no server, API key or network.

The order of buttons, the height of up to two lines, the labels and the [styles](composer.css) are adapted to a narrow bar
above the scene, so they look different from the demos on the kits' own sites.

### assistant-ui

Package [@assistant-ui/react](https://www.assistant-ui.com/docs/primitives/composer) 0.15.43, as in package-lock.json.
`ComposerPrimitive.Root`, `Input` and `Send` work inside `AssistantRuntimeProvider`. Through `useExternalStoreRuntime` the
editor receives the command without storing a conversation. Pasting attachments into the chat is off. The plus is on the
left, a round send button on the right. [MIT license](vendor/assistant-ui.LICENSE).

### Vercel AI Elements

[Prompt Input in the registry](https://elements.ai-sdk.dev/api/registry/prompt-input.json), compared with
[source 3f8282d](https://github.com/vercel/ai-elements/blob/3f8282d135ca36a51120a3400c9ff5e12bc1dc51/packages/elements/src/prompt-input.tsx);
only the shadcn/ui import paths differ. The [local version](vendor/vercel-prompt-input.tsx) keeps three parts.

- `PromptInput` reads the text from FormData, clears the form and calls the handler with text and files. Only the branch
  without an outside provider is kept. Files are chosen separately, so the files array is empty.
- `PromptInputTextarea` keeps the key handling, the check of the send button, IME input and requestSubmit. The provider
  controller and pasting and removing attachments are gone.
- `PromptInputSubmit` keeps plain sending with the ↵ icon. Generation and stop states, menus, tooltips and the choice of
  model and sources are gone. Plain form elements and local styles replace shadcn/ui. The plus and ↵ sit at the two ends
  of a rectangular field.

[Vercel notice](vendor/ai-elements.LICENSE) and [Apache License 2.0](vendor/Apache-2.0.txt).

### Agents Kit

[Prompt Input in the Agents Kit registry](https://github.com/agents-ui/agents-kit/blob/d84eceae9f3d292ed1e0ed976bb18ba45d82d19e/public/c/prompt-input.json)
contains the [Prompt Kit component](https://github.com/agents-ui/agents-kit/blob/d84eceae9f3d292ed1e0ed976bb18ba45d82d19e/components/prompt-kit/prompt-input.tsx).
The [local version](vendor/agents-prompt-input.tsx) keeps `PromptInput`, its context, `PromptInputTextarea` and
`PromptInputActions` with the original handling of focus, field size and input. A native textarea replaces the Textarea
wrapper, local styles replace the Tailwind classes and cn. TooltipProvider and PromptInputAction with its tooltip are gone;
the buttons use title and aria-label. Both buttons are on the right.

The component comes with the [MIT license of Julien Thibeaut](vendor/prompt-kit.LICENSE.md), as named in the
[Agents Kit notices](https://github.com/agents-ui/agents-kit/blob/d84eceae9f3d292ed1e0ed976bb18ba45d82d19e/THIRD_PARTY_NOTICES.md#prompt-kit-source).
The separate AgentPromptComposer under a
[Non-Commercial license](https://github.com/agents-ui/agents-kit/blob/d84eceae9f3d292ed1e0ed976bb18ba45d82d19e/components/agents-ui/LICENSE.md)
is not included.
