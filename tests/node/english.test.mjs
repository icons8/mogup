import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync, readdirSync} from 'node:fs'
import english from '../../qa/english.cjs'
const root = new URL('../../', import.meta.url)
const read = file => readFileSync(new URL(encodeURI(file), root), 'utf8')
const {messages} = english.dictionaries.en

test('the repository has no Russian text', t => {
  let files
  try { files = execFileSync('git', ['ls-files', '-z'], {cwd: root, encoding: 'utf8', stdio: ['ignore','pipe','ignore']}).split('\0').filter(Boolean) }
  catch { return t.skip('needs a git checkout') }
  const cyrillic = /[\u0400-\u04ff]/, found = []
  for (const file of files) {
    // Translations of the interface.
    if (/^i18n\/[\w-]+\.json$/.test(file)) continue
    if (cyrillic.test(file)) found.push(file + ': file name')
    let text
    try { text = read(file) } catch (error) { if (error.code === 'ENOENT') continue; throw error }
    if (text.includes('\0')) continue
    text.split('\n').forEach((line, i) => { if (cyrillic.test(line)) found.push(file + ':' + (i + 1)) })
  }
  assert.deepEqual(found, [])
})
test('every message key used in the interface is in the English dictionary, and no key is left over', () => {
  const sources = ['mcp-contract.js', ...readdirSync(new URL('src/', root)).filter(name => name.endsWith('.js') && name !== 'i18n.js').map(name => 'src/' + name), 'ui-kits/StudioComposer.jsx']
  const used = new Set([...read('index.html').matchAll(/data-i18n-label="([^"]+)"/g)].map(match => match[1])), missing = []
  for (const file of sources) for (const [, key] of read(file).matchAll(/\b(?:tr|english)\('([^']*)'/g)) {
    used.add(key)
    if (!Object.hasOwn(messages, key)) missing.push(file + ': ' + key)
  }
  assert.deepEqual(missing, [])
  assert.deepEqual(Object.keys(messages).filter(key => !used.has(key)), [])
})
test('other dictionaries translate known keys and keep their parameters', () => {
  const params = message => [...new Set(Object.values(typeof message === 'string' ? {message} : message).flatMap(text => text.match(/\{\w+\}/g) || []))].sort()
  for (const file of readdirSync(new URL('i18n/', root)).filter(name => name.endsWith('.js') && name !== 'en.js')) {
    Function('addLanguage', read('i18n/' + file))((code, dictionary) => {
      assert.equal(code + '.js', file)
      assert(dictionary.name, file + ' has no name')
      for (const [key, message] of Object.entries(dictionary.messages)) {
        assert(Object.hasOwn(messages, key), file + ': unknown key ' + key)
        assert.deepEqual(params(message), params(messages[key]), file + ': ' + key)
      }
    })
    assert(read('index.html').includes('src="i18n/' + file + '"'), file + ' is not in index.html')
  }
})
test('every model has its size in the dictionary, and a sketch of the agent names its parts with known words', () => {
  const code = ['assets/geometry.js', 'assets/garments.js', 'assets/products.js', 'src/products.js'].map(read)
  const {products, readDesign} = Function('window', [...code, 'const rad = Math.PI/180, tau = Math.PI*2, retiredModels = {}, formats = {}\nreturn {products, readDesign}'].join('\n'))(globalThis)
  assert.deepEqual(Object.keys(products).filter(id => !Object.hasOwn(english.dictionaries.en.sizes, id)), [])
  const known = new Set(Object.values(products).flatMap(p => p.parts || []))
  const sketches = [
    {shape: 'card', style: 'envelope', size: [162, 114, 1]}, {shape: 'card', style: 'sticker', size: [100, 70, .2]},
    {shape: 'book', binding: 'staple', size: [210, 210, 2]}, {shape: 'badge', size: [90, 120, 1]},
  ].map(raw => readDesign({name: 'New thing', ...raw}))
  assert(sketches.every(Boolean))
  assert.deepEqual(sketches.flatMap(p => p.parts || []).filter(name => !known.has(name)), [])
})
test('the part names of everything the agent can build are translated', () => {
  const lists = [...read('src/products.js').matchAll(/\bparts: (\['[^\]]*\])/g)].flatMap(m => [...m[1].matchAll(/'([^']+)'/g)].map(n => n[1]))
  // The part names of the catalog are in the list as a whole, others are named in translate.js.
  const own = read('src/flow.js').match(/^  parts\[p\.id\]=[^]*?\n  if /m)[0] + read('src/translate.js').match(/^const interfaceNames = [^]*?\n\}\)\(\)/m)[0]
  const listed = new Set([...[...own.matchAll(/'([^']+)'/g)].map(m => m[1]), ...JSON.stringify(readdirSync(new URL('model-lab/products/', root)).filter(f => f.endsWith('.json')).map(f => JSON.parse(read('model-lab/products/' + f)).parts || [])).match(/[^"[\],]+/g)])
  assert(lists.includes('Trim'))
  assert.deepEqual(lists.filter(name => !listed.has(name)), [])
})
test('messages with a count and parameters', () => {
  assert.equal(english.tr('export.download', {count: 1}), 'Download 1 file')
  assert.equal(english.tr('export.download', {count: 3}), 'Download 3 files')
  assert.equal(english.tr('export.frameOf', {number: 2, total: 5}), 'Frame 2 of 5')
})
