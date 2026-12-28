import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { chmodSync, existsSync, readFileSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { findProgram, openTerminal, sceneCLIs } from '../../server/scene-cli.mjs'
import { studioServer } from '../../server.mjs'
import { resetTime } from '../../server/codex.mjs'

const script = `let data=''; process.stdin.on('data', c => data += c); process.stdin.on('end', () => console.log(JSON.stringify({data, model: process.argv[1], env: process.env, cwd: process.cwd()})))`
const stubProfile = { id: 'stub', name: 'Stub', command: process.execPath, args: ['-e', script, '{model}'], models: ['small'] }
const env = { ...process.env, ANTHROPIC_API_KEY: 'secret', CLAUDE_CONFIG_DIR: '/settings', USER: 'person', MOGUP_CLI_PROFILES: JSON.stringify([stubProfile]) }

// A stand-in for Claude Code: signed in when its home has the file "signed-in".
const program = `#!${process.execPath}
const fs = require('node:fs'), args = process.argv.slice(2), signedIn = fs.existsSync(process.env.HOME + '/signed-in')
fs.appendFileSync(process.env.HOME + '/calls', JSON.stringify(args) + '\\n')
if (args[0] === '--version') {
  const says = fs.existsSync(process.env.HOME + '/version') ? fs.readFileSync(process.env.HOME + '/version', 'utf8') : '2.1.169 (Claude Code)'
  if (says === 'hangs') setTimeout(() => {}, 60000)
  else if (says.startsWith('late ')) setTimeout(() => console.log(says.slice(5)), 1500)
  else { console.log(says.replace('fails ', '')); process.exitCode = says.startsWith('fails') ? 1 : 0 }
} else if (fs.existsSync(process.env.HOME + '/slow')) setTimeout(() => {}, 60000)
else if (args[0] === 'auth') {
  if (fs.existsSync(process.env.HOME + '/broken')) { console.log('person@example.com is not JSON'); process.exit(1) }
  const authMethod = fs.existsSync(process.env.HOME + '/token') ? 'oauth_token' : 'claude.ai'
  console.log(JSON.stringify({ loggedIn: signedIn, authMethod, email: 'person@example.com' }))
  process.exitCode = signedIn ? 0 : 1
} else if (!signedIn) { console.log('Not logged in · Please run /login'); process.exitCode = 1 }
else if (fs.existsSync(process.env.HOME + '/revoked')) { console.log('Failed to authenticate: OAuth token revoked.'); process.exitCode = 1 }
else if (fs.existsSync(process.env.HOME + '/says')) { console.log(fs.readFileSync(process.env.HOME + '/says', 'utf8')); process.exitCode = 1 }
else if (fs.existsSync(process.env.HOME + '/broken')) { console.error('token-in-output'); process.exitCode = 1 }
else console.log(JSON.stringify(process.env))
`
async function person(t) {
  const home = await mkdtemp(join(tmpdir(), 'mogup-person-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  await mkdir(join(home, '.local/bin'), { recursive: true })
  return { home, install: () => writeFile(join(home, '.local/bin/claude'), program, { mode: 0o755 }),
    file: (name, text = '') => writeFile(join(home, name), text), gone: name => rm(join(home, name)),
    calls: async () => (await readFile(join(home, 'calls'), 'utf8')).trim().split('\n').map(JSON.parse) }
}
const posix = { skip: process.platform === 'win32' && 'the stand-in is a script with a shebang' }
const realClaude = ['/opt/homebrew/bin/claude', '/usr/local/bin/claude'].some(existsSync)

test('trusted profile receives messages and model without inherited secrets', async () => {
  const profiles = sceneCLIs(env)
  assert.deepEqual(profiles[0].models, ['opus', 'sonnet', 'haiku'])
  const stub = profiles[1]
  const result = JSON.parse(await stub.ask('small', [{ role: 'user', content: 'hello' }]))
  assert.deepEqual(JSON.parse(result.data), [{ role: 'user', content: 'hello' }])
  assert.equal(result.model, 'small')
  for (const key of ['ANTHROPIC_API_KEY', 'CLAUDE_CONFIG_DIR', 'USER', 'MOGUP_CLI_PROFILES']) assert.equal(result.env[key], undefined, key)
  assert.match(result.cwd, /mogup-scene-/)
  assert.equal(stub.state, undefined)
  await assert.rejects(stub.ask('other', []), /Unsupported/)
})

test('rejects invalid profiles and handles missing executable', async () => {
  assert.throws(() => sceneCLIs({ MOGUP_CLI_PROFILES: '{}' }), /array/)
  assert.throws(() => sceneCLIs({ MOGUP_CLI_PROFILES: '[{"id":"claude"}]' }), /Invalid/)
  const stub = sceneCLIs({ MOGUP_CLI_PROFILES: JSON.stringify([{ id: 'missing', name: 'Missing', command: '/definitely/missing', args: [], models: ['x'] }]) })[1]
  await assert.rejects(stub.ask('x', []), { code: 'NOT_INSTALLED' })
})

test('Claude Code gets its settings folder and user name, and nothing else of the environment', posix, async t => {
  const { home, install, file, calls } = await person(t)
  await install()
  await file('signed-in')
  const base = { HOME: home, PATH: '/usr/bin:/bin', ANTHROPIC_API_KEY: 'secret', CLAUDE_CODE_OAUTH_TOKEN: 'secret', MOGUP_VOICE_API_KEY: 'secret', USER: 'person' }
  const seen = async env => JSON.parse(await sceneCLIs(env)[0].ask('haiku', []))
  const own = keys => Object.keys(keys).filter(key => !key.startsWith('__CF')).sort()
  const result = await seen({ ...base, CLAUDE_CONFIG_DIR: '/settings' })
  assert.deepEqual(own(result), ['CLAUDE_CONFIG_DIR', 'HOME', 'PATH', 'USER'])
  assert.equal(result.CLAUDE_CONFIG_DIR, '/settings')
  // Without the variable Mogup does not make up a folder.
  assert.deepEqual(own(await seen(base)), ['HOME', 'PATH', 'USER'])
  const args = (await calls()).find(([word]) => word === '-p')
  assert.ok(!args.includes('--restricted'), 'the flag hides a sign-in kept in the settings')
  assert.ok(args.includes('--safe-mode') && args.includes('--strict-mcp-config'))
})

test('Claude Code gets the proxy of the person or of the system, a program of the person gets none', posix, async t => {
  const { home, install, file } = await person(t)
  await install()
  await file('signed-in')
  const base = { HOME: home, PATH: '/usr/bin:/bin' }, proxy = async () => ({ HTTPS_PROXY: 'http://system:1' })
  const seen = async env => JSON.parse(await sceneCLIs(env, { proxy })[0].ask('haiku', []))
  assert.equal((await seen(base)).HTTPS_PROXY, 'http://system:1')
  const own = await seen({ ...base, https_proxy: 'http://own:2', NO_PROXY: 'local', NODE_EXTRA_CA_CERTS: '/office.pem' })
  assert.deepEqual([own.https_proxy, own.HTTPS_PROXY, own.NO_PROXY, own.NODE_EXTRA_CA_CERTS], ['http://own:2', undefined, 'local', '/office.pem'])
  const [, stub] = sceneCLIs({ ...env, HTTPS_PROXY: 'http://own:2' }, { proxy })
  assert.equal(JSON.parse(await stub.ask('small', [])).env.HTTPS_PROXY, undefined)
  // The sign-in window gets it too, unless the shell profile of the person has its own.
  let script
  const start = (_command, args) => {
    script = args.at(-1)
    const child = Object.assign(new EventEmitter(), { unref() {} })
    queueMicrotask(() => { child.emit('spawn'); child.emit('close', 0) })
    return child
  }
  const close = await sceneCLIs(base, { proxy, start })[0].open()
  const text = (await readFile(script, 'utf8')).replace(/exec .*\n$/, 'env\n')
  await close()
  for (const [profile, expected] of [[{}, /^HTTPS_PROXY=http:\/\/system:1$/m], [{ HTTPS_PROXY: 'http://own:2' }, /^HTTPS_PROXY=http:\/\/own:2$/m]])
    assert.match(spawnSync('/bin/sh', ['-c', text.slice(text.indexOf('unset'))], { env: { PATH: '/usr/bin:/bin', ...profile }, encoding: 'utf8' }).stdout, expected)
})

test('words around the JSON of a model do not hide it, an example in an answer is not a command', () => {
  const source = readFileSync(new URL('../../src/agent.js', import.meta.url), 'utf8')
  const start = source.indexOf('function agentJSON')
  const agentJSON = Function(source.slice(start, source.indexOf('async function postAgent', start)) + 'return agentJSON')()
  const answer = { execute: true, tools: [{ name: 'x' }], reply: 'Done {now}' }, json = JSON.stringify(answer)
  for (const raw of [json, '```json\n' + json + '\n```', 'Here it is:\n```json\n' + json + '\n```\nAnything else?', 'Sure. ' + json])
    assert.deepEqual(agentJSON(raw), answer, raw)
  for (const raw of ['Just words', 'Write {"color":"red"} in the file', 'Use {braces} here', '']) assert.throws(() => agentJSON(raw), raw)
})

test('finds a program after it was installed, without a new PATH', posix, async t => {
  const { home, install } = await person(t)
  const env = { HOME: home, PATH: '/usr/bin:/bin' }
  if (!realClaude) {
    assert.equal(await sceneCLIs(env)[0].state(), 'unavailable')
    await assert.rejects(sceneCLIs(env)[0].ask('haiku', []), { code: 'NOT_INSTALLED' })
  }
  const [claude] = sceneCLIs(env)
  await install()
  assert.equal(await claude.state(), 'signedOut')
})

test('looks in the usual Windows folders', async t => {
  const { home } = await person(t)
  await writeFile(join(home, '.local/bin/tool.exe'), '')
  const tool = { command: 'tool', windows: env => [join(env.USERPROFILE, '.local/bin')] }
  assert.equal(await findProgram(tool, { USERPROFILE: home, Path: '' }, 'win32'), join(home, '.local/bin/tool.exe'))
  await assert.rejects(findProgram({ ...tool, command: 'other' }, { USERPROFILE: home, Path: '' }, 'win32'), { code: 'NOT_INSTALLED' })
})

test('tells the reasons of a failure apart and keeps the output to itself', posix, async t => {
  const { home, install, file, gone } = await person(t)
  await install()
  const [claude] = sceneCLIs({ HOME: home, PATH: '/usr/bin:/bin' }, { wait: 3000, statusWait: 3000 })
  const code = async () => claude.ask('haiku', []).then(() => 'none', error => { assert.doesNotMatch(error.message, /token|login|@/); return error.code })
  assert.equal(await code(), 'LOGIN')
  await file('signed-in')
  await file('revoked')
  assert.equal(await claude.state(), 'ready')
  assert.equal(await code(), 'LOGIN')
  // A token from its own settings: signing in again would not help.
  await file('token')
  assert.equal(await code(), 'TOKEN')
  await gone('token')
  await gone('revoked')
  for (const [says, reason] of [
    ['Login expired · Please run /login', 'LOGIN'],
    ["You've hit your session limit · resets 3pm", 'LIMIT'],
    ['Credit balance is too low', 'LIMIT'],
    ['Your plan does not include Claude Code', 'PLAN'],
    ['Unable to connect to API (ECONNREFUSED)', 'CONNECT'],
    // The words of 2.1.227 and later: https://code.claude.com/docs/en/errors
    ['Connection refused — a firewall or proxy may be blocking it (ConnectionRefused)', 'CONNECT'],
    ["Can't reach the API server — check your internet or DNS (ENOTFOUND)", 'CONNECT'],
    ['No internet route — check your connection or VPN (EHOSTUNREACH)', 'CONNECT'],
    ["Couldn't connect through your proxy (ERR_PROXY_TUNNEL)", 'CONNECT'],
    ['Connection dropped (ECONNRESET)', 'CONNECT'],
    ['Request timed out. Check your internet connection and proxy settings', 'CONNECT'],
    ['Credit balance too low · Add funds: https://platform.claude.com/settings/billing', 'LIMIT'],
    ['API Error: Request rejected (429) · this may be a temporary capacity issue.', 'LIMIT'],
    ['API Error: Server is temporarily limiting requests (not your usage limit)', 'BUSY'],
    ['API Error: Repeated 529 Overloaded errors. The API is at capacity', 'BUSY'],
    ['API Error: 500 Internal server error. This is a server-side issue', 'BUSY'],
    ['Opus is experiencing high load. Switch to Sonnet.', 'BUSY'],
    ['Claude Opus is not available with the Claude Pro plan. If you have updated your subscription plan recently, run /logout and /login', 'MODEL'],
    ["There's an issue with the selected model (claude-x). It may not exist or you may not have access to it.", 'MODEL'],
    ['API Error: 400 ... This organization has been disabled.', 'PLAN'],
    ['Your organization has disabled API key authentication · Run /login to sign in', 'PLAN'],
    ['Invalid API key · Fix external API key', 'LOGIN'],
    ['Invalid auth token · Fix external auth token', 'LOGIN'],
  ]) {
    await file('says', says)
    assert.equal(await code(), reason, says)
  }
  await gone('says')
  await file('broken')
  assert.equal(await code(), 'FAILED')
  assert.equal(await claude.state(), 'error')
  await gone('broken')
  assert.equal(await claude.state(), 'ready')
  await file('slow')
  assert.deepEqual(await Promise.all([code(), claude.state()]), ['TIMEOUT', 'error'])
})

test('the time when a limit opens again is the only thing taken from the output', () => {
  assert.equal(resetTime("You've hit your session limit \u00b7 resets 3pm (Europe/Berlin)"), '3pm')
  assert.equal(resetTime('usage limit reached. Try again at 8:38 AM.'), '8:38 AM')
  assert.equal(resetTime('Usage limit. Try again at Dec 27th, 2026 8:38 AM.'), 'Dec 27th, 2026 8:38 AM')
  assert.equal(resetTime('resets Dec 27 at 8pm'), 'Dec 27 at 8pm')
  assert.equal(resetTime("You've hit your weekly limit \u00b7 resets Mon 12:00am"), 'Mon 12:00am')
  assert.equal(resetTime('resets me@example.org 3pm <b>'), undefined)
})

test('opens the program itself in a terminal at its own sign-in and gives it no keys', async () => {
  const keys = Object.fromEntries(['MOGUP_VOICE_API_KEY', 'OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_BASE_URL',
    'CLAUDE_CODE_OAUTH_TOKEN', 'CLAUDE_CODE_OAUTH_REFRESH_TOKEN', 'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX', 'CLAUDE_CODE_USE_FOUNDRY'].map(name => [name, 'secret']))
  const kept = { CLAUDE_CONFIG_DIR: '/my settings', CLAUDE_CODE_GIT_BASH_PATH: '/bash' }
  const opened = async (platform, extra = {}, file = "/a b/it's") => {
    let call
    await openTerminal([file, 'auth', 'login'], { HOME: tmpdir(), ...keys, ...extra }, (command, args, options) => {
      call = { command, args, options }
      const child = Object.assign(new EventEmitter(), { unref() {} })
      queueMicrotask(() => { child.emit('spawn'); child.emit('close', 0) })
      return child
    }, platform)
    assert.doesNotMatch(JSON.stringify(call.options.env), /secret/)
    return call
  }
  const mac = await opened('darwin', { CLAUDE_CONFIG_DIR: '/my settings' })
  assert.equal(mac.command, '/usr/bin/open')
  const text = await readFile(mac.args[0], 'utf8')
  assert.match(text, /export CLAUDE_CONFIG_DIR='\/my settings'\nexec '\/a b\/it'\\''s' auth login\n$/)
  await rm(join(mac.args[0], '..'), { recursive: true })
  assert.deepEqual((await opened('win32')).args, ['/d', '/s', '/c', `"start "" "/a b/it's" auth login"`])
  const linux = await opened('linux')
  assert.equal(linux.command, 'x-terminal-emulator')
  assert.deepEqual(linux.args.slice(0, -1), ['-e', '/bin/sh'])
  assert.match(await readFile(linux.args.at(-1), 'utf8'), /\nexec '\/a b\/it'\\''s' auth login\n$/)
  await rm(join(linux.args.at(-1), '..'), { recursive: true })
  for (const platform of ['win32', 'linux']) assert.deepEqual((await opened(platform, kept)).options.env, { HOME: tmpdir(), ...kept })
  if (process.platform === 'win32') return
  // On macOS the window has the variables from the shell profile, so the script itself removes them.
  const home = await mkdtemp(join(tmpdir(), 'mogup-window-')), file = join(home, 'program')
  await writeFile(file, '#!/bin/sh\nenv\n', { mode: 0o700 })
  for (const profile of [keys, {}]) {
    const { args } = await opened('darwin', kept, file)
    const { stdout, stderr } = spawnSync('/bin/sh', args, { env: { PATH: process.env.PATH, HOME: home, CLAUDE_CODE_GIT_BASH_PATH: '/bash', ...profile }, encoding: 'utf8' })
    assert.equal(stderr, '')
    assert.doesNotMatch(stdout, /secret/)
    for (const [name, value] of Object.entries(kept)) assert.ok(stdout.split('\n').includes(name + '=' + value))
  }
  await rm(home, { recursive: true })
})

test('Cancel stops the sign-in that Mogup has opened and no other Claude Code', posix, async t => {
  const { home } = await person(t)
  await writeFile(join(home, '.local/bin/claude'), `#!${process.execPath}
const fs = require('node:fs'), words = process.argv.slice(2).join(' ')
if (words === '--version') console.log('2.1.169 (Claude Code)')
else if (words === 'auth status') { console.log('{"loggedIn":false}'); process.exitCode = 1 }
else { fs.appendFileSync(process.env.HOME + '/logins', process.pid + '\\n'); setTimeout(() => {}, 60000) }
`, { mode: 0o755 })
  const children = [], end = child => { try { child.kill('SIGKILL') } catch {} }
  t.after(() => children.forEach(end))
  let late = false
  // A terminal on Linux runs its command, also from a folder that forbids running programs. "open" on macOS gives the file to Terminal.
  const start = (command, args, options) => {
    const child = new EventEmitter(), [program, ...rest] = args[0] === '-e' ? args.slice(1) : args
    if (args[0] === '-e') chmodSync(args.at(-1), 0o600)
    if (!late) children.push(spawn(program, rest, { env: { HOME: home, PATH: '/usr/bin:/bin' }, stdio: 'ignore' }))
    late &&= args.at(-1)
    queueMicrotask(() => { child.emit('spawn'); child.emit('close', 0) })
    return Object.assign(child, { unref() {} })
  }
  const server = studioServer({}, assert.fail, null, null, sceneCLIs({ HOME: home, PATH: '/usr/bin:/bin' }, { start, recheck: 50 })).listen(0, '127.0.0.1')
  await new Promise(done => server.once('listening', done))
  t.after(() => server.close())
  const origin = 'http://127.0.0.1:' + server.address().port
  const post = path => fetch(origin + path, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: '{"service":"claude"}' })
  const until = async check => { for (let i = 0; i < 200 && !await check(); i++) await sleep(25); assert.ok(await check()) }
  const logins = async () => (await readFile(join(home, 'logins'), 'utf8').catch(() => '')).split('\n').filter(Boolean).map(Number)
  const alive = pid => children.some(child => child.pid === pid && child.exitCode === null && child.signalCode === null)
  // The person has opened the same sign-in in a terminal.
  children.push(spawn(join(home, '.local/bin/claude'), ['auth', 'login'], { env: { HOME: home }, stdio: 'ignore' }))
  await until(async () => (await logins()).length === 1)
  const login = post('/login')
  await until(async () => (await logins()).length === 2)
  const [other, own] = await logins()
  assert.ok(alive(own))
  await post('/login/cancel')
  assert.equal((await login).status, 409)
  await until(() => !alive(own))
  assert.ok(alive(other))
  // Cancelled before the window is ready: the program does not start any more.
  late = true
  const slow = post('/login')
  await until(() => late !== true)
  await post('/login/cancel')
  assert.equal((await slow).status, 409)
  await until(() => !existsSync(late))
  children.push(spawn('/bin/sh', [late], { env: { HOME: home, PATH: '/usr/bin:/bin' }, stdio: 'ignore' }))
  await until(() => !alive(children.at(-1).pid))
  assert.equal((await logins()).length, 2)
})

test('Cancel during a check opens no window and asks no model; a connection comes back only after a finished check', async t => {
  const log = [], answers = []
  const claude = { id: 'claude', name: 'Claude Code', models: ['haiku'], recheck: 10, state: () => new Promise(done => answers.push(done)),
    ask: async () => { log.push('ask'); return 'OK' }, open: async () => { log.push('open'); return async stop => { log.push('end ' + stop) } } }
  const server = studioServer({}, assert.fail, null, null, [claude]).listen(0, '127.0.0.1')
  await new Promise(done => server.once('listening', done))
  t.after(() => server.close())
  const origin = 'http://127.0.0.1:' + server.address().port
  const post = async (path, body) => (await fetch(origin + path, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json()
  const until = async check => { for (let i = 0; i < 200 && !check(); i++) await sleep(10); assert.ok(check()) }
  const next = async state => { await until(() => answers.length); answers.shift()(state) }
  // Before the window.
  const early = post('/login', { service: 'claude' })
  await until(() => answers.length)
  await post('/login/cancel', { service: 'claude' })
  assert.match((await early).error, /cancelled/)
  await next('signedOut')
  // The window is open and the next check runs.
  const late = post('/login', { service: 'claude' })
  await next('signedOut')
  await until(() => answers.length)
  await post('/login/cancel', { service: 'claude' })
  assert.match((await late).error, /cancelled/)
  await next('ready')
  await sleep(50)
  assert.deepEqual(log, ['open', 'end true'])
  // Signed in at the last check, and a new one has not ended.
  const read = () => fetch(origin + '/agent').then(r => r.json())
  const resume = async () => (await post('/connections', { profile: 'claude', resume: true })).providers.length
  const first = read()
  await next('ready')
  assert.equal((await first).accounts.claude, 'off')
  const second = read()
  await until(() => answers.length)
  assert.equal(await resume(), 0)
  await next('signedOut')
  assert.equal((await second).accounts.claude, 'signedOut')
  assert.equal(await resume(), 0)
  const third = read()
  await next('ready')
  await third
  assert.equal(await resume(), 1)
  // Nobody has asked the account yet: "Connected" waits for the first answer.
  assert.deepEqual((await read()).unproven, ['claude'])
  assert.equal((await post('/agent', { provider: 'claude', model: claude.models[0], messages: [{ role: 'user', content: 'Hello' }] })).text, 'OK')
  assert.equal((await read()).unproven, undefined)
})

test('the editor connects Claude Code after the person signs in, and never signs in or out itself', posix, async t => {
  const { home, install, file, gone, calls } = await person(t)
  const opened = []
  const start = (command, args) => {
    opened.push(command)
    const child = new EventEmitter()
    queueMicrotask(async () => { if (process.platform === 'darwin') await rm(join(args[0], '..'), { recursive: true }); child.emit('spawn'); child.emit('close', 0) })
    return Object.assign(child, { unref() {} })
  }
  const server = studioServer({}, assert.fail, null, null, sceneCLIs({ HOME: home, PATH: '/usr/bin:/bin' }, { start, recheck: 50 })).listen(0, '127.0.0.1')
  await new Promise(done => server.once('listening', done))
  t.after(() => server.close())
  const origin = 'http://127.0.0.1:' + server.address().port
  const replies = []
  const post = async (path, body) => {
    const r = await fetch(origin + path, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const text = await r.text()
    replies.push(text)
    return { status: r.status, body: JSON.parse(text) }
  }
  const id = 'claude'
  const state = async () => {
    const text = await (await fetch(origin + '/agent')).text()
    replies.push(text)
    const { checking, accounts } = JSON.parse(text)
    return checking ? sleep(50).then(state) : accounts?.claude
  }
  const until = async check => { for (let i = 0; i < 200 && !await check(); i++) await new Promise(done => setTimeout(done, 25)) }
  if (!realClaude) {
    assert.equal(await state(), 'missing')
    const missing = await post('/login', { service: id })
    assert.equal(missing.status, 503)
    assert.match(missing.body.error, /not installed/)
  }
  await install()
  assert.equal(await state(), 'signedOut')
  const early = await post('/connections', { profile: id })
  assert.equal(early.status, 401)
  assert.match(early.body.error, /Settings → Connections/)
  assert.equal(opened.length, 0)
  // The person closes the window and presses Cancel, then tries again and signs in.
  const left = post('/login', { service: id })
  await until(() => opened.length)
  await post('/login/cancel', { service: id })
  assert.equal((await left).status, 409)
  const login = post('/login', { service: id })
  await until(() => opened.length === 2)
  await file('signed-in')
  assert.equal((await login).body.selected, id)
  assert.equal(await state(), undefined)
  // The sign-in is revoked: the program still says it is signed in, but its reply shows the truth.
  await file('revoked')
  const ask = () => post('/agent', { provider: id, model: 'haiku', messages: [{ role: 'user', content: 'hello' }] })
  assert.equal((await ask()).status, 401)
  assert.equal((await ask()).status, 401)
  assert.equal(await state(), 'signedOut')
  assert.equal((await post('/connections', { profile: id })).status, 401)
  await gone('revoked')
  assert.equal((await post('/connections', { profile: id })).body.selected, id)
  assert.ok(!(await post('/connections', { remove: id })).body.providers.some(p => p.id === id))
  assert.equal(await state(), 'off')
  assert.equal((await post('/login', { service: 'cli-other' })).status, 404)
  assert.doesNotMatch(replies.join(), /example\.com/)
  for (const args of await calls()) assert.ok(args[0] === '-p' || ['auth status', '--version'].includes(args.join(' ')), args.join(' '))
})

// The part of agent.js that keeps the connection, with the storage of one page. A new server is a new start of Mogup.
function page(origin, storage, request = fetch) {
  const source = readFileSync(new URL('../../src/agent.js', import.meta.url), 'utf8')
  const part = (from, to) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)))
  const localStorage = { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) }
  const send = (path, options) => request(origin + path, options && { ...options, headers: { ...options.headers, Origin: origin } })
  return Function('localStorage', 'fetch', part('const accounts = {', 'const keyServices') + part('const claudeKept', '// Codex and Claude Code can take a minute') +
    part('async function askConnections', 'const waitPath') + 'return { keepClaude, readServices, askConnections, removeConnection }')(localStorage, send)
}
test('Claude Code stays connected after a restart, until Disconnect, and no model is asked for it', posix, async t => {
  const { home, install, file, gone, calls } = await person(t)
  await install()
  await file('signed-in')
  const storage = new Map()
  const restart = async () => {
    const server = studioServer({}, assert.fail, null, null, sceneCLIs({ HOME: home, PATH: '/usr/bin:/bin' })).listen(0, '127.0.0.1')
    await new Promise(done => server.once('listening', done))
    t.after(() => server.close())
    const tab = page('http://127.0.0.1:' + server.address().port, storage)
    const read = async () => { const config = await tab.readServices(); return config.checking ? sleep(50).then(read) : config }
    return { ...tab, read, connected: async () => (await read()).providers.some(p => p.id === 'claude') }
  }
  // Signed in, but the person has not connected it.
  let mogup = await restart()
  assert.equal(await mogup.connected(), false)
  assert.equal((await mogup.askConnections('/connections', { profile: 'claude' })).selected, 'claude')
  mogup.keepClaude(true)
  const before = (await calls()).length
  mogup = await restart()
  const config = await mogup.read()
  assert.ok(config.providers.some(p => p.id === 'claude'))
  // The model chosen in the chat stays, the reply does not choose another.
  assert.equal(config.selected, undefined)
  assert.equal(config.accounts, undefined)
  assert.deepEqual((await calls()).slice(before).map(args => args.join(' ')), ['--version', 'auth status'])
  // Signed out in the meantime: the usual step, and the connection comes back with the sign-in.
  await gone('signed-in')
  mogup = await restart()
  assert.equal((await mogup.read()).accounts.claude, 'signedOut')
  await file('signed-in')
  assert.equal(await mogup.connected(), true)
  // Disconnect takes the mark away before it asks: a check at the same moment must not bring the connection back.
  let answer
  const slow = page('', storage, () => new Promise((_, fail) => { answer = fail }))
  const refused = assert.rejects(slow.removeConnection('claude'))
  assert.equal(storage.size, 0)
  answer(new TypeError('offline'))
  await refused
  assert.equal(storage.size, 1)
  await mogup.removeConnection('claude')
  assert.equal(await mogup.connected(), false)
  assert.equal(await (await restart()).connected(), false)
  assert.equal((await calls()).slice(before).some(args => args[0] === '-p'), false)
})

test('an old or unclear Claude Code gets nothing but --version, and an update needs no restart', posix, async t => {
  const { home, install, file, calls } = await person(t)
  await install()
  await file('signed-in')
  const opened = [], profiles = sceneCLIs({ HOME: home, PATH: '/usr/bin:/bin' }, { start: () => opened.push(1), statusWait: 3000 })
  const server = studioServer({}, assert.fail, null, null, profiles).listen(0, '127.0.0.1')
  await new Promise(done => server.once('listening', done))
  t.after(() => server.close())
  const origin = 'http://127.0.0.1:' + server.address().port
  const state = async () => {
    const { checking, accounts } = await (await fetch(origin + '/agent')).json()
    return checking ? sleep(50).then(state) : accounts?.claude
  }
  const post = async (path, body) => {
    const r = await fetch(origin + path, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    return { status: r.status, body: await r.json() }
  }
  const ask = () => post('/agent', { provider: 'claude', model: 'haiku', messages: [{ role: 'user', content: 'hello' }] })
  const old = ['1.0.60 (Claude Code)', '2.1.39 (Claude Code)', '2.1.168 (Claude Code)']
  for (const version of [...old, 'Hello! How can I help?', '2.1.200', '', 'fails 2.1.39 (Claude Code)', 'hangs']) {
    await file('version', version)
    const [is, words, code] = old.includes(version) ? ['outdated', /claude update/, 'OUTDATED'] : ['error', /Could not check/, version === 'hangs' ? 'TIMEOUT' : 'FAILED']
    assert.deepEqual(await Promise.all([state(), state(), state()]), [is, is, is], version)
    // One after the other: a new sign-in cancels the one before it.
    const replies = [await post('/login', { service: 'claude' }), await post('/connections', { profile: 'claude' })]
    for (const { status, body } of replies) { assert.equal(status, 503, version); assert.match(body.error, words) }
    // The chat has no such model, and the profile itself refuses too.
    assert.equal((await ask()).status, 400)
    await assert.rejects(profiles[0].ask('haiku', []), { code })
    await assert.rejects(profiles[0].open(), { code })
  }
  assert.equal(opened.length, 0)
  assert.deepEqual([...new Set((await calls()).map(args => args.join(' ')))], ['--version'])
  for (const version of ['2.1.169 (Claude Code)', '2.1.358 (Claude Code)', '2.2.0 (Claude Code)', '3.0.0 (Claude Code)']) {
    await file('version', version)
    assert.equal(await state(), 'off', version)
  }
  // Connected, then replaced by an old one: the first question takes the models away.
  assert.equal((await post('/connections', { profile: 'claude' })).status, 200)
  await file('version', '2.1.39 (Claude Code)')
  const before = (await calls()).length
  assert.equal((await ask()).status, 503)
  assert.equal(await state(), 'outdated')
  assert.ok((await calls()).slice(before).every(args => args.join(' ') === '--version'))
})

test('a slow check does not hold the editor, is not started twice and is not an error', posix, async t => {
  const { home, install, file, calls } = await person(t)
  await install()
  await file('signed-in')
  await file('version', 'late 2.1.169 (Claude Code)')
  const server = studioServer({}, assert.fail, null, null, sceneCLIs({ HOME: home, PATH: '/usr/bin:/bin' })).listen(0, '127.0.0.1')
  await new Promise(done => server.once('listening', done))
  t.after(() => server.close())
  const get = async () => (await fetch('http://127.0.0.1:' + server.address().port + '/agent')).json()
  const started = Date.now()
  // The window is opened again while the check runs.
  for (const reply of await Promise.all([get(), get(), get()])) assert.deepEqual([reply.checking, reply.accounts.claude], [true, 'checking'])
  assert.ok(Date.now() - started < 1450, 'the answer does not wait for the program')
  let reply
  do { await sleep(300); reply = await get() } while (reply.checking)
  // The late result is taken as it is: a new check would be as slow, and there would be no end to it.
  assert.equal(reply.accounts.claude, 'off')
  assert.deepEqual((await calls()).map(args => args.join(' ')), ['--version', 'auth status'])
})
