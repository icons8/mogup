# Security policy

## What Mogup is, in terms of trust

Mogup is a local editor. It has had no external security audit; the license (Apache-2.0) comes with no warranty.

- **The page alone** (`index.html` opened from disk) needs no server. Projects stay in the browser's IndexedDB.
- **The local server** (`node server.mjs`, also inside the desktop app) listens on `127.0.0.1` only. It answers requests
  whose `Host` is its own address, and refuses a `POST`, or any request with an `Origin`, that comes from another page.
  There is no sign-in: another program or user of the same computer can reach the port. The desktop app adds a key of its
  own to every request.
- **Models are optional.** With a connected model (Codex CLI, Claude Code CLI, MiniMax CLI, Gemini with a Google API key, an
  API address you enter), your prompt and the images of the frame you send go to that provider. An API key typed in the
  editor is kept in the memory of the local server; keys can also come from environment variables. "No AI" mode sends nothing to a model.
- **Dictation.** With an OpenAI key set, a recording goes to OpenAI when you press the transcribe button. Without one, the
  browser's own speech recognition is used, and Chrome may send the sound to its recognition service.
- **Dot.** The optional Dot connection goes through your own OpenAI tunnel and gives Dot access to the open frame after you
  allow it ([docs/DOT-INTEGRATION.md](docs/DOT-INTEGRATION.md)). It needs a companion program that this repository does not install.
- **Command-line profiles** (`MOGUP_CLI_PROFILES`) start the programs you list, as you. List only what you trust.
- **Poly Haven.** The online search loads previews from `cdn.polyhaven.com`, and a chosen model or light map is downloaded
  from Poly Haven.
- **Google Fonts.** The list of fonts is part of Mogup. The local server asks `fonts.googleapis.com` for a font by its name and
  style and downloads its files from `fonts.gstatic.com`. Google sees that request and your IP address. Your text is not sent,
  but large fonts come in parts, so the parts asked for show which groups of characters are used. There is no key, cookie or
  referrer. Requests go out when names of Google fonts stay in view in the font list, when you or a connected model choose such a
  font or style, and when a project with such a font is shown, also as a small picture. With only the built-in and installed
  fonts in your projects, nothing is asked until you open the font list. Downloaded files are kept and not asked for again: in
  the `fonts` folder inside the data folder of the desktop app, or, when you run from source, in `Mogup/fonts` in the cache
  folder of your system (`mogup/fonts` on Linux). `MOGUP_FONT_CACHE` sets another folder for a run from source. Files of
  installed fonts are not read, sent or put into projects.
- **Spelling dictionary.** On Linux and Windows, Chromium inside the desktop app downloads the dictionary for spell checking
  from Google servers (`redirector.gvt1.com`) at the first start.
- **Brand kit from a website.** When you enter an address, the local server requests that site, the addresses it redirects
  to, its styles and its pictures. This works without a model.
- **Blender.** Final rendering runs Blender 4.5. On Windows, when it is missing, Mogup downloads it from
  `download.blender.org` and checks its SHA-256.
- **Updates.** A desktop build with an update channel reads the latest version from GitHub Pages, downloads the package from
  GitHub Releases and installs only editor packages signed with the publisher's Ed25519 key. The private key is never in
  this repository. Both this build and one without a channel may ask `api.github.com` for the number of the latest release; a
  build without a channel installs nothing by itself.

Imported files (PDF, images, HDR, EXR, GLB) are parsed on your computer. Treat files from strangers with the usual care.

## Installing and signing in to GPT and Claude

Settings → Connections can install two programs: Codex by OpenAI for GPT, and Claude Code by Anthropic for Claude. Neither
is part of Mogup.

**Download.** Nothing is downloaded until you press Install. A program that is already on the computer is used as it is:
Mogup does not replace, update or check it. Mogup looks for it in `PATH` and in the usual folders, for Claude Code also in its
old folder `~/.claude/local`. A version there or in the npm folder of Windows that is still a script without `claude.exe` is
shown as too old, and Mogup neither runs it nor starts the installer. Mogup does not see a program in another place and then
offers Install. What the publisher's installer does with such a program is up to the installer.

- Mogup downloads the publisher's own install script from `https://chatgpt.com/codex/install.sh` or
  `https://claude.ai/install.sh` (`install.ps1` on Windows) and runs it as you. On Windows, PowerShell runs it with
  `-ExecutionPolicy Bypass`.
- Every redirect must stay on HTTPS and on the publisher's domains: `chatgpt.com` and `openai.com` for Codex, `claude.ai`,
  `claude.com` and `anthropic.com` for Claude Code. A script over 2 MB is refused.
- **The script itself is not verified.** Mogup checks no signature or checksum of it, and trusts HTTPS and the domain. It
  does not limit what the script does or downloads next. The installer of Codex also adds its folder to `PATH` in the profile
  of your shell, or in your user settings on Windows.

**Check of the installed program.**

- **Claude Code** is checked once, after its installer finishes and before Mogup itself runs the program. Mogup checks the
  file at the installer's own place: `~/.local/bin/claude`, or `%USERPROFILE%\.local\bin\claude.exe` on Windows. On macOS: a
  valid signature of Anthropic's Apple team and Apple's notarization. On Windows: a valid Authenticode signature of
  "Anthropic, PBC". On Linux: the SHA-256 from Anthropic's release list, whose GPG signature must come from the key with the
  fingerprint written in `server/install.mjs`. Without `gpg` Mogup does not start the installation on Linux.
- When the check or the installer fails, takes too long or is cancelled, Mogup deletes the command at that place and no other
  `claude`. If something was there before the installer, even a broken link, Mogup does not run the installer. Mogup cannot
  tell who made a file there during the installation, so do not install Claude Code yourself at the same time. Other files of
  the installer can stay, and anything it has already done is not undone. Programs it started
  directly and left running are stopped. If Windows does not delete the command because it is in
  use, Mogup moves it to a temporary folder, where it can stay. If that fails too, Mogup asks you to
  delete it and does not run it until Mogup is closed.
- **The check can be missed.** The installer itself runs the new program before the check. If Mogup is closed or crashes before
  the check, or cannot delete the command, the program can stay, and Mogup later uses it as one that was already on the
  computer. A second copy of Mogup that is open during the installation does the same at once. Later updates of Claude Code are not checked.
- **Codex** is checked only by OpenAI's own installer, which compares the SHA-256 of its download with OpenAI's release data.
  Mogup does not check it separately.

**Environment.** The installers, and both programs when they answer a request, get a short list of variables: folders, the
user name, the language and similar. API keys from your environment are not on it. The installers and Claude Code also get
your proxy settings, with a password if the address has one, and Claude Code gets the path of your own certificate file
(`NODE_EXTRA_CA_CERTS`). Requests to an API that you connect with a key go through the same proxy.
On Linux `codex login`, and no other command of Codex, also gets the variables of your desktop, such as `DISPLAY`, so that
it can open the browser.
The Claude sign-in window is an ordinary terminal window with your
environment, except variables that start with `MOGUP_`, `MOCKK_`, `OPENAI_`, `ANTHROPIC_`, `CLAUDE_CODE_OAUTH_`,
`CLAUDE_CODE_USE_`, `CLAUDE_CODE_API_KEY_` or `CLAUDE_CODE_PROVIDER_`. So a key or a cloud service set there does not replace
the sign-in with your account. All other variables stay, also if they hold keys of other services.

**Sign-in.** It takes place in the publisher's program, not in Mogup. For GPT, Mogup runs `codex login`. For Claude, it
opens `claude auth login` in a terminal window. Mogup never asks for the password, and does not read or store the
sign-in tokens: the programs keep them. Mogup first asks each program for its version, and runs nothing else of one that
is too old or does not answer: older than 2.1.169 for Claude Code, 0.11.0 for Codex. Then it asks for the sign-in
status. The reply of Claude Code also has your email address, which Mogup does not keep, show or log. Each time you
connect, Mogup sends a short test message through your account. If the account refuses the sign-in, Mogup sends another
one after the new sign-in to GPT. For Claude it tries again every 5 seconds while it waits, and each try sends a message
if Claude Code still says that it is signed in.
Disconnect in Mogup does not sign you out of either program.

## Reporting a vulnerability

Do not open a public issue for a vulnerability. Report it with GitHub's private vulnerability reporting: the "Report a
vulnerability" button on the repository's Security tab
([report a vulnerability](https://github.com/icons8/mogup/security/advisories/new)).

Please say what you found, how to reproduce it, the version (`git rev-parse HEAD`, or Settings in the app) and what an
attacker could do with it. Never attach real API keys or client files.

Fixes go into the latest version only.
