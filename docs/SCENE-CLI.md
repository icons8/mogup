# Scene CLI profiles

`sceneCLIs(env)` returns `{id, name, models, ask(model, messages)}`. `ask` sends JSON-serialized messages on stdin and returns stdout text. Calls are stateless and launch only when `ask` is invoked. Input and combined output are limited to 1 MiB; timeout is 120 seconds.

The answer is the same JSON plan the chat uses. The instructions in the messages list every scene command with its fields,
and the state says what the open frame allows (`can`), so a profile needs no code of its own to set light, materials, labels,
render, the board of the case or export. Mogup checks the plan and runs it in the editor; the program gets no files, paths or exported images.

Claude Code is built in as `claude`, with models `opus`, `sonnet`, `haiku`. It uses the sign-in of the installed program, no API keys from the environment, a fresh temporary working directory, no tools, only MCP servers named on the command line (none), disabled slash commands and session persistence. It also has `install`, `state()` (`unavailable`, `outdated`, `signedOut`, `ready` or `error`, from `claude auth status`) and `open()`, which opens the program in a terminal for the person to sign in. Before each start Mogup runs `claude --version`; below 2.1.169, the first version with all the flags it uses, or without a clear answer nothing else runs (`OUTDATED`). Mogup never signs in or out itself. Claude's own help states that admin-managed hooks can still run in safe mode; this is not an OS sandbox. Verify local managed policy before relying on this restriction.

Optional trusted local profiles are configured at server startup using `MOGUP_CLI_PROFILES`, a JSON array, for example:

```json
[{"id":"example","name":"Example","command":"/absolute/path/to/executable","args":["--model","{model}"],"models":["small","large"]}]
```

IDs must be unique alphanumeric, underscore or hyphen, and model IDs can also include dots, slashes, colons, @ and +. `{model}` in arguments is replaced only with a listed model. Commands and arguments are never supplied by the browser; custom profiles are trusted executables and must themselves enforce any restrictions needed. No shell is used. On Windows use a directly executable `.exe`, not a `.cmd` or `.bat` wrapper. The child gets only HOME/USERPROFILE, PATH, SystemRoot/WINDIR, temporary-directory variables and LANG. Claude Code also gets CLAUDE_CONFIG_DIR, if it is set, and USER; custom profiles do not. Adjust the executable's login setup accordingly.
