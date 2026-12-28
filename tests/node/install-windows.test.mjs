import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { access, copyFile, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { install, opened, orphans, signedByAnthropic } from '../../server/install.mjs'
import { findProgram, openTerminal, sceneCLIs } from '../../server/scene-cli.mjs'

// The installation of Claude Code with the real search, PowerShell and check of the signature. Only the download is a stand-in.
const onWindows = { skip: process.platform !== 'win32' && 'needs Windows' }
const exists = file => access(file).then(() => true, () => false)
const put = async (file, text) => { await mkdir(dirname(file), { recursive: true }); await writeFile(file, text) }
const code = work => work.then(() => 'none', error => error.code)

// A real program that is not signed by Anthropic: Node itself.
const makeClaude = `$env:PSModulePath = "$PSHOME\\Modules"
$ErrorActionPreference = 'Stop'
$claude = "$env:USERPROFILE\\.local\\bin\\claude.exe"
New-Item -ItemType Directory -Force (Split-Path $claude) | Out-Null
Copy-Item '${process.execPath}' $claude
`
const runClaude = '& $claude "$env:USERPROFILE\\work.js"\n'
// Tells the test that the file is there, and fails when the test says so.
const failLater = `Set-Content "$env:USERPROFILE\\made" 1
while (-not (Test-Path "$env:USERPROFILE\\go")) { Start-Sleep -Milliseconds 100 }
exit 1`

async function newHome(t) {
  const home = await mkdtemp(join(tmpdir(), 'mogup-home-'))
  t.after(() => rm(home, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }))
  return home
}

async function windowsHome(t) {
  // A test that fails half-way does not leave its installer running.
  const end = new AbortController(), works = []
  t.after(() => { end.abort(); return Promise.all(works) })
  const home = await newHome(t)
  const { SystemRoot, TEMP, TMP, ComSpec, PATHEXT, ProgramFiles } = process.env
  const env = { SystemRoot, TEMP, TMP, ComSpec, PATHEXT, ProgramFiles, USERPROFILE: home, APPDATA: join(home, 'AppData/Roaming'), LOCALAPPDATA: join(home, 'AppData/Local'), Path: '', ANTHROPIC_API_KEY: 'secret' }
  // It starts one more program, and both leave their numbers.
  await writeFile(join(home, 'work.js'), `require('fs').appendFileSync(process.env.USERPROFILE + '/pids', process.pid + ' ')
if (!process.argv[2]) require('child_process').spawn(process.execPath, [__filename, 'child'], { stdio: 'inherit' })
setTimeout(() => {}, 120000)`)
  const from = [], claude = sceneCLIs(env)[0]
  const pids = async () => (await readFile(join(home, 'pids'), 'utf8').catch(() => '')).trim().split(' ').filter(Boolean).map(Number)
  const alive = pid => { try { return process.kill(pid, 0) } catch { return false } }
  return { home, env, from, command: join(home, '.local/bin/claude.exe'), state: () => claude.state(),
    until: async done => { for (let i = 0; i < 300 && !await done(); i++) await sleep(100); assert.ok(await done()) },
    working: async () => (await pids()).length === 2,
    left: async () => { const all = await pids(); assert.equal(all.length, 2); return all.filter(alive) },
    go: (script, { signal = end.signal, ...options } = {}) => {
      const work = code(claude.install({ env, request: async url => { from.push(url); return new Response(script) }, ...options, signal: AbortSignal.any([signal, end.signal]) }))
      works.push(work)
      return work
    } }
}

test('a Claude Code that is already on Windows is not replaced', onWindows, async t => {
  const { command, from, go } = await windowsHome(t)
  await put(command, 'own')
  assert.equal(await go(makeClaude), 'none')
  assert.equal(await readFile(command, 'utf8'), 'own')
  assert.deepEqual(from, [])
})

test('an old Claude Code on Windows has no .exe: it is outdated, and its installer does not run', async t => {
  // What npm leaves there of a version that was a script for Node.
  for (const place of ['.claude/local', 'AppData/Roaming/npm']) {
    const home = await newHome(t), folder = join(home, place, 'node_modules')
    const env = { SystemRoot: process.env.SystemRoot || '', USERPROFILE: home, APPDATA: join(home, 'AppData/Roaming') }
    const files = ['@anthropic-ai/claude-code/package.json', '@anthropic-ai/claude-code/cli.js', '.bin/claude.cmd'].map(file => join(folder, file))
    for (const file of files) await put(file, 'old')
    if (process.platform === 'win32') {
      const [claude] = sceneCLIs(env)
      assert.equal(await claude.state(), 'outdated')
      await claude.install({ env, request: assert.fail })
    } else {
      const find = () => findProgram({ command: 'claude', windows: () => [join(folder, '@anthropic-ai/claude-code/bin')] }, env, 'win32')
      await assert.rejects(find(), { code: 'OUTDATED' })
      await install({ find }, { env, platform: 'win32', request: assert.fail })
    }
    for (const file of files) assert.equal(await readFile(file, 'utf8'), 'old')
  }
})

test('a program of the person that appears on Windows in the meantime stays', onWindows, async t => {
  const during = await windowsHome(t), own = join(during.env.APPDATA, 'npm/node_modules/@anthropic-ai/claude-code/bin/claude.exe')
  await mkdir(dirname(own), { recursive: true })
  assert.equal(await during.go(makeClaude + "Set-Content -NoNewline -LiteralPath '" + own + "' -Value own"), 'SIGNATURE')
  assert.equal(await exists(during.command), false)
  assert.equal(await readFile(own, 'utf8'), 'own')
  assert.notEqual(await during.state(), 'unavailable', 'Mogup goes on with the program of the person')
  // During the download, before the installer starts.
  const before = await windowsHome(t)
  assert.equal(await before.go('', { request: async () => { await put(before.command, 'own'); return new Response(makeClaude) } }), 'none')
  assert.equal(await readFile(before.command, 'utf8'), 'own')
})

test('a program that is not genuine loses its command on Windows', onWindows, async t => {
  const { command, state, go } = await windowsHome(t)
  assert.equal(await go(makeClaude + 'if ($env:ANTHROPIC_API_KEY) { exit 5 }'), 'SIGNATURE')
  assert.equal(await exists(command), false)
  assert.equal(await state(), 'unavailable')
})

test('a failed installer on Windows leaves no command and nothing running', onWindows, async t => {
  // The installer is gone, what it started is not. With 0 it finished, and the check refuses the program.
  for (const [exit, reason] of [[1, 'FAILED'], [0, 'SIGNATURE']]) {
    const { command, working, left, go } = await windowsHome(t)
    assert.equal(await go(makeClaude + `Start-Process -WindowStyle Hidden $claude "$env:USERPROFILE\\work.js"
while (-not (Test-Path "$env:USERPROFILE\\pids") -or "$(Get-Content -Raw "$env:USERPROFILE\\pids")".Trim().Split(' ').Count -lt 2) { Start-Sleep -Milliseconds 100 }
exit ${exit}`), reason)
    assert.equal(await working(), true)
    assert.deepEqual(await left(), [])
    assert.equal(await exists(command), false)
  }
})

test('only what the installer has started is stopped after it, not a program that names the same parent', onWindows, async () => {
  // The real script of Mogup. Functions stand in for the two commands it calls: the list is made up, and nothing is stopped.
  const start = Date.now() - 60000, end = start + 30000, day = 24 * 60 * 60000
  const made = { 11: start - 3 * day, 12: start - 1, 13: start, 14: start + 5000, 15: end, 16: end + 1, 17: end + day }
  const list = Object.entries(made).map(([id, time]) => `[pscustomobject]@{ ProcessId = ${id}; CreationDate = [DateTimeOffset]::FromUnixTimeMilliseconds(${time}).LocalDateTime }`)
  const stand = `function Get-CimInstance($ClassName, $Filter) { "$ClassName $Filter" | Out-Host; ${list.join('; ')} }
function taskkill.exe { "stop $args" }
`
  const picked = async (extra, script = stand + orphans) => {
    const env = { SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP, PARENT_PID: '4242', PARENT_END: String(end), ...extra }
    const shell = spawn(join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command', script], { env, stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    for (const stream of [shell.stdout, shell.stderr]) stream.on('data', text => { out += text })
    await new Promise(done => shell.on('close', done))
    return out.trim().split(/\r?\n/)
  }
  const asked = 'Win32_Process ParentProcessId = 4242'
  assert.deepEqual(await picked({ PARENT_START: String(start) }), [asked, ...[13, 14, 15].map(id => 'stop /T /F /PID ' + id)])
  assert.deepEqual(await picked(), [asked], 'without a start nothing is stopped')
  // The sign-in in a window: the browser it has opened stays.
  assert.deepEqual(await picked({ PARENT_START: String(start) }, stand + opened), [asked, ...[13, 14, 15].map(id => 'stop /F /PID ' + id)])
})

test('Cancel of a sign-in on Windows stops the program in its window and no other', onWindows, async t => {
  const { home, env, command, until, working, left } = await windowsHome(t)
  await mkdir(dirname(command), { recursive: true })
  await copyFile(process.execPath, command)
  const work = [join(home, 'work.js'), 'child']
  const other = spawn(command, work, { env, stdio: 'ignore' })
  t.after(() => other.kill())
  const close = await openTerminal([command, ...work], env)
  await until(working)
  await close(true)
  await until(async () => (await left()).length === 1)
  assert.deepEqual(await left(), [other.pid])
  other.kill()
})

test('cancel and the time limit on Windows leave no command and nothing running', onWindows, async t => {
  const cancelled = await windowsHome(t), stop = new AbortController()
  const work = cancelled.go(makeClaude + runClaude, { signal: stop.signal })
  await cancelled.until(cancelled.working)
  stop.abort()
  assert.equal(await work, 'CANCELLED')
  assert.deepEqual(await cancelled.left(), [])
  assert.equal(await exists(cancelled.command), false)

  const late = await windowsHome(t)
  assert.equal(await late.go(makeClaude + runClaude, { wait: 12000 }), 'TIMEOUT')
  assert.deepEqual(await late.left(), [])
  assert.equal(await exists(late.command), false)
})

// Another program of the computer uses the new file. The test ends only what it has started itself.
async function use(t, { env, command }, program, args) {
  const end = new AbortController()
  const other = spawn(program, args, { env: { ...env, FILE: command }, signal: end.signal, stdio: ['ignore', 'pipe', 'inherit'] })
  const gone = new Promise(done => other.on('close', done))
  other.on('error', () => {})
  const release = () => { end.abort(); return gone }
  t.after(release)
  await new Promise(done => other.stdout.once('data', done))
  return release
}

test('a program that runs on Windows still loses its command', onWindows, async t => {
  const home = await windowsHome(t), work = home.go(makeClaude + failLater)
  await home.until(() => exists(join(home.home, 'made')))
  await use(t, home, home.command, ['-e', 'console.log(1); setTimeout(() => {}, 120000)'])
  await writeFile(join(home.home, 'go'), '')
  assert.equal(await work, 'FAILED')
  assert.equal(await exists(home.command), false)
})

test('a file that Windows does not let go is not run', onWindows, async t => {
  const home = await windowsHome(t), work = home.go(makeClaude + failLater)
  await home.until(() => exists(join(home.home, 'made')))
  const release = await use(t, home, join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-Command', "$f = [IO.File]::Open($env:FILE, 'Open', 'Read', 'Read'); 'held'; Start-Sleep 120"])
  await writeFile(join(home.home, 'go'), '')
  assert.equal(await work, 'LEFT')
  assert.equal(await exists(home.command), true)
  assert.equal(await home.state(), 'unavailable')
  const other = home.env.USERPROFILE.toUpperCase() + '\\.LOCAL\\BIN'
  assert.equal(await sceneCLIs({ ...home.env, Path: other })[0].state(), 'unavailable', 'also with its folder in PATH in other letters')
  assert.equal(await home.go(makeClaude), 'LEFT')
  await release()
  await rm(home.command)
  await writeFile(home.command, 'own')
  assert.notEqual(await home.state(), 'unavailable', 'another file at the same place is a program of the person')
})

test('the real Claude Code is installed on Windows', { skip: !process.env.MOGUP_REAL_CLAUDE && 'needs MOGUP_REAL_CLAUDE, the path of a claude.exe' }, async t => {
  // It is only copied and checked, not started.
  const { command, from, go } = await windowsHome(t), real = process.env.MOGUP_REAL_CLAUDE
  assert.equal(await go(makeClaude.replace(process.execPath, real)), 'none')
  assert.equal(from.length, 1)
  assert.equal((await stat(command)).size, (await stat(real)).size)
  const check = file => signedByAnthropic(file, { platform: 'win32', env: process.env, cwd: tmpdir(), signal: new AbortController().signal, load: assert.fail })
  await check(real)
  await assert.rejects(check(process.execPath))
})
