// Image connectors against a fake mmx CLI and a local HTTP server. Nothing here reaches a real provider.
import assert from 'node:assert/strict'
import http from 'node:http'
import { once } from 'node:events'
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { crc32, deflateSync } from 'node:zlib'
import { apiImages, codexImages, googleRatio, longFetch, pixelSize, proxyFetch, wholeRatio } from '../../server/image-providers.mjs'
import { mmxProfile } from '../../server/mmx.mjs'
import { studioServer } from '../../server.mjs'

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]), size = Buffer.alloc(4), sum = Buffer.alloc(4)
  size.writeUInt32BE(data.length)
  sum.writeUInt32BE(crc32(body))
  return Buffer.concat([size, body, sum])
}
const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', Buffer.from('00000001000000010802000000', 'hex')),
  chunk('IDAT', deflateSync(Buffer.alloc(4))), chunk('IEND', Buffer.alloc(0))])
const jpeg = await readFile(new URL('../../assets/style-day.jpg', import.meta.url))
const secret = 'sk-test-SECRET-1234567890'

// Keep what the local server prints, to prove that no key gets there.
function captureLog(t) {
  const lines = []
  for (const level of ['log', 'info', 'warn', 'error'])
    t.mock.method(console, level, (...args) => lines.push(args.map(String).join(' ')))
  return lines
}

async function fakeMmx(t) {
  const dir = await mkdtemp(join(tmpdir(), 'mogup-fake-mmx-'))
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }))
  const dist = join(dir, 'node_modules/mmx-cli/dist')
  await mkdir(dist, { recursive: true })
  const wrapper = join(dir, process.platform === 'win32' ? 'mmx.cmd' : 'mmx')
  await writeFile(wrapper, 'exit 99')
  await chmod(wrapper, 0o755)
  await writeFile(join(dir, 'result.png'), png)
  await writeFile(join(dist, 'mmx.mjs'), `
import { appendFileSync, copyFileSync, readFileSync, writeFileSync } from 'node:fs'
const dir = ${JSON.stringify(dir)}, args = process.argv.slice(2), mode = readFileSync(dir + '/mode', 'utf8')
const out = args[args.indexOf('--out') + 1]
appendFileSync(dir + '/calls', JSON.stringify({ args, env: process.env,
  images: args.flatMap((a, i) => a === '--image' ? [readFileSync(args[i + 1]).length] : []),
  stdin: args[0] === 'text' ? readFileSync(0, 'utf8') : '' }) + '\\n')
const stop = (code, error) => { console.error(JSON.stringify({ error })); process.exit(code) }
if (mode === 'login') stop(3, { code: 3, message: 'Not signed in' })
if (mode === 'limit') stop(4, { code: 4, message: 'Quota exhausted' })
if (mode === 'plan') stop(4, { code: 4, message: 'API error 2068: model is not in your plan' })
if (mode === 'declined') stop(10, { code: 10, message: 'API error 1027' })
if (mode === 'offline') stop(6, { code: 6, message: 'getaddrinfo ENOTFOUND api.minimax.io' })
if (mode === 'broken') stop(6, { code: 6, message: 'socket hang up' })
if (mode === 'killed') process.kill(process.pid, 'SIGKILL')
if (mode === 'timeout') await new Promise(resolve => setTimeout(resolve, 60000))
if (args[0] === 'text') { console.log(JSON.stringify({ content: [{ type: 'text', text: 'Hello' }], stop_reason: 'end_turn' })); process.exit() }
if (mode === 'text') writeFileSync(out, 'not an image')
else if (mode === 'large') writeFileSync(out, Buffer.alloc(25e6 + 1))
else if (mode !== 'empty') copyFileSync(dir + '/result.png', out)
console.log(JSON.stringify({ saved: [out], success_count: 1, revised_prompts: ['A mug at dawn'] }))
`)
  const set = mode => writeFile(join(dir, 'mode'), mode)
  await set('ok')
  const calls = async () => (await readFile(join(dir, 'calls'), 'utf8').catch(() => '')).split('\n').filter(Boolean).map(line => JSON.parse(line))
  return { set, calls, env: { ...process.env, PATH: dir, Path: dir, APPDATA: '', MINIMAX_API_KEY: secret, OPENAI_API_KEY: secret } }
}

async function start(t, env = {}, send = fetch, { cli = null, profiles = [] } = {}) {
  const server = studioServer(env, send, cli, null, profiles).listen(0, '127.0.0.1')
  t.after(() => server.close())
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  return {
    get: path => fetch(origin + path),
    post: (path, body, signal) => fetch(origin + path, { method: 'POST', headers: { origin, 'content-type': 'application/json', ...(body.images ? { 'x-mogup-media': '1' } : {}) }, body: JSON.stringify(body), signal }),
  }
}
const scoped = (provider, kind = 'frame') => ({ provider, kind, idea: 'Morning light on stone', guide: jpeg.toString('base64'), format: '4:3' })

test('sizes follow the frame inside the limits of each provider', () => {
  assert.equal(wholeRatio('1600:1200'), '4:3')
  assert.equal(wholeRatio('5:1'), '3:1')
  assert.equal(googleRatio('1920:1080'), '16:9')
  assert.equal(googleRatio('1000:777'), undefined)
  for (const format of ['1:1', '4:3', '9:16', '1920:1080', '1:9']) {
    const [w, h] = pixelSize(format).split('x').map(Number)
    assert.ok(w % 16 === 0 && h % 16 === 0 && w <= 3 * h && h <= 3 * w && w * h >= 2e6 && w * h <= 2.8e6, format)
  }
})

test('Codex keeps its call: same prompt, images, effort and model', async () => {
  const calls = []
  const provider = codexImages((...args) => { calls.push(args); return png })
  assert.equal(await provider.generate({ prompt: 'P', images: [jpeg], effort: 'medium', model: 'gpt-6-luna' }), png)
  assert.deepEqual(calls, [['P', true, [jpeg], 'medium', false, 'gpt-6-luna']])
  assert.equal(provider.family, 'gpt')
})

test('MiniMax CLI: explicit model and ratio, one image, no inherited keys', async t => {
  const log = captureLog(t), fake = await fakeMmx(t), { image, ask } = mmxProfile(fake.env)
  assert.deepEqual(await image.generate({ prompt: '--help "quoted" & more\nsecond line', images: [jpeg], format: '1600:1200' }), png)
  const [call] = await fake.calls()
  assert.deepEqual(call.args.slice(0, 4), ['image', 'generate', '--model', 'MiniMax-H3-Image'])
  assert.ok(call.args.includes('--prompt=--help "quoted" & more\nsecond line'))
  assert.equal(call.args[call.args.indexOf('--aspect-ratio') + 1], '4:3')
  assert.equal(call.args[call.args.indexOf('--n') + 1], '1')
  assert.deepEqual(call.images, [jpeg.length])
  assert.ok(!JSON.stringify(call).includes(secret))
  assert.deepEqual(log, ['MiniMax revised the prompt: "A mug at dawn"'])
  assert.equal(await ask('MiniMax-M4', [{ role: 'system', content: 'A' }, { role: 'system', content: 'B' }, { role: 'user', content: 'Hi' }]), 'Hello')
  assert.deepEqual(JSON.parse((await fake.calls())[1].stdin), [{ role: 'system', content: 'A\n\nB' }, { role: 'user', content: 'Hi' }])
})

test('MiniMax CLI: every failure has its own code and is never sent again', async t => {
  captureLog(t)
  const fake = await fakeMmx(t), { image } = mmxProfile(fake.env, { timeout: 15000 })
  const codes = { login: 'LOGIN', limit: 'LIMIT', plan: 'ACCESS', declined: 'DECLINED', offline: 'CONNECT', broken: 'INCOMPLETE',
    empty: 'EMPTY_IMAGE', text: 'IMAGE_FORMAT', large: 'IMAGE_SIZE' }
  // Windows reports a killed process as exit code 1.
  if (process.platform !== 'win32') codes.killed = 'INCOMPLETE'
  let sent = 0
  for (const [mode, code] of Object.entries(codes)) {
    await fake.set(mode)
    await assert.rejects(image.generate({ prompt: 'P', images: [jpeg], format: '1:1' }), { code }, mode)
    assert.equal((await fake.calls()).length, ++sent, mode)
  }
  await fake.set('timeout')
  await assert.rejects(mmxProfile(fake.env, { timeout: 1500 }).image.generate({ prompt: 'P', format: '1:1' }), { code: 'TIMEOUT' })
  const left = new AbortController()
  setTimeout(() => left.abort(), 1500)
  await assert.rejects(image.generate({ prompt: 'P', format: '1:1', signal: left.signal }), { code: 'INCOMPLETE' })
  const before = (await fake.calls()).length
  await assert.rejects(image.generate({ prompt: 'x'.repeat(24001), format: '1:1' }), { code: 'TOO_LONG' })
  assert.equal((await fake.calls()).length, before)
})

test('MiniMax CLI that is not installed says how to install it', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'mogup-no-mmx-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  // Unix also looks into the usual global folders, so a machine with mmx has nothing to check here.
  if (process.platform !== 'win32') return t.skip()
  const { get, post } = await start(t, {}, assert.fail, { profiles: [mmxProfile({ ...process.env, PATH: dir, Path: dir, APPDATA: dir })] })
  assert.equal((await (await get('/agent')).json()).profiles[0].id, 'mmx-minimax')
  assert.equal((await post('/connections', { profile: 'mmx-minimax' })).status, 200)
  const response = await post('/shoot/scoped', scoped('mmx-minimax'))
  assert.equal(response.status, 503)
  assert.match((await response.json()).error, /not installed.*npm install -g mmx-cli.*mmx auth login/)
})

test('the editor gets MiniMax images, and only a reason from an agent without them', async t => {
  captureLog(t)
  const fake = await fakeMmx(t)
  const text = { id: 'scene-only', name: 'Scene agent', models: ['m'], ask: async () => 'ok' }
  const { get, post } = await start(t, {}, assert.fail, { profiles: [text, mmxProfile(fake.env)] })
  assert.equal((await post('/shoot/scoped', scoped('mmx-minimax'))).status, 401)
  await post('/connections', { profile: 'scene-only' })
  await post('/connections', { profile: 'mmx-minimax' })
  const { providers } = await (await get('/agent')).json()
  assert.equal(providers.find(p => p.id === 'scene-only').imageGeneration, undefined)
  const minimax = providers.find(p => p.id === 'mmx-minimax')
  assert.deepEqual([minimax.imageGeneration, minimax.imageModel, minimax.transparentImages, minimax.paid], [true, 'MiniMax-H3-Image', false, false])

  for (const [path, body] of [['/shoot/scoped', scoped('scene-only')],
    ['/shoot', { provider: 'scene-only', mode: 'frame', format: '4:3', images: [jpeg.toString('base64')], idea: 'x', model: 'm' }]]) {
    const refused = await post(path, body)
    assert.equal(refused.status, 400)
    assert.equal((await refused.json()).error, 'Scene agent edits the scene but cannot generate images.')
  }
  assert.equal((await fake.calls()).length, 0)

  const made = await post('/shoot/scoped', scoped('mmx-minimax'))
  assert.equal(made.status, 200)
  assert.deepEqual(Buffer.from(await made.arrayBuffer()), png)
  assert.equal((await post('/shoot/scoped', scoped('mmx-minimax', 'decal'))).status, 400)

  const frame = { provider: 'mmx-minimax', mode: 'frame', format: '4:3', images: [jpeg.toString('base64')], idea: 'Morning light', model: 'MiniMax-M4' }
  const plan = await (await post('/shoot/plan', frame)).json()
  assert.ok(plan.direction && plan.imagePrompt)
  const shot = await post('/shoot', { ...frame, direction: plan.direction, edit: plan.edit })
  assert.equal(shot.status, 200, JSON.stringify(shot.status))
  // One text request read the idea, two requests made images.
  assert.deepEqual((await fake.calls()).map(c => c.args[0]), ['image', 'text', 'image'])
  const references = await post('/shoot/plan', { ...frame, images: [frame.images[0], frame.images[0]] })
  assert.equal(references.status, 400)
  assert.match((await references.json()).error, /only with an API key/)
  for (const [mode, status] of [['login', 401], ['limit', 429], ['plan', 403], ['declined', 422], ['broken', 502], ['text', 502]]) {
    await fake.set(mode)
    assert.equal((await post('/shoot/scoped', scoped('mmx-minimax'))).status, status, mode)
  }
})

// A provider over real HTTP: the connector keeps its own address, only the socket goes to this server.
async function fakeApi(t) {
  const calls = []
  let answer
  const server = http.createServer(async (req, res) => {
    let body = ''
    for await (const part of req) body += part
    calls.push({ path: req.url, headers: req.headers, body: JSON.parse(body) })
    answer(res, req)
  }).listen(0, '127.0.0.1')
  t.after(() => { server.closeAllConnections(); server.close() })
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  return { calls, reply: value => { answer = value }, origin,
    send: (url, options) => longFetch(origin + URL.parse(url).pathname, options) }
}
const json = (value, status = 200) => res => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value))
const base64 = png.toString('base64')
const apis = {
  OpenAI: ['https://api.openai.com/v1', { data: [{ b64_json: base64 }] }],
  MiniMax: ['https://api.minimax.io/v1', { data: [{ b64_json: base64 }] }],
  Google: ['https://generativelanguage.googleapis.com/v1beta/openai', { status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'image', data: base64 }] }] }],
}

test('API key: each provider gets its own request format and the attached frame', async t => {
  const api = await fakeApi(t)
  for (const [name, [url, success]] of Object.entries(apis)) {
    api.reply(json(success))
    const provider = apiImages(url, secret, api.send)
    assert.equal(provider.name, name)
    assert.equal(provider.paid, true)
    assert.deepEqual(await provider.generate({ prompt: 'P', images: [jpeg], format: '4:3' }), png, name)
  }
  const [openai, minimax, google] = api.calls
  assert.equal(openai.path, '/v1/images/edits')
  assert.equal(openai.headers.authorization, 'Bearer ' + secret)
  assert.equal(openai.body.size, pixelSize('4:3'))
  assert.equal(minimax.path, '/v1/images/edits')
  assert.equal(minimax.body.aspect_ratio, '4:3')
  assert.equal(google.path, '/v1beta/interactions')
  assert.equal(google.headers['x-goog-api-key'], secret)
  assert.equal(google.body.store, false)
  for (const { body } of api.calls) assert.ok(JSON.stringify(body).includes(jpeg.toString('base64')))
  // Only these exact https addresses make images.
  for (const url of ['http://api.openai.com/v1', 'https://api.openai.com.example.org/v1', 'https://openrouter.ai/api/v1'])
    assert.equal(apiImages(url, secret), null, url)
  assert.equal(apiImages(apis.OpenAI[0], ''), null)
})

test('API key: every failure has its own code, one request each', async t => {
  const api = await fakeApi(t)
  const image = value => json({ data: [{ b64_json: value }] })
  const cases = {
    LOGIN: json({ error: { message: 'Incorrect API key provided: ' + secret } }, 401), LIMIT: json({}, 429), ACCESS: json({}, 404),
    DECLINED: json({ error: { code: 'moderation_blocked' } }, 400), FAILED: json({}, 500), EMPTY_IMAGE: json({ data: [] }),
    IMAGE_FORMAT: image(Buffer.from('not an image').toString('base64')), IMAGE_SIZE: image(Buffer.alloc(25e6 + 1).toString('base64')),
    INCOMPLETE: res => { res.writeHead(200, { 'content-length': 5000 }); res.write('{"data"'); setTimeout(() => res.destroy(), 50) },
  }
  const provider = apiImages(apis.OpenAI[0], secret, api.send)
  for (const [code, reply] of Object.entries(cases)) {
    api.reply(reply)
    api.calls.length = 0
    await assert.rejects(provider.generate({ prompt: 'P', format: '1:1' }), error => {
      assert.equal(error.code, code)
      assert.ok(!String(error.stack).includes(secret), code)
      return true
    })
    assert.equal(api.calls.length, 1, code)
  }
  api.reply(json({ status: 'completed', steps: [] }))
  await assert.rejects(apiImages(apis.Google[0], secret, api.send).generate({ prompt: 'P', format: '1:1' }), { code: 'DECLINED' })
  const refused = apiImages(apis.OpenAI[0], secret, async () => { throw Object.assign(Error('x'), { code: 'ECONNREFUSED' }) })
  await assert.rejects(refused.generate({ prompt: 'P', format: '1:1' }), { code: 'CONNECT' })
})

test('API key: Google answers a wrong key with 400, it is still a sign-in failure', async t => {
  const api = await fakeApi(t)
  // What /v1beta/interactions sent for an invented key.
  api.reply(json([{ error: { code: 400, message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT',
    details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'API_KEY_INVALID', domain: 'googleapis.com' }] } }], 400))
  await assert.rejects(apiImages(apis.Google[0], secret, api.send).generate({ prompt: 'P', format: '1:1' }), { code: 'LOGIN' })
})

test('API key: a reply that never comes is a timeout', async t => {
  const timeout = AbortSignal.timeout
  t.mock.method(AbortSignal, 'timeout', () => timeout.call(AbortSignal, 300))
  const api = await fakeApi(t)
  api.reply(() => {})
  await assert.rejects(apiImages(apis.MiniMax[0], secret, api.send).generate({ prompt: 'P', format: '1:1' }), { code: 'TIMEOUT' })
  assert.equal(api.calls.length, 1)
})

test('API key: the key is not in any reply of the editor or in its log', async t => {
  const log = captureLog(t), api = await fakeApi(t)
  const { get, post } = await start(t, {}, api.send)
  const seen = []
  for (const [url] of Object.values(apis)) seen.push(await (await post('/connections', { url, models: 'chat-model', token: secret })).text())
  seen.push(await (await get('/agent')).text())
  const { providers } = JSON.parse(seen.at(-1))
  assert.deepEqual(providers.map(p => [p.name, p.imageGeneration, p.paid]), [['OpenAI API', true, true], ['MiniMax API', true, true], ['Google API', true, true]])
  api.reply(json({ data: [{ b64_json: base64, revised_prompt: 'A mug at dawn' }] }))
  const made = await post('/shoot/scoped', scoped(providers[0].id))
  assert.equal(made.status, 200)
  assert.deepEqual(Buffer.from(await made.arrayBuffer()), png)
  assert.match(log.join('\n'), /OpenAI revised the prompt: "A mug at dawn"/)
  api.reply(json({ error: { message: 'Incorrect API key provided: ' + secret } }, 401))
  const failed = await post('/shoot/scoped', scoped(providers[0].id))
  assert.equal(failed.status, 401)
  seen.push(await failed.text(), JSON.stringify([...failed.headers]))
  assert.ok(!seen.concat(log).join('\n').includes(secret))
  assert.equal((await post('/connections', { remove: providers[0].id })).status, 200)
  assert.equal((await post('/shoot/scoped', scoped(providers[0].id))).status, 400)
})

test('a page that leaves stops the request, and a second one waits', async t => {
  const api = await fakeApi(t)
  let arrived, closed
  const reached = new Promise(resolve => { arrived = resolve }), stopped = new Promise(resolve => { closed = resolve })
  api.reply((res, req) => { res.on('close', closed); arrived() })
  const { post } = await start(t, {}, api.send)
  const { selected } = await (await post('/connections', { url: apis.OpenAI[0], models: 'chat-model', token: secret })).json()
  const page = new AbortController()
  const first = post('/shoot/scoped', scoped(selected), page.signal).catch(() => 'left')
  await reached
  assert.equal((await post('/shoot/scoped', scoped(selected))).status, 409)
  page.abort()
  assert.equal(await first, 'left')
  await stopped
  assert.equal(api.calls.length, 1)
})

test('a reply that stops halfway ends with the reason of the time limit', async t => {
  const server = http.createServer((_req, res) => { res.writeHead(200); res.write('{') }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => { server.closeAllConnections(); server.close() })
  const { body } = await longFetch('http://127.0.0.1:' + server.address().port, { method: 'POST', body: '{}', signal: AbortSignal.timeout(300) })
  await assert.rejects(new Response(body).text(), { name: 'TimeoutError' })
})

test('Gemini: chat and images go through the proxy, a refusal and a silent proxy are said in words', async t => {
  const timeout = AbortSignal.timeout
  t.mock.method(AbortSignal, 'timeout', () => timeout.call(AbortSignal, 1000))
  const seen = [], sockets = new Set()
  let silent = false
  const proxy = http.createServer().on('connect', (req, socket) => {
    sockets.add(socket)
    seen.push(req.url + ' ' + JSON.stringify(req.headers))
    if (!silent) socket.end('HTTP/1.1 407 Proxy Authentication Required\r\n\r\n')
  }).listen(0, '127.0.0.1')
  await once(proxy, 'listening')
  t.after(() => { for (const socket of sockets) socket.destroy(); proxy.close() })
  const asked = []
  const { post } = await start(t, {}, proxyFetch(async url => { asked.push(url); return { HTTPS_PROXY: 'http://127.0.0.1:' + proxy.address().port } }))
  const id = (await (await post('/connections', { url: apis.Google[0], models: 'gemini-helium', token: secret })).json()).selected
  const chat = () => post('/agent', { provider: id, model: 'gemini-helium', messages: [{ role: 'user', content: 'Hi' }], images: [] })
  const image = () => post('/shoot/scoped', scoped(id))
  for (const [send, status, words] of [[chat, 502, /Check the connection/], [image, 503, /Could not reach Google/]]) {
    const response = await send()
    assert.equal(response.status, status)
    assert.match((await response.json()).error, words)
  }
  silent = true
  for (const send of [chat, image]) assert.equal((await send()).status, 504)
  assert.equal(seen.length, 4)
  for (const line of seen) assert.match(line, /^generativelanguage\.googleapis\.com:443 /)
  assert.ok(asked.every(url => url.startsWith('https://generativelanguage.googleapis.com/')))
  assert.ok(!seen.join().includes(secret))
})

// The bodies follow the Gemini documents: OpenAI compatibility for the chat, the Interactions API for images.
test('Gemini: chat and images say what to do on every answer, keep working and hide the key', async t => {
  const timeout = AbortSignal.timeout
  t.mock.method(AbortSignal, 'timeout', () => timeout.call(AbortSignal, 1000))
  const log = captureLog(t), api = await fakeApi(t)
  // As in the program: the chat goes through fetch, images through longFetch.
  const { get, post } = await start(t, {}, (url, options) => url.endsWith('/chat/completions') ? fetch(api.origin + URL.parse(url).pathname, options) : api.send(url, options))
  const connect = async () => (await (await post('/connections', { url: apis.Google[0], models: 'gemini-helium', token: secret })).json()).selected
  let id = await connect()
  const chat = () => post('/agent', { provider: id, model: 'gemini-helium', messages: [{ role: 'system', content: 'Scene' }, { role: 'user', content: 'Hi' }], images: [jpeg.toString('base64')] })
  const image = () => post('/shoot/scoped', scoped(id))
  const says = async (send, reply, status, words) => {
    api.reply(reply)
    api.calls.length = 0
    const response = await send(), text = await response.text()
    assert.equal(response.status, status, text)
    assert.match(JSON.parse(text).error, words)
    assert.ok(!text.includes(secret))
    assert.equal(api.calls.length, 1)
  }
  const said = (content, finish_reason = 'stop', more = {}) => json({ object: 'chat.completion', choices: [{ index: 0, finish_reason, message: { role: 'assistant', ...(content === undefined ? {} : { content }), ...more } }] })
  const old = (code, status, message = 'x') => json([{ error: { code, status, message: message + ' ' + secret } }], code)
  const blocked = code => json({ error: { code, message: 'Request blocked. ' + secret } }, 400)
  const cut = res => { res.writeHead(200, { 'content-length': 5000 }); res.write('{"a"'); setTimeout(() => res.destroy(), 20) }

  // A thought signature next to the text changes nothing.
  api.reply(said('{"reply":"Yes"}', 'stop', { extra_content: { google: { thought_signature: 'abc' } } }))
  assert.deepEqual(await (await chat()).json(), { text: '{"reply":"Yes"}' })
  const [asked] = api.calls
  assert.equal(asked.path, '/v1beta/openai/chat/completions')
  assert.equal(asked.headers.authorization, 'Bearer ' + secret)
  assert.deepEqual(Object.keys(asked.body), ['model', 'messages'])
  assert.match(asked.body.messages.at(-1).content[1].image_url.url, /^data:image\/jpeg;base64,/)
  await says(chat, said(null, 'tool_calls', { tool_calls: [{ id: '1', type: 'function', function: { name: 'x', arguments: '{}' } }] }), 502, /returned no text\. Try again/)
  await says(chat, said(undefined), 502, /returned no text\. Try again/)
  await says(chat, json({}), 502, /returned no text/)
  await says(chat, said(undefined, 'content_filter'), 422, /declined the request\. Change the message/)
  await says(chat, old(400, 'INVALID_ARGUMENT', 'API key not valid. Please pass a valid API key.'), 502, /Check the key/)
  await says(chat, old(402, 'PAYMENT_REQUIRED'), 402, /balance/)
  await says(chat, old(403, 'PERMISSION_DENIED'), 502, /Check the key and the access/)
  await says(chat, old(401, 'UNAUTHENTICATED'), 502, /Check the key.* A new key can take a minute/)
  await says(chat, old(400, 'FAILED_PRECONDITION', 'User location is not supported for the API use.'), 502, /does not work in your country/)
  await says(chat, old(404, 'NOT_FOUND'), 502, /model may be retired\. Check the model settings/)
  await says(chat, old(429, 'RESOURCE_EXHAUSTED'), 429, /limit/)
  await says(chat, old(503, 'UNAVAILABLE'), 502, /not available right now\. Try again/)
  await says(chat, old(504, 'DEADLINE_EXCEEDED'), 504, /timed out/)
  await says(chat, cut, 502, /Check the connection/)
  await says(chat, () => {}, 504, /timed out/)

  const drawn = content => json({ status: 'completed', steps: [{ type: 'thought', content: [{ type: 'image', data: 'AAAA' }] }, { type: 'model_output', content }] })
  api.calls.length = 0
  api.reply(drawn([{ type: 'text', text: 'Here' }, { type: 'image', mime_type: 'image/png', data: base64 }]))
  const made = await image()
  assert.equal(made.status, 200)
  assert.deepEqual(Buffer.from(await made.arrayBuffer()), png)
  const { body } = api.calls[0]
  assert.equal(body.model, 'gemini-nano-banana-3')
  assert.deepEqual(body.input.map(part => part.type), ['text', 'image'])
  assert.deepEqual(body.response_format, { type: 'image', mime_type: 'image/png', aspect_ratio: '4:3', image_size: '2K', background: 'opaque' })
  await says(image, drawn([{ type: 'text', text: 'No' }]), 422, /Change the description/)
  for (const code of ['safety', 'image_safety', 'prohibited_content', 'image_prohibited_content', 'jailbreak', 'blocklist', 'content_blocked', 'recitation', 'image_recitation', 'image_other', 'no_image'])
    await says(image, blocked(code), 422, /Change the description/)
  await says(image, old(400, 'INVALID_ARGUMENT', 'API key not valid. Please pass a valid API key.'), 401, /Check the Google key/)
  await says(image, json({ error: { code: 'authentication', message: secret } }, 401), 401, /Check the Google key/)
  await says(image, json({ error: { code: 'permission_denied', message: secret } }, 403), 403, /access to this model/)
  await says(image, json({ error: { code: 'model_not_found', message: secret } }, 404), 403, /access to this model/)
  await says(image, json({ error: { code: 'rate_limit_exceeded', message: secret } }, 429), 429, /limit or balance.* A free key makes no images: turn on billing/)
  await says(image, old(400, 'FAILED_PRECONDITION', 'User location is not supported for the API use.'), 403, /does not work in your country/)
  await says(image, json({ error: { code: 'service_unavailable', message: secret } }, 503), 503, /overloaded\. Try again/)
  await says(image, cut, 502, /broke before the result/)
  await says(image, () => {}, 504, /did not reply in time/)

  // Nothing hangs: after all of it the same connection answers. Leaving removes the key, a new sign-in works.
  api.reply(said('OK'))
  assert.equal((await chat()).status, 200)
  const left = await (await post('/connections', { remove: id })).text()
  assert.deepEqual(JSON.parse(left).providers, [])
  assert.equal((await chat()).status, 400)
  id = await connect()
  assert.equal((await chat()).status, 200)
  const state = await (await get('/agent')).text()
  assert.ok(!(left + state + log.join('\n')).includes(secret))
  // The window promises the key only until Mogup quits: a new server knows nothing of it.
  assert.deepEqual((await (await (await start(t)).get('/agent')).json()).providers, [])
})
