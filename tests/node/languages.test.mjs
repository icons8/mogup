import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { isLanguageFile, LANGUAGE_LIMIT } from '../../server/languages.mjs'
import { studioServer } from '../../server.mjs'

async function start(t, open = async () => '') {
  const base = await mkdtemp(join(tmpdir(), 'mogup-languages-')), folder = join(base, 'languages'), opened = []
  const server = studioServer({}, fetch, null, { languages: { folder, open: path => { opened.push(path); return open(path) } } }).listen(0, '127.0.0.1')
  t.after(async () => { server.close(); await rm(base, { recursive: true, force: true }) })
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  // fetch() tidies up a path like /languages/../x, a plain request sends it as it is.
  const ask = (method, path, body, headers = {}) => new Promise((resolve, reject) => {
    const call = request({ host: '127.0.0.1', port: server.address().port, method, path, headers: { ...method !== 'GET' && { origin }, ...body != null && { 'content-type': 'application/json' }, ...headers } }, async response => {
      const chunks = []
      for await (const chunk of response) chunks.push(chunk)
      resolve({ status: response.statusCode, text: Buffer.concat(chunks).toString() })
    })
    call.on('error', reject)
    call.end(body)
  })
  return { ask, folder, base, opened }
}

test('a file is named by the code of its language', () => {
  for (const name of ['ru.json', 'pt-BR.json', 'zh-Hans.json', 'fil.json', 'es-419.json']) assert(isLanguageFile(name), name)
  for (const name of ['en.json', 'russian.json', 'RU.json', 'pt-br.json', 'ru.js', 'ru.json.txt', '.json', '../ru.json', 'ru/x.json', 'ru\\x.json', 'ru .json', 'ru%2f.json']) assert(!isLanguageFile(name), name)
})
test('a file is written, listed, read and deleted', async t => {
  const { ask, folder } = await start(t), list = async () => { const { own, skipped } = JSON.parse((await ask('GET', '/languages')).text); return [own, skipped] }
  assert.deepEqual(await list(), [[], []])
  assert.equal((await ask('POST', '/languages/ru.json', '{"a":1}')).status, 200)
  assert.deepEqual([await list(), await readdir(folder)], [[['ru'], []], ['ru.json']])
  assert.equal((await ask('GET', '/languages/ru.json')).text, '{"a":1}')
  assert.equal((await ask('DELETE', '/languages/ru.json')).status, 200)
  assert.deepEqual([await list(), (await ask('GET', '/languages/ru.json')).status], [[[], []], 404])
})
test('other files, links and too large files are not read', async t => {
  const { ask, folder, base } = await start(t)
  await mkdir(join(folder, 'fr.json'), { recursive: true })
  await writeFile(join(base, 'secret'), 'secret')
  await symlink(join(base, 'secret'), join(folder, 'de.json'))
  await writeFile(join(folder, 'russian.json'), '{}')
  await writeFile(join(folder, 'notes.txt'), '')
  await writeFile(join(folder, 'es.json'), ' '.repeat(LANGUAGE_LIMIT + 1))
  const { own, skipped } = JSON.parse((await ask('GET', '/languages')).text)
  assert.deepEqual([own, skipped], [[], [{ name: 'es.json', large: true }, { name: 'russian.json' }]])
  for (const name of ['de.json', 'fr.json', 'es.json', 'russian.json', '../secret', '..%2fsecret', '%2e%2e/secret', 'en.json']) assert.equal((await ask('GET', '/languages/' + name)).status, 404, name)
  // Writing puts a file in place of the link and leaves alone what the link led to.
  assert.equal((await ask('POST', '/languages/de.json', '{}')).status, 200)
  assert.equal(await readFile(join(base, 'secret'), 'utf8'), 'secret')
  assert.equal((await ask('POST', '/languages/it.json', ' '.repeat(LANGUAGE_LIMIT + 1))).status, 413)
  assert.equal((await ask('POST', '/languages/../secret', '{}')).status, 404)
  assert(!(await readdir(folder)).includes('it.json'))
})
test('only the page itself reaches the folder', async t => {
  const { ask, folder, opened } = await start(t)
  await mkdir(folder)
  await writeFile(join(folder, 'ru.json'), '{}')
  const other = { origin: 'https://example.org' }
  for (const [method, path, body] of [['GET', '/languages/ru.json'], ['POST', '/languages'], ['POST', '/languages/ru.json', 'x'], ['DELETE', '/languages/ru.json']]) assert.equal((await ask(method, path, body, other)).status, 403, method + path)
  assert.equal((await ask('GET', '/languages', null, { 'sec-fetch-site': 'cross-site' })).status, 403)
  assert.equal((await ask('POST', '/languages/ru.json', 'x', { 'content-type': 'text/plain' })).status, 415)
  assert.deepEqual([await readFile(join(folder, 'ru.json'), 'utf8'), opened], ['{}', []])
})
test('the button opens the folder of languages and makes it first', async t => {
  const { ask, folder, opened } = await start(t)
  assert.equal((await ask('POST', '/languages', '{"path":"/etc"}')).status, 200)
  assert.deepEqual([opened, await readdir(folder)], [[folder], []])
  const broken = await start(t, async () => 'No program')
  assert.equal((await broken.ask('POST', '/languages')).status, 500)
})
test('without the desktop app there is no folder', async t => {
  const server = studioServer({}, fetch).listen(0, '127.0.0.1')
  t.after(() => server.close())
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  const { own, shipped } = await (await fetch(origin + '/languages')).json()
  assert.deepEqual([own, Array.isArray(shipped)], [null, true])
  assert.equal((await fetch(origin + '/languages', { method: 'POST', headers: { origin } })).status, 404)
})
