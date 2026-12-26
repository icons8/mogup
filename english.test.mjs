import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync, readdirSync} from 'node:fs'
import english from './qa/english.cjs'
const root = new URL('.', import.meta.url)
const read = file => readFileSync(new URL(encodeURI(file), root), 'utf8')
const {messages} = english.dictionaries.en

test('the repository has no Russian text', t => {
  let files
  try { files = execFileSync('git', ['ls-files', '-z'], {cwd: root, encoding: 'utf8', stdio: ['ignore','pipe','ignore']}).split('\0').filter(Boolean) }
  catch { return t.skip('needs a git checkout') }
  const cyrillic = /[\u0400-\u04ff]/, found = []
  for (const file of files) {
    if (cyrillic.test(file)) found.push(file + ': file name')
    let text
    try { text = read(file) } catch (error) { if (error.code === 'ENOENT') continue; throw error }
    if (text.includes('\0')) continue
    text.split('\n').forEach((line, i) => { if (cyrillic.test(line)) found.push(file + ':' + (i + 1)) })
  }
  assert.deepEqual(found, [])
})
test('every message key used in the interface is in the English dictionary, and no key is left over', () => {
  const sources = [...readdirSync(root).filter(name => name.endsWith('.js') && name !== 'i18n.js'), 'ui-kits/StudioComposer.jsx']
  const used = new Set([...read('index.html').matchAll(/data-i18n-label="([^"]+)"/g)].map(match => match[1])), missing = []
  for (const file of sources) for (const [, key] of read(file).matchAll(/\btr\('([^']*)'/g)) {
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
test('messages with a count and parameters', () => {
  assert.equal(english.tr('export.download', {count: 1}), 'Download 1 file')
  assert.equal(english.tr('export.download', {count: 3}), 'Download 3 files')
  assert.equal(english.tr('export.frameOf', {number: 2, total: 5}), 'Frame 2 of 5')
})
