import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { access, lstat, mkdir, mkdtemp, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { Agent, get } from 'node:https'
import { homedir, tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { resolveCodexExecutable } from './codex.mjs'

// The official installers of the programs Mogup connects to. Each is downloaded from its publisher
// when the person presses Install, and is never stored in Mogup. Without its line the button is gone
// and the tab links to the instructions of the publisher.
const installers = {
  gpt: {
    url: windows => 'https://chatgpt.com/codex/install.' + (windows ? 'ps1' : 'sh'),
    hosts: /^(?:chatgpt\.com|(?:[a-z0-9-]+\.)*openai\.com)$/,
    shell: '/bin/sh',
    env: { CODEX_NON_INTERACTIVE: '1' },
    // The installer itself compares the SHA-256 of the program with the release data of OpenAI.
    find: resolveCodexExecutable,
  },
  claude: {
    url: windows => 'https://claude.ai/install.' + (windows ? 'ps1' : 'sh'),
    hosts: /^(?:[a-z0-9-]+\.)*(?:claude\.ai|claude\.com|anthropic\.com)$/,
    shell: '/bin/bash',
    // Where the installer puts the command: https://code.claude.com/docs/en/troubleshoot-install
    place: (env, windows) => windows ? join(env.USERPROFILE || homedir(), '.local/bin/claude.exe') : join(env.HOME || homedir(), '.local/bin/claude'),
    // Before Mogup runs the program for the first time.
    verify: signedByAnthropic,
  },
}

const sizeLimit = 2 * 1024 * 1024
// Our own code for each failure. The output of an installer is never passed on.
const failure = code => Object.assign(Error('Install failure: ' + code), { code })

// fetch does not see the proxy of the person.
const through = env => (url, { signal }) => new Promise((resolve, reject) =>
  get(url, { signal, agent: new Agent({ proxyEnv: env }) }, reply => {
    const ok = reply.statusCode === 200
    if (!ok) reply.resume()
    resolve({ status: reply.statusCode, ok, headers: new Headers({ location: reply.headers.location || '' }), body: reply })
  }).on('error', reject))

// Every step of a redirect has to stay on https and with the publisher.
export async function downloadInstaller(url, hosts, signal, request) {
  for (let step = 0; step < 6; step++) {
    const { protocol, hostname, port } = new URL(url)
    if (protocol !== 'https:' || port || !hosts.test(hostname)) throw failure('SOURCE')
    let reply
    try { reply = await request(url, { redirect: 'manual', signal: AbortSignal.any([signal, AbortSignal.timeout(60000)]) }) }
    catch { throw failure('NETWORK') }
    if (reply.status >= 300 && reply.status < 400 && reply.headers.get('location')) {
      url = new URL(reply.headers.get('location'), url).href
      continue
    }
    if (!reply.ok) throw failure('NETWORK')
    const chunks = []
    let size = 0
    try {
      for await (const chunk of reply.body) {
        size += chunk.length
        if (size > sizeLimit) break
        chunks.push(chunk)
      }
    } catch { throw failure('NETWORK') }
    if (size > sizeLimit) throw failure('SOURCE')
    const script = Buffer.concat(chunks)
    // A page instead of the installer: a network sign-in or a country without the service.
    if (!size || /^\s*</.test(script.subarray(0, 200).toString())) throw failure('NETWORK')
    return script
  }
  throw failure('SOURCE')
}

// Only what an installer needs. The settings of Mogup can hold keys.
const proxy = ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy', 'NO_PROXY', 'no_proxy']
function plainEnv(env, extra, windows) {
  const names = windows
    ? [...proxy, 'OS', 'USERNAME', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'ProgramData', 'ProgramFiles', 'SystemRoot', 'SystemDrive', 'WINDIR', 'ComSpec', 'PATHEXT', 'TEMP', 'TMP', 'PROCESSOR_ARCHITECTURE', 'PROCESSOR_ARCHITEW6432']
    : [...proxy, 'USER', 'SHELL', 'TMPDIR']
  const root = env.SystemRoot || 'C:\\Windows'
  return {
    ...Object.fromEntries(names.filter(name => env[name]).map(name => [name, env[name]])),
    ...(windows ? { Path: [root + '\\System32', root, root + '\\System32\\WindowsPowerShell\\v1.0'].join(';') }
      : { HOME: env.HOME || homedir(), PATH: '/usr/bin:/bin:/usr/sbin:/sbin', LANG: 'en_US.UTF-8' }),
    ...extra,
  }
}

const reason = output =>
  /checksum did not match|digest mismatch/i.test(output) ? 'SIGNATURE' :
  /permission denied|operation not permitted|read-only file system|access to the path .* is denied|UnauthorizedAccess/i.test(output) ? 'RIGHTS' :
  /no space left|not enough space/i.test(output) ? 'SPACE' :
  /curl: \(|could not resolve|could not fetch|failed to (?:resolve|download)|unable to connect|remote name|timed? ?out|connection (?:was )?(?:closed|reset)/i.test(output) ? 'NETWORK' : 'FAILED'

// Only the modules of Windows itself. Looking through all the others is slow, and one of them could stand in for a command.
const ownModules = '$env:PSModulePath = "$PSHOME\\Modules"\n'
// Windows uses the number of a program that is gone again. A program that is still open can name an earlier owner of the number
// as its parent, and a newer one a later owner. Only what was made while the installer ran is its own. Without a start, nothing is.
const childrenOf = kill => ownModules + `Get-CimInstance Win32_Process -Filter "ParentProcessId = $env:PARENT_PID" |
  Where-Object { $made = ([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds(); $env:PARENT_START -and $made -ge $env:PARENT_START -and $made -le $env:PARENT_END } |
  ForEach-Object { taskkill.exe ${kill} /PID $_.ProcessId }`
export const orphans = childrenOf('/T /F')
// Without /T: the browser that a sign-in has opened stays.
export const opened = childrenOf('/F')
const stopChildren = (script, env, pid, start, end) => new Promise(done => spawn(powershell(env), ['-NoProfile', '-NonInteractive', '-Command', script],
  { env: { ...env, PARENT_PID: String(pid), PARENT_START: String(start), PARENT_END: String(end) }, windowsHide: true, stdio: 'ignore', timeout: 20000 }).on('error', done).on('close', done))
// The program that a short-lived parent has started in a window of its own.
export const stopOpened = (env, pid, start, end) => stopChildren(opened, env, pid, start, end)

// The installer starts other programs, so stop all of them, also when Mogup quits.
function run(command, args, { env, cwd, signal, wait, windows, started = {} }) {
  return new Promise((resolve, reject) => {
    const start = Date.now()
    const child = spawn(command, args, { env, cwd, detached: !windows, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    let output = '', stopped, force, exited, swept
    const kill = name => {
      if (!child.pid) return
      if (!windows) try { process.kill(-child.pid, name) } catch {}
      else if (!exited) spawnSync(join(env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'), ['/T', '/F', '/PID', String(child.pid)], { windowsHide: true })
      // taskkill finds nothing below a program that is gone, but its children still name it as their parent.
      else swept ||= stopChildren(orphans, env, child.pid, start, exited)
    }
    started.end = () => { kill('SIGKILL'); return swept }
    const stop = code => {
      if (stopped) return
      stopped = code
      kill('SIGTERM')
      force = setTimeout(() => kill('SIGKILL'), 3000)
    }
    const cancel = () => stop('CANCELLED'), quit = () => kill('SIGKILL')
    const timer = setTimeout(() => stop('TIMEOUT'), wait)
    const finish = (error, value) => {
      clearTimeout(timer)
      clearTimeout(force)
      signal.removeEventListener('abort', cancel)
      process.off('exit', quit)
      error ? reject(error) : resolve(value)
    }
    signal.addEventListener('abort', cancel)
    process.once('exit', quit)
    for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { output = (output + chunk).slice(-65536) })
    child.on('error', () => finish(failure('FAILED')))
    // What a failed or stopped installer has started may not go on without it.
    child.on('exit', code => { exited = Date.now(); if (stopped || code !== 0) kill('SIGKILL') })
    child.on('close', async code => {
      await swept
      stopped ? finish(failure(stopped)) : code !== 0 ? finish(failure(reason(output))) : finish(null, output)
    })
    if (signal.aborted) cancel()
  })
}

// https://code.claude.com/docs/en/setup#binary-integrity-and-code-signing
const releases = 'https://downloads.claude.ai/claude-code-releases/'
const releaseKey = { url: 'https://downloads.claude.ai/keys/claude-code.asc', fingerprint: '31DDDE24DDFAB679F42D7BD2BAA929FF1A7ECACE' }
const appleTeam = 'Q6L2SF6YDW'
const windowsCheck = ownModules + `$s = Get-AuthenticodeSignature -LiteralPath $env:PROGRAM_FILE
if ($s.Status -eq 'Valid' -and $s.SignerCertificate.GetNameInfo('SimpleName', $false) -ceq 'Anthropic, PBC') { exit 0 }
exit 1`

export async function signedByAnthropic(file, { platform, env, cwd, signal, load, start = run, key = releaseKey }) {
  const check = (command, args, extra) => start(command, args, { env: { ...env, ...extra }, cwd, signal, wait: 120000, windows: platform === 'win32' })
  if (platform === 'darwin') {
    await check('/usr/bin/codesign', ['--verify', '-R=anchor apple generic and certificate leaf[subject.OU] = "' + appleTeam + '"', file])
    await check('/usr/bin/codesign', ['--verify', '-R=notarized', '--check-notarization', file])
  } else if (platform === 'win32') {
    await check(powershell(env), ['-NoProfile', '-NonInteractive', '-Command', windowsCheck], { PROGRAM_FILE: file })
  } else {
    // On Linux the program has no signature of its own, only the list of checksums of its release.
    const program = await realpath(file), version = basename(program)
    if (!/^\d+\.\d+\.\d+$/.test(version)) throw failure('SIGNATURE')
    const home = join(cwd, 'gpg'), list = join(cwd, 'manifest.json')
    await mkdir(home, { mode: 0o700 })
    const [asc, manifest, signature] = await Promise.all([key.url, releases + version + '/manifest.json', releases + version + '/manifest.json.sig'].map(load))
    await Promise.all([writeFile(join(cwd, 'key.asc'), asc), writeFile(list, manifest), writeFile(list + '.sig', signature)])
    const gpg = (...args) => check('gpg', ['--homedir', home, '--batch', '--no-autostart', '--status-fd', '1', ...args])
    await gpg('--import', join(cwd, 'key.asc'))
    // The last field is the fingerprint of the main key.
    const status = await gpg('--verify', list + '.sig', list)
    if (!status.split('\n').some(line => line.startsWith('[GNUPG:] VALIDSIG ') && line.trim().endsWith(' ' + key.fingerprint))) throw failure('SIGNATURE')
    const hash = createHash('sha256')
    for await (const chunk of createReadStream(program)) hash.update(chunk)
    const sum = hash.digest('hex')
    if (!Object.entries(JSON.parse(manifest).platforms).some(([name, { checksum }]) => name.startsWith('linux-') && checksum === sum)) throw failure('SIGNATURE')
  }
}

const powershell = env => join(env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')

// Files that were not confirmed and could not be deleted. Mogup does not run them. What the person puts there later is another file.
const refused = new Set()
const identity = file => lstat(file).then(({ dev, ino, size, mtimeMs }) => [dev, ino, size, mtimeMs].join(), () => '')
// A file that is gone has no identity. Keeping '' would refuse every program that is not there.
export const refuse = async file => { const id = await identity(file); if (id) refused.add(id) }
export const isRefused = async file => refused.has(await identity(file))

// Windows does not delete a program that runs or has just been stopped, but it can move one that runs.
async function discard(command, cwd) {
  for (let i = 0; i < 20; i++) {
    if (await rm(command, { force: true }).then(() => true, () => false)) return
    if (await rename(command, join(cwd, 'unchecked')).then(() => true, () => false)) return
    await sleep(250)
  }
  await refuse(command)
  throw failure('LEFT')
}

export async function install({ url, hosts, shell, env: extra, find, place, verify }, { signal = new AbortController().signal, env = process.env, platform = process.platform, wait = 15 * 60000, request = through(env) } = {}) {
  // An old one that Mogup cannot use counts too: the installer would delete it.
  const found = () => find().then(file => file || true, error => error.code === 'OUTDATED')
  // A program that is already here is never replaced or updated.
  if (await found()) return
  const windows = platform === 'win32'
  const cancelled = () => { if (signal.aborted) throw failure('CANCELLED') }
  const plain = plainEnv(env, extra, windows)
  // Only this file is checked and, when the check fails, deleted. Any other program belongs to the person.
  const command = place?.(env, windows)
  const cwd = await mkdtemp(join(tmpdir(), 'mogup-install-'))
  try {
    // Without gpg the check on Linux cannot pass, so do not install.
    if (verify && platform === 'linux') await run('gpg', ['--version'], { env: plain, cwd, signal, wait: 10000, windows }).catch(() => { cancelled(); throw failure('GPG') })
    const script = await downloadInstaller(url(windows), hosts, signal, request).catch(error => { cancelled(); throw error })
    cancelled()
    const file = join(cwd, windows ? 'install.ps1' : 'install.sh')
    await writeFile(file, script, { mode: 0o600 })
    const [program, args] = windows
      ? [powershell(env), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file]]
      : [shell, [file]]
    // The person may have installed it during the download.
    if (await found()) return
    // A broken link counts too, and a place that cannot be read. What is there now is not ours to delete, and the installer would replace it.
    if (command && await lstat(command).then(() => true, error => error.code !== 'ENOENT')) throw failure(await isRefused(command) ? 'LEFT' : 'FAILED')
    const started = {}
    try {
      await run(program, args, { env: plain, cwd, signal, wait, windows, started })
      if (!(command ? await access(command).then(() => true, () => false) : await found())) throw failure('FAILED')
      await verify?.(command, { platform, env: plain, cwd, signal, load: from => downloadInstaller(from, hosts, signal, request) })
        .catch(error => { throw ['NETWORK', 'TIMEOUT', 'CANCELLED'].includes(error.code) ? error : failure('SIGNATURE') })
    } catch (error) {
      // The installer may have left the program running.
      await started.end?.()
      // Nothing was there before the installer. Without its command Mogup never runs the program unchecked.
      if (command) await discard(command, cwd)
      throw error
    }
  } finally { await rm(cwd, { recursive: true, force: true }).catch(() => {}) }
}

// Undefined when Mogup has no installer for the service.
export const installer = (service, find = installers[service]?.find) => installers[service] && (options => install({ ...installers[service], find }, options))
