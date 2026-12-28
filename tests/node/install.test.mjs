import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { access, mkdir, mkdtemp, readFile, readlink, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { downloadInstaller, install, installer, isRefused, refuse, signedByAnthropic } from '../../server/install.mjs'
import { findProgram } from '../../server/scene-cli.mjs'
import { studioServer } from '../../server.mjs'

const posix = { skip: process.platform === 'win32' && 'the stand-in is a shell script' }
const hosts = /^(?:[a-z]+\.)?good\.com$/
const signal = new AbortController().signal
const exists = file => access(file).then(() => true, () => false)
const code = work => work.then(() => 'none', error => { assert.doesNotMatch(error.message, /secret/); return error.code })

// A stand-in for the installer of a publisher. It installs into a home of its own.
async function publisher(t, script) {
  const home = await mkdtemp(join(tmpdir(), 'mogup-home-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  const from = []
  const program = { url: () => 'https://good.com/install.sh', hosts, shell: '/bin/sh', env: { QUIET: '1' }, find: () => access(join(home, 'program')) }
  return { home, from, run: options => install(program, { env: { HOME: home, SHELL: '/bin/zsh', OPENAI_API_KEY: 'secret', MOGUP_AGENT_TOKEN: 'secret' },
    request: async url => { from.push(url); return new Response(script) }, ...options }) }
}

test('downloads an installer only over https from its publisher', async () => {
  const get = (replies, url = 'https://good.com/a') => {
    const seen = []
    return code(downloadInstaller(url, hosts, signal, async (at, options) => {
      assert.equal(options.redirect, 'manual')
      seen.push(at)
      const next = replies[seen.length - 1]
      return next.startsWith('http') || next.startsWith('/') ? new Response(null, { status: 302, headers: { location: next } }) : new Response(next)
    })).then(result => [result, seen.length])
  }
  assert.deepEqual(await get(['/b', 'https://cdn.good.com/c', '#!/bin/sh']), ['none', 3])
  assert.deepEqual(await get(['https://evil.com/c']), ['SOURCE', 1])
  assert.deepEqual(await get(['http://good.com/c']), ['SOURCE', 1])
  assert.deepEqual(await get(['https://good.com.evil.com/c']), ['SOURCE', 1])
  assert.deepEqual(await get(Array(9).fill('/again')), ['SOURCE', 6])
  assert.deepEqual(await get(['<!doctype html><p>Not in your country']), ['NETWORK', 1])
  assert.deepEqual(await get(['x'.repeat(3e6)]), ['SOURCE', 1])
  assert.equal(await code(downloadInstaller('https://good.com/a', hosts, signal, async () => { throw Error('secret') })), 'NETWORK')
  assert.equal(await code(downloadInstaller('https://good.com/a', hosts, signal, async () => new Response('', { status: 403 }))), 'NETWORK')
})

test('installs with a plain environment and leaves nothing behind', posix, async t => {
  const { home, from, run } = await publisher(t, 'env > "$HOME/env"; pwd > "$HOME/cwd"; touch "$HOME/program"')
  await run()
  const env = await readFile(join(home, 'env'), 'utf8')
  assert.match(env, /^QUIET=1$/m)
  assert.match(env, /^SHELL=\/bin\/zsh$/m)
  assert.doesNotMatch(env, /secret|OPENAI|MOGUP/)
  assert.equal(await exists((await readFile(join(home, 'cwd'), 'utf8')).trim()), false)
  await run()
  assert.equal(from.length, 1, 'a program that is already here is not installed again')
})

test('tells the reasons of a failure apart', posix, async t => {
  const failing = async script => code((await publisher(t, script)).run())
  assert.equal(await failing('echo "curl: (6) Could not resolve host secret" >&2; exit 1'), 'NETWORK')
  assert.equal(await failing('echo "mkdir: /secret: Permission denied" >&2; exit 1'), 'RIGHTS')
  assert.equal(await failing('echo "Downloaded Codex archive checksum did not match expected digest." >&2; exit 1'), 'SIGNATURE')
  assert.equal(await failing('echo "No space left on device" >&2; exit 1'), 'SPACE')
  assert.equal(await failing('exit 3'), 'FAILED')
  assert.equal(await failing('exit 0'), 'FAILED', 'the installer finished, but there is no program')
})

test('cancel and the time limit stop everything the installer started', posix, async t => {
  // The child process of the installer would make the program after the installer itself is gone.
  const script = '(sleep 1; touch "$HOME/program") & touch "$HOME/started"; wait'
  const one = await publisher(t, script), stop = new AbortController()
  const work = code(one.run({ signal: stop.signal }))
  for (let i = 0; i < 100 && !await exists(join(one.home, 'started')); i++) await sleep(10)
  stop.abort()
  assert.equal(await work, 'CANCELLED')
  const two = await publisher(t, script)
  assert.equal(await code(two.run({ wait: 200 })), 'TIMEOUT')
  await sleep(1200)
  assert.equal(await exists(join(one.home, 'program')), false)
  assert.equal(await exists(join(two.home, 'program')), false)
})

// A home of its own with a stand-in for the installer of Claude Code. Mogup looks for the program as in the real app.
const official = 'mkdir -p "$HOME/.local/bin"; echo new > "$HOME/.local/bin/claude"'
async function claudeHome(t) {
  const home = await mkdtemp(join(tmpdir(), 'mogup-home-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  const env = { HOME: home, PATH: join(home, 'npm') }, seen = [], from = []
  await mkdir(env.PATH)
  const find = () => findProgram({ command: 'claude' }, env, 'darwin')
  return { home, seen, from, find, command: join(home, '.local/bin/claude'), npm: join(env.PATH, 'claude'),
    go: (error, script = official, options) => code(install({
      url: () => 'https://good.com/install.sh', hosts, shell: '/bin/sh', find, place: () => join(home, '.local/bin/claude'),
      verify: async (program, { load }) => { seen.push(program); await load('https://good.com/key'); if (error) throw error },
    }, { env, platform: 'darwin', request: async url => { from.push(url); return new Response(script) }, ...options })) }
}
const realClaude = ['/opt/homebrew/bin/claude', '/usr/local/bin/claude'].some(existsSync)
const noClaude = { skip: posix.skip || realClaude && 'Claude Code is installed for the whole computer' }

test('only a file that is there can be refused', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'mogup-refused-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'claude')
  await refuse(file)
  assert.equal(await isRefused(file), false, 'gone before it was refused')
  assert.equal(await isRefused(join(dir, 'other')), false)
  await writeFile(file, 'one')
  assert.equal(await isRefused(file), false, 'a new file of the person')
  await refuse(file)
  assert.equal(await isRefused(file), true)
  await rm(file)
  assert.equal(await isRefused(file), false)
})

test('a program that is not genuine loses its command before anything runs it', noClaude, async t => {
  const { command, seen, go } = await claudeHome(t)
  assert.equal(await go(Error('secret')), 'SIGNATURE')
  assert.equal(await exists(command), false)
  assert.equal(await go(Object.assign(Error('no network'), { code: 'NETWORK' })), 'NETWORK')
  assert.equal(await exists(command), false)
  // The installer made the command and then failed: nothing has checked it.
  assert.equal(await go(null, official + '; exit 1'), 'FAILED')
  assert.equal(await exists(command), false)
  // What it left running stops too, also when only the check fails.
  const { home, ...late } = await claudeHome(t)
  assert.equal(await late.go(Error('secret'), official + '; (sleep 1; touch "$HOME/late") >/dev/null 2>&1 &'), 'SIGNATURE')
  await sleep(1200)
  assert.equal(await exists(join(home, 'late')), false)
  assert.equal(await go(null, official + '; sleep 60', { wait: 300 }), 'TIMEOUT')
  assert.equal(await exists(command), false)
  assert.equal(await go(), 'none')
  assert.equal(await exists(command), true)
  assert.deepEqual(seen, [command, command, command])
})

test('a program the person installed in the meantime is not checked, deleted or replaced', noClaude, async t => {
  const during = await claudeHome(t), script = 'echo own > "$HOME/npm/claude"; ' + official
  assert.equal(await during.go(Error('secret'), script), 'SIGNATURE')
  assert.deepEqual(during.seen, [during.command], 'the new program is checked, not the first one found')
  assert.equal(await exists(during.command), false)
  assert.equal(await readFile(during.npm, 'utf8'), 'own\n')
  assert.equal(await during.find(), during.npm, 'Mogup goes on with the program of the person')
  // The installer made nothing at its place: the other program does not stand for it.
  const other = await claudeHome(t)
  assert.equal(await other.go(null, 'echo own > "$HOME/npm/claude"'), 'FAILED')
  assert.deepEqual(other.seen, [])
  assert.equal(await exists(other.npm), true)
  // It appeared during the download, before the installer started.
  const before = await claudeHome(t)
  assert.equal(await before.go(null, undefined, { request: async () => { await writeFile(before.npm, 'own'); return new Response(official) } }), 'none')
  assert.equal(await exists(before.command), false)
})

test('what was at the place of the command stays, also a broken link', noClaude, async t => {
  const { home, command, seen, find, go } = await claudeHome(t)
  await mkdir(join(home, '.local/bin'), { recursive: true })
  await symlink(join(home, 'gone'), command)
  assert.equal(await go(null, 'touch "$HOME/ran"; ' + official), 'FAILED')
  assert.equal(await readlink(command), join(home, 'gone'))
  assert.equal(await exists(join(home, 'ran')), false, 'the installer did not run')
  await rm(command)
  await writeFile(command, 'own')
  assert.equal(await go(Error('secret')), 'none')
  assert.equal(await readFile(command, 'utf8'), 'own')
  assert.equal(await find(), command)
  assert.deepEqual(seen, [])
  // Only "there is no such file" means that the place is free.
  const closed = await claudeHome(t)
  await mkdir(join(closed.home, '.local'), { recursive: true })
  await writeFile(join(closed.home, '.local/bin'), 'own')
  assert.equal(await closed.go(null, 'touch "$HOME/ran"'), 'FAILED')
  assert.equal(await exists(join(closed.home, 'ran')), false, 'the installer did not run')
})

test('Claude Code in its old folder is found, so its installer does not run', noClaude, async t => {
  const { home, from, find, go } = await claudeHome(t), old = join(home, '.claude/local')
  await mkdir(join(old, 'node_modules/.bin'), { recursive: true })
  // The old installer left this script and only an alias in the shell.
  await writeFile(join(old, 'claude'), '#!/bin/bash\nexec "' + old + '/node_modules/.bin/claude" "$@"\n', { mode: 0o755 })
  await writeFile(join(old, 'node_modules/.bin/claude'), '#!/bin/sh\necho "old $1"\n', { mode: 0o755 })
  assert.equal(await go(), 'none')
  assert.deepEqual(from, [])
  assert.equal(spawnSync(await find(), ['works'], { env: { PATH: '/usr/bin:/bin' } }).stdout.toString(), 'old works\n')
})

test('Linux without gpg: nothing is downloaded', { skip: posix.skip || ['/usr/bin/gpg', '/bin/gpg'].some(existsSync) && 'gpg is installed' }, async t => {
  const { command, from, go } = await claudeHome(t)
  assert.equal(await go(null, official, { platform: 'linux' }), 'GPG')
  assert.deepEqual(from, [])
  assert.equal(await exists(command), false)
})

test('asks the system for the publisher of Claude Code', async () => {
  const calls = async (platform, fail) => {
    const seen = []
    const start = async (command, args, { env }) => { seen.push([command, args, env]); if (fail) throw Error('refused') }
    await signedByAnthropic('/a b/claude', { platform, env: { SystemRoot: 'C:\\Windows' }, cwd: tmpdir(), signal, start, load: assert.fail })
    return seen
  }
  const [signature, notarized] = await calls('darwin')
  assert.deepEqual([signature[0], notarized[0]], ['/usr/bin/codesign', '/usr/bin/codesign'])
  assert.match(signature[1].join(' '), /--verify .*Q6L2SF6YDW.* \/a b\/claude$/)
  assert.match(notarized[1].join(' '), /--verify -R=notarized --check-notarization \/a b\/claude$/)
  const [[command, args, env]] = await calls('win32')
  assert.match(command, /powershell\.exe$/)
  assert.match(args.at(-1), /Get-AuthenticodeSignature.*'Anthropic, PBC'/s)
  assert.equal(env.PROGRAM_FILE, '/a b/claude')
  for (const platform of ['darwin', 'win32']) await assert.rejects(calls(platform, true))
})

const noGpg = process.platform === 'win32' || spawnSync('gpg', ['--version']).error
test('checks the signed list of checksums on Linux', { skip: noGpg && 'needs gpg' }, async t => {
  const dir = await mkdtemp('/tmp/mogup-gpg-')
  t.after(() => { spawnSync('gpgconf', ['--homedir', dir, '--kill', 'all']); return rm(dir, { recursive: true, force: true }) })
  const gpg = (...args) => {
    const { status, stdout, stderr } = spawnSync('gpg', ['--homedir', dir, '--batch', '--passphrase', '', '--pinentry-mode', 'loopback', ...args])
    assert.equal(status, 0, String(stderr))
    return stdout
  }
  gpg('--quick-gen-key', 'Test', 'ed25519', 'sign', 'never')
  const fingerprint = /^fpr:+([0-9A-F]+):/m.exec(gpg('--with-colons', '--list-keys'))[1]
  const file = join(dir, '1.2.3'), command = join(dir, 'claude'), list = join(dir, 'list')
  await writeFile(file, 'program')
  await symlink(file, command)
  const checksum = createHash('sha256').update('program').digest('hex')
  await writeFile(list, JSON.stringify({ platforms: { 'linux-x64': { checksum } } }))
  gpg('--output', list + '.sig', '--detach-sign', list)
  const files = { key: gpg('--armor', '--export'), 'manifest.json': await readFile(list), 'manifest.json.sig': await readFile(list + '.sig') }
  const check = async (changed = {}, key = fingerprint) => {
    const cwd = await mkdtemp(join(dir, 'w'))
    return signedByAnthropic(command, { platform: 'linux', env: { PATH: process.env.PATH }, cwd, signal, key: { url: 'https://good.com/key', fingerprint: key },
      load: async url => ({ ...files, ...changed })[url.split('/').at(-1)] })
  }
  await check()
  await assert.rejects(check({}, 'A'.repeat(40)), { code: 'SIGNATURE' })
  await assert.rejects(check({ 'manifest.json': Buffer.from(files['manifest.json'] + ' ') }))
  await writeFile(file, 'another program')
  await assert.rejects(check(), { code: 'SIGNATURE' })
})

test('only known services have an installer', () => {
  assert.equal(typeof installer('gpt'), 'function')
  assert.equal(typeof installer('claude'), 'function')
  assert.equal(installer('other'), undefined)
})

test('the editor installs only on request, shows the state after a reload and can cancel', async t => {
  let runs = 0, end
  const auth = { state: 'unavailable', login: assert.fail, install: ({ signal }) => {
    runs++
    return new Promise((resolve, reject) => {
      end = { resolve, reject: code => reject(Object.assign(Error('secret'), { code })) }
      signal.addEventListener('abort', () => end.reject('CANCELLED'))
    })
  } }
  const server = studioServer({}, assert.fail, assert.fail, auth).listen(0, '127.0.0.1')
  await new Promise(done => server.once('listening', done))
  t.after(() => server.close())
  const origin = 'http://127.0.0.1:' + server.address().port
  const state = async () => {
    const { installers, accounts = {}, installError = {} } = await (await fetch(origin + '/agent')).json()
    assert.deepEqual(installers, ['gpt'])
    return accounts.gpt || installError.gpt
  }
  const post = (path, body = { service: 'gpt' }, from = origin) => fetch(origin + path, { method: 'POST', headers: { Origin: from, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  // The second press goes out after the first one is running.
  const press = async () => { const before = runs, work = post('/install'); while (runs === before) await sleep(5); return { work } }
  assert.equal(await state(), undefined)
  assert.equal((await post('/install', undefined, 'https://other.example')).status, 403)
  assert.equal((await post('/install', { service: 'other' })).status, 404)
  assert.equal(runs, 0)
  const first = await press(), second = post('/install')
  assert.equal(await state(), 'installing')
  await sleep(50)
  assert.equal((await post('/install/cancel')).status, 200)
  assert.deepEqual([(await first.work).status, (await second).status], [502, 502])
  assert.equal(runs, 1, 'a second press joins the first')
  assert.equal(await state(), undefined)
  for (const [code, text] of [['NETWORK', /network/], ['RIGHTS', /administrator/], ['SIGNATURE', /could not confirm/], ['GPG', /Install gpg/], ['other', /did not finish/]]) {
    const { work } = await press()
    end.reject(code)
    const { error } = await (await work).json()
    assert.match(error, text)
    assert.doesNotMatch(error, /secret/)
    assert.equal(await state(), error)
  }
  const { work } = await press()
  assert.equal(await state(), 'installing')
  end.resolve()
  assert.equal((await work).status, 200)
  assert.equal(await state(), undefined)
})
