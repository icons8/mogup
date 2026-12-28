import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { googleFonts, parseFaces } from '../../server/google-fonts.mjs'
import { studioServer } from '../../server.mjs'

const css = `/* latin */
@font-face { font-family: 'Lora'; font-style: italic; font-weight: 700; src: url(https://fonts.gstatic.com/s/lora/v37/abc-_1.woff2) format('woff2'); unicode-range: U+0000-00FF, U+0131; }`
const file = 's/lora/v37/abc-_1.woff2', font = Buffer.from('wOF2 and the rest')
const answer = url => new Response(url.includes('/css2') ? css : font)
async function bench(t, send) {
  const folder = await mkdtemp(join(tmpdir(), 'mogup-fonts-')), asked = []
  t.after(() => rm(folder, { recursive: true, force: true }))
  const request = async (url, options) => { asked.push({ url, options }); return send(url) }
  return { folder, asked, request, fonts: googleFonts({ folder, send: request }) }
}

test('only files of Google Fonts come out of its answer', () => {
  assert.deepEqual(parseFaces(css), [{ file, range: 'U+0000-00FF, U+0131' }])
  for (const bad of ['', css.replace('fonts.gstatic.com', 'example.com'), css.replace('abc-_1', '../../secret'), css.replace('U+0131', '<b>')])
    assert.throws(() => parseFaces(bad))
})
test('the list knows its fonts and nothing else', async t => {
  const { fonts } = await bench(t, answer)
  for (const name of ['Lora', 'Special Gothic', 'Special Gothic Condensed One', 'Noto Sans JP', 'Source Sans 3']) assert.equal(await fonts.known(name), true, name)
  for (const name of ['', 'lora', 'Lora|', 'Arial Black', 'const googleFontRows = ']) assert.equal(await fonts.known(name), false, name)
})
test('a file is downloaded once, says nothing about the person and works later without the network', async t => {
  const { fonts, asked, folder } = await bench(t, answer)
  await Promise.all([fonts.faces('Lora', '700i'), fonts.faces('Lora', '700i'), fonts.file(file), fonts.file(file)])
  assert.deepEqual(asked.map(a => a.url).sort(), ['https://fonts.googleapis.com/css2?family=Lora:ital,wght@1,700', 'https://fonts.gstatic.com/' + file])
  for (const { options } of asked) {
    assert.deepEqual(Object.keys(options.headers), ['User-Agent'])
    assert.equal(options.credentials + options.referrerPolicy + options.redirect, 'omitno-referrererror')
  }
  assert.equal((await readdir(folder)).length, 2)
  const later = googleFonts({ folder, send: async () => { throw TypeError('offline') } })
  assert.equal((await later.faces('Lora', '700i')).length, 1)
  assert.deepEqual(await later.file(file), font)
})
test('a cut or foreign answer is not kept, and a damaged file is downloaded again', async t => {
  let body = Buffer.alloc(0)
  const { fonts, folder } = await bench(t, () => new Response(body))
  await assert.rejects(fonts.file(file))
  assert.deepEqual(await readdir(folder), [])
  body = font
  await fonts.file(file)
  await writeFile(join(folder, (await readdir(folder))[0]), 'cut')
  assert.deepEqual(await fonts.file(file), font)
})
test('a folder that cannot be written does not take the font away', async t => {
  const { folder, request } = await bench(t, answer)
  await writeFile(join(folder, 'busy'), '')
  assert.deepEqual(await googleFonts({ folder: join(folder, 'busy'), send: request }).file(file), font)
})
test('the server answers only for known names, styles and addresses', async t => {
  const { folder, asked, request } = await bench(t, answer)
  const server = studioServer({}, fetch, null, { fontFolder: folder, fontRequest: request })
  await new Promise(done => server.listen(0, '127.0.0.1', done))
  t.after(() => { server.closeAllConnections(); server.close() })
  const at = 'http://127.0.0.1:' + server.address().port
  const ask = (body, headers = {}) => fetch(at + '/fonts', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: at, ...headers }, body: JSON.stringify(body) })
  for (const body of [{}, { family: 'Unknown font', style: '400' }, { family: 'Lora', style: '450' }, { family: ['Lora'], style: '400' }]) assert.ok((await ask(body)).status >= 400, JSON.stringify(body))
  assert.ok((await ask({ family: 'Lora', style: '400' }, { Origin: 'https://example.com' })).status >= 400)
  assert.ok((await fetch(at + '/fonts/s/lora/v37/..%2f..%2fserver.mjs')).status >= 400)
  assert.deepEqual(asked, [])
  assert.deepEqual(await (await ask({ family: 'Lora', style: '700i' })).json(), [{ file, range: 'U+0000-00FF, U+0131' }])
  const got = await fetch(at + '/fonts/' + file)
  assert.equal(got.headers.get('content-type'), 'font/woff2')
  assert.deepEqual(Buffer.from(await got.arrayBuffer()), font)
})
