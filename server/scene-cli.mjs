import { execFile, spawn } from 'node:child_process'
import { access, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { atLeast, resetTime } from './codex.mjs'
import { installer, isRefused, stopOpened } from './install.mjs'

const limit = 1024 * 1024
const timeout = 120000
const statusTimeout = 60000
const validId = /^[a-z0-9][a-z0-9_-]{0,63}$/i
// Our own code for each failure. The output of the CLI is never passed on.
const failure = code => Object.assign(Error('CLI failure: ' + code), { code })
// The status command does not check a sign-in that was revoked, only a request does.
// The messages are listed at https://code.claude.com/docs/en/errors
const reasons = [
  ['MODEL', /is not available with the Claude \w+ plan|issue with the selected model|model '[^'\n]*' not found/i],
  ['PLAN', /disabled Claude subscription access|can't use your Claude subscription|plan does not include|organization has been disabled|disabled organization|has disabled API key authentication/i],
  ['BUSY', /temporarily limiting requests|experiencing high load|overloaded|API Error: 5\d\d\b|server error mid-response/i],
  ['LIMIT', /hit your [^\n]*(?:limit|budget)|usage limit reached|usage credits|credit balance (?:is )?too low|spend limit|rejected \(429\)/i],
  ['CONNECT', /unable to connect to (?:the )?(?:api|anthropic)|before it reached Anthropic|connection (?:refused|dropped|lost)|can't reach the API server|no internet route|couldn't connect through your proxy|request timed out|no response from API|response (?:stopped arriving|never arrived)/i],
  ['LOGIN', /not logged in|login expired|please run \/login|claude auth login|failed to authenticate|oauth (?:access )?token (?:revoked|(?:has )?expired)|invalid (?:api key|auth token)|could not resolve authentication method|apiKeyHelper script is failing/i],
]
// Claude Code reads these itself: https://code.claude.com/docs/en/network-config
const proxies = ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy']

const claude = {
  id: 'claude', name: 'Claude Code', command: 'claude', models: ['opus', 'sonnet', 'haiku'],
  // No flag here may hide a way to sign in. --restricted does: it skips the settings that can hold one.
  args: ['-p', '--safe-mode', '--tools', '', '--strict-mcp-config', '--disable-slash-commands', '--no-session-persistence', '--model', '{model}'],
  // The first version with every flag above: --safe-mode came last. An older one may not refuse words it does not know,
  // it sends them to the model: "auth status" in 2.1.39 and older.
  // https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md
  minimum: [2, 1, 169], version: /^(\d+)\.(\d+)\.(\d+)\S* \(Claude Code\)\s*$/m,
  // It finds its sign-in by the settings folder and, in the macOS keychain, by the user name.
  // In an office network it needs the proxy and the certificate of that network.
  keeps: ['CLAUDE_CONFIG_DIR', 'USER', ...proxies, 'NO_PROXY', 'no_proxy', 'NODE_EXTRA_CA_CERTS'],
  windows: env => [env.USERPROFILE && join(env.USERPROFILE, '.local/bin'), env.LOCALAPPDATA && join(env.LOCALAPPDATA, 'Microsoft/WinGet/Links'),
    env.APPDATA && join(env.APPDATA, 'npm/node_modules/@anthropic-ai/claude-code/bin'),
    env.USERPROFILE && join(env.USERPROFILE, '.claude/local/node_modules/@anthropic-ai/claude-code/bin')],
  // A program with its own account. Mogup asks it for the state and never signs in or out for the person.
  account: {
    status: ['auth', 'status'],
    // The reply also has an email address. Take the one field.
    ready: reply => JSON.parse(reply.out).loggedIn === true,
    // A token or a key in the settings of Claude Code goes before any new sign-in.
    fixed: reply => {
      const { loggedIn, authMethod, apiKeySource } = JSON.parse(reply.out)
      return loggedIn === true && (['oauth_token', 'api_key_helper', 'third_party'].includes(authMethod) || ['ANTHROPIC_API_KEY', 'apiKeyHelper'].includes(apiKeySource))
    },
    // Its own sign-in, in a window the person sees. Plain "claude" asks for a theme and an account type first.
    signIn: ['auth', 'login'],
  },
}

// The programs in Settings → Connections. An empty list hides Claude Code everywhere.
const builtIn = [claude]

// The PATH of an app opened from Finder or the Start menu is short, and it is not updated
// when a program is installed later. So look again each time, in the usual folders too.
// ~/.claude/local is the old place of Claude Code, known to the shell only by an alias. Its installer deletes that folder.
export async function findProgram({ command, windows }, env, platform = process.platform) {
  const win = platform === 'win32', home = env.HOME || homedir()
  const dirs = [...(env.PATH || env.Path || '').split(win ? ';' : delimiter),
    ...(win ? windows?.(env) || [] : [join(home, '.local/bin'), '/opt/homebrew/bin', '/usr/local/bin', join(home, '.npm-global/bin'), join(home, '.claude/local')])]
  for (const dir of dirs) {
    if (!dir) continue
    const file = join(dir, command + (win ? '.exe' : ''))
    if (await access(file).then(() => true, () => false) && !await isRefused(file)) return file
  }
  // Before it was a program of its own, Claude Code was a script for Node in the same npm package.
  if (win) for (const dir of windows?.(env) || [])
    if (dir?.includes('node_modules') && await access(join(dir, '../package.json')).then(() => true, () => false)) throw failure('OUTDATED')
  throw failure('NOT_INSTALLED')
}

function launch(command, args, { env, cwd, input = '', wait }) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, env, shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
    const out = [], errors = []
    let bytes = 0, settled = false
    const finish = (error, value) => { if (settled) return; settled = true; clearTimeout(timer); error ? reject(error) : resolve(value) }
    const stop = code => { child.kill(); finish(failure(code)) }
    const timer = setTimeout(() => stop('TIMEOUT'), wait)
    const collect = list => chunk => { bytes += chunk.length; if (bytes > limit) stop('FAILED'); else list.push(chunk) }
    child.on('error', error => finish(failure(error.code === 'ENOENT' ? 'NOT_INSTALLED' : 'FAILED')))
    child.stdout.on('data', collect(out))
    child.stderr.on('data', collect(errors))
    child.stdin.on('error', () => {})
    child.on('close', code => finish(null, { code, out: Buffer.concat(out).toString('utf8'), err: Buffer.concat(errors).toString('utf8') }))
    child.stdin.end(input)
  })
}

const quoted = text => "'" + text.replaceAll("'", "'\\''") + "'"

// The settings of Mogup itself can hold keys. A key or a cloud of Claude Code would turn the sign-in away
// from the subscription, and the requests of Mogup do not get these variables either.
const withheld = '^(MOGUP|MOCKK|OPENAI|ANTHROPIC|CLAUDE_CODE_(OAUTH|USE|API_KEY|PROVIDER))_'

// The start time tells the process from a later one with the same number.
const started = pid => new Promise(done => execFile('ps', ['-o', 'lstart=', '-p', pid], { env: { PATH: '/usr/bin:/bin', LC_ALL: 'C', TZ: 'UTC' } }, (error, out) => done(error ? '' : out.trim())))

// Stops only the program that the script below has become. Its window belongs to the person and stays.
async function stopScript(script) {
  // Without the folder a script that has not started yet ends before the program.
  const folder = dirname(script) + '-closed'
  await rename(dirname(script), folder)
  const [, pid, start] = /^(\d+) (.+)/.exec(await readFile(join(folder, 'process'), 'utf8').catch(() => '')) || []
  if (pid && await started(pid) === start.trim()) try { process.kill(Number(pid)) } catch {}
  await rm(folder, { recursive: true, force: true })
}

// Open the program in an ordinary terminal window, as the person would. The result ends the wait for it:
// with true it also stops the program, if it still runs.
export async function openTerminal([file, ...words], env, start = spawn, platform = process.platform) {
  let command, args, script, options = {}
  if (platform === 'win32') {
    command = env.ComSpec || 'cmd.exe'
    args = ['/d', '/s', '/c', '"' + ['start ""', '"' + file + '"', ...words].join(' ') + '"']
    options = { windowsVerbatimArguments: true, windowsHide: true }
  } else {
    script = join(await mkdtemp(join(tmpdir(), 'mogup-open-')), 'open.command')
    await writeFile(script, '#!/bin/sh\necho "$$ $(LC_ALL=C TZ=UTC ps -o lstart= -p $$)" > "$(dirname "$0")/process" || exit\ncd\n' +
      // The window has the variables from the shell profile of the person.
      "unset $(env | grep -oE '" + withheld + "[A-Za-z0-9_]+')\n" +
      (env.CLAUDE_CONFIG_DIR ? 'export CLAUDE_CONFIG_DIR=' + quoted(env.CLAUDE_CONFIG_DIR) + '\n' : '') +
      // A proxy from that profile goes first.
      (env.HTTPS_PROXY ? '[ -n "$HTTPS_PROXY$https_proxy$HTTP_PROXY$http_proxy" ] || export HTTPS_PROXY=' + quoted(env.HTTPS_PROXY) + '\n' : '') +
      'exec ' + [quoted(file), ...words].join(' ') + '\n', { mode: 0o700 })
    if (platform === 'darwin') {
      command = '/usr/bin/open'
      args = [script]
    } else {
      command = 'x-terminal-emulator'
      // The folder for temporary files may forbid running programs from it.
      args = ['-e', '/bin/sh', script]
      options = { detached: true }
    }
  }
  const secret = RegExp(withheld, 'i')
  const plain = Object.fromEntries(Object.entries(env).filter(([key]) => !secret.test(key)))
  let child
  const from = Date.now()
  await new Promise((resolve, reject) => {
    child = start(command, args, { cwd: env.HOME || homedir(), env: plain, stdio: 'ignore', ...options })
    child.on('error', () => reject(failure('FAILED')))
    // A terminal on Linux runs until its window is closed.
    if (options.detached) child.on('spawn', () => { child.unref(); resolve() })
    else child.on('close', code => code ? reject(failure('FAILED')) : resolve())
  })
  const to = Date.now()
  return async stop => {
    if (!script) await (stop && stopOpened(plain, child.pid, from, to))
    else await (stop ? stopScript(script) : rm(dirname(script), { recursive: true, force: true }))
  }
}

// proxy: the variables of the system proxy. An app opened from Finder or the Start menu has none of its own.
export function sceneCLIs(env = process.env, { wait = timeout, statusWait = statusTimeout, recheck = 5000, start, proxy = async () => ({}) } = {}) {
  let custom = []
  if (env.MOGUP_CLI_PROFILES) {
    try { custom = JSON.parse(env.MOGUP_CLI_PROFILES) } catch { throw Error('MOGUP_CLI_PROFILES must be a JSON array') }
    if (!Array.isArray(custom)) throw Error('MOGUP_CLI_PROFILES must be a JSON array')
  }
  const ids = new Set()
  return [...builtIn, ...custom].map((p) => {
    if (!p || !validId.test(p.id) || ids.has(p.id) || typeof p.name !== 'string' || !p.name || typeof p.command !== 'string' || !p.command || !Array.isArray(p.args) || p.args.some(a => typeof a !== 'string') || !Array.isArray(p.models) || !p.models.length || p.models.some(m => typeof m !== 'string' || !/^[a-z0-9][a-z0-9._:/@+-]{0,159}$/i.test(m))) throw Error('Invalid or duplicate CLI profile')
    ids.add(p.id)
    // Only the program listed in this file has an account or gets more than the common variables.
    const own = p === claude
    const cleanEnv = { HOME: env.HOME || homedir(), USERPROFILE: env.USERPROFILE, PATH: env.PATH || env.Path, SystemRoot: env.SystemRoot, WINDIR: env.WINDIR, TEMP: env.TEMP, TMP: env.TMP, TMPDIR: env.TMPDIR, LANG: env.LANG,
      ...(own ? Object.fromEntries(p.keeps.map(key => [key, env[key]])) : {}) }
    for (const key of Object.keys(cleanEnv)) if (cleanEnv[key] == null) delete cleanEnv[key]
    const find = () => findProgram(p, env)
    // Asked each time: the person can change the network while Mogup is open.
    const systemProxy = async () => own && !proxies.some(key => env[key]) ? proxy() : {}
    const online = async () => ({ ...cleanEnv, ...await systemProxy() })
    // Every start of Claude Code goes through here. Nothing but --version runs until the version is known to be new enough.
    const program = async () => {
      if (!own) return p.command
      const file = await find()
      const { code, out } = await launch(file, ['--version'], { env: cleanEnv, cwd: tmpdir(), wait: statusWait })
      // No clear answer does not mean an old version.
      const version = code === 0 && p.version.exec(out)
      if (!version) throw failure('FAILED')
      if (!atLeast(version, p.minimum)) throw failure('OUTDATED')
      return file
    }
    const status = async read => read(await launch(await program(), p.account.status, { env: await online(), cwd: tmpdir(), wait: statusWait }))
    return { id: own ? p.id : 'cli-' + p.id, name: p.name, models: [...p.models], async ask(model, messages) {
      if (!p.models.includes(model)) throw Error('Unsupported CLI model')
      const input = JSON.stringify(messages)
      if (typeof input !== 'string' || Buffer.byteLength(input) > limit) throw Error('CLI input is too large or invalid')
      const cwd = await mkdtemp(join(tmpdir(), 'mogup-scene-'))
      try {
        const { code, out, err } = await launch(await program(), p.args.map(a => a.replaceAll('{model}', model)), { env: await online(), cwd, input, wait })
        if (code === 0) return out
        // Claude Code says it on stdout and exits with 1.
        const reason = reasons.find(([, words]) => words.test(out + err))?.[0] || 'FAILED'
        if (reason === 'LIMIT') throw Object.assign(failure(reason), { until: resetTime(out + err) })
        throw failure(own && reason === 'LOGIN' && await status(p.account.fixed).catch(() => false) ? 'TOKEN' : reason)
      } finally { await rm(cwd, { recursive: true, force: true }) }
    }, ...(own ? {
      // How often to look whether the person has signed in.
      recheck,
      // 'unavailable', 'outdated', 'signedOut', 'ready' or 'error'.
      async state() {
        try { return await status(p.account.ready) ? 'ready' : 'signedOut' }
        catch (error) { return { NOT_INSTALLED: 'unavailable', OUTDATED: 'outdated' }[error.code] || 'error' }
      },
      async open(signal) {
        const file = await program(), network = await systemProxy()
        signal?.throwIfAborted()
        return openTerminal([file, ...p.account.signIn], { ...env, ...network }, start)
      },
      install: installer(p.id, find),
    } : {}) }
  })
}
