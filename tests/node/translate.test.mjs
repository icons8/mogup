import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { once } from 'node:events'
import { isLanguageFile, LANGUAGE_LIMIT } from '../../server/languages.mjs'
import { studioServer } from '../../server.mjs'

const read = file => readFileSync(new URL('../../' + file, import.meta.url), 'utf8')
// The interface files with a storage of their own and an agent that answers from a list.
// disk: the folder of languages and the files that come with Mogup, {own: {code: text}, shipped: {code: text}}. Without it the page has no folder.
function page(store = {}, agent = {}, disk) {
  const file = path => path === '/languages' ? disk && JSON.stringify({ own: Object.keys(disk.own), shipped: Object.keys(disk.shipped || {}), skipped: disk.skipped || [] })
    : (path.startsWith('/i18n/') ? disk?.shipped : disk?.own)?.[path.match(/([\w-]+)\.json$/)[1]]
  class XMLHttpRequest {
    open(method, path) { this.path = path }
    send() { const text = file(this.path); this.responseText = text ?? ''; this.status = text == null ? 404 : 200 }
  }
  const fetch = async (path, { method, body }) => {
    const code = path.match(/([\w-]+)\.json$/)[1]
    if (agent.full) return { ok: false }
    if (method === 'DELETE') delete disk.own[code]
    else disk.own[code] = body
    return { ok: true }
  }
  const localStorage = {
    get length() { return Object.keys(store).length }, key: i => Object.keys(store)[i], getItem: key => store[key] ?? null,
    setItem(key, value) { if (agent.full && key.startsWith('mogup-translation:')) throw Error('QuotaExceededError'); store[key] = String(value) }, removeItem(key) { delete store[key] },
  }
  const document = { documentElement: { toggleAttribute(name, on) { this[name] = on } }, addEventListener() {}, querySelectorAll: () => [] }
  const lists = 'kinds,parts,popularObjects,products,bgNames,views,finishes,viewProfiles,efforts,backMarkets,finishCatalog,textilePresets,paperFinishPresets,categories,folders,collectionTitles,glassLabels,samples,sets,variants,effects,looks,photoStyles,studioMaps'.split(',')
  const values = lists.map(name => ({ bgNames: ['Sage'], studioMaps: { roomtone: { name: 'Neutral fill' } },kinds: { box: 'Box' }, folders: { p: 'My things' }, collectionTitles: ['Stationery and merch'], glassLabels: { acid: 'Frosted' } })[name] || [])
  const toasts = []
  const result = Function('XMLHttpRequest', 'fetch', 'document', 'localStorage', 'navigator', 'dlg', '$', 'postAgent', 'connections', 'modelIndex', 'services', 'accounts', 'toast', 'esc', 'redraw', 'showModel', 'icon', ...lists,
    read('src/i18n.js') + read('i18n/en.js') + read('src/translate.js') +
    '\nreturn {addLanguage,html:document.documentElement,tr,builtInName,english,storedLabel,dictionaries,checkTranslation,loadTranslation,readTranslation,savedTranslations,setLanguage,translationIds,translationSource,translationState,translationParts,translationRequest,translationReply,translationCost,findLanguage,runTranslation,sourceHash,parseTranslation,translationText,translationSource,sentTranslation,sendPage,languagePanel,switchLanguage,deleteLanguage,undeleteLanguage,get language(){return language},get problem(){return translationProblem},get translating(){return translating}}')(
    XMLHttpRequest, fetch, document, localStorage, { languages: ['en-US'], onLine: true }, { open: false, addEventListener() {} }, () => null, async (body, path, media, signal) => {
      signal.throwIfAborted()
      return agent.answer(JSON.parse(body), signal)
    }, agent.connections || [{ provider: 'codex', name: 'ChatGPT', model: 'm', levels: ['low', 'high'] }], 0, { profiles: [] },
    { gpt: { provider: 'codex', name: 'ChatGPT' }, claude: { provider: 'claude', name: 'Claude Code' } }, text => toasts.push(text), text => String(text).replace(/</g, '&lt;'), () => {}, () => {}, () => '', ...values)
  return Object.assign(result, { store, toasts })
}
// Translates every line to itself with a mark in front, in the forms that were asked for.
const linesOf = body => Object.assign({}, ...Object.values(JSON.parse(body.messages[0].content.split('\n\n').at(-1))))
const formsOf = body => body.messages[0].content.match(/exactly these forms: ([a-z, ]+)\./)[1].split(', ')
const echo = change => body => JSON.stringify(Object.fromEntries(Object.entries(linesOf(body)).map(([n, line]) => {
  const value = typeof line === 'string' ? '~' + line : Object.fromEntries(formsOf(body).map(form => [form, '~' + line.other]))
  return [n, change ? change(value, line, n) : value]
})))

test('a line from an agent passes only when it is plain text with the same parameters', () => {
  const { checkTranslation: check } = page()
  assert.equal(check('Close', 'Schließen', 'de'), 'Schließen')
  for (const bad of ['', '  ', 7, null, ['x'], { other: 'x' }, '<b>Zu</b>', 'a & b', 'x &lt; y', '$&', '`x`', 'a\\b', 'line\nline', 'a\u202eb', '\u200b', '\u200d', '\u3164', '\u2800', 'Zu\u{e0041}', 'x'.repeat(200), '{name} zu', '{'])
    assert.equal(check('Close', bad, 'de'), null, String(bad))
  assert.equal(check('Rename {name}', '{name} umbenennen', 'de'), '{name} umbenennen')
  for (const bad of ['Umbenennen', '{nom} umbenennen', '{name} {name}', '{name} {x}']) assert.equal(check('Rename {name}', bad, 'de'), null, bad)
  assert.equal(check('A "b"', 'Ein "b" d\'a', 'de'), 'Ein “b” d’a')
  assert.equal(check('Version ', 'Fassung', 'de'), 'Fassung ')
  for (const [code, line] of [['km', '\u1794\u17b7\u1791\u200b\u1794\u17b7\u1791'], ['fa', '\u0645\u06cc\u200c\u0628\u0646\u062f\u062f'], ['de', 'Schlie\u00adßen']]) assert.equal(check('Close', line, code), line)
})
test('brands, formats and keys stay as they are', () => {
  const { checkTranslation: check } = page()
  assert.equal(check('Open Blender', 'Mixer öffnen', 'de'), null)
  assert.equal(check('Open Blender', 'Blender öffnen', 'de'), 'Blender öffnen')
  assert.equal(check('Save as PNG', 'Als Bild sichern', 'de'), null)
  assert.equal(check('Press Esc', 'Druck Flucht', 'de'), null)
})
test('plural forms are those of the language', () => {
  const { checkTranslation: check } = page(), source = { one: '{count} frame', other: '{count} frames' }
  // Russian for “frame” with 1, 2 and 5.
  const [one, few, many] = ['\u043a\u0430\u0434\u0440', '\u043a\u0430\u0434\u0440\u0430', '\u043a\u0430\u0434\u0440\u043e\u0432']
  const russian = { one: '{count} ' + one, few: '{count} ' + few, many: '{count} ' + many, other: '{count} ' + few }
  assert.deepEqual(check(source, russian, 'ru'), russian)
  assert.equal(check(source, { one: russian.one, other: russian.other }, 'ru'), null)
  assert.equal(check(source, '{count} Rahmen', 'de'), null)
  assert.equal(check(source, { ...russian, few: few }, 'ru'), null)
  const mogup = page()
  mogup.dictionaries.en.messages['test.frames'] = source
  mogup.dictionaries.ru = { name: 'ru', messages: { 'test.frames': russian }, names: {} }
  mogup.setLanguage('ru')
  assert.deepEqual([1, 2, 5, 11, 21, 104].map(count => mogup.tr('test.frames', { count }).split(' ')[1]), [one, few, many, many, one, few])
})
test('the language is found by its name in English, in itself and by its code', () => {
  const { findLanguage: find } = page()
  for (const [text, code] of Object.entries({ German: 'de', deutsch: 'de', ' DE ': 'de', 'Espa\u00f1ol': 'es', espanol: 'es', '\u0440\u0443\u0441\u0441\u043a\u0438\u0439': 'ru', '\u65e5\u672c\u8a9e': 'ja', Farsi: 'fa', 'Brazilian Portuguese': 'pt-BR' }))
    assert.deepEqual(find(text), [code], text)
  assert.deepEqual(find('Chinese'), ['zh-Hans', 'zh-Hant'])
  for (const none of ['', 'Germn', '<b>', '123']) assert.deepEqual(find(none), [], none)
})
test('a whole translation is saved, shown and still there after a restart', async () => {
  const bodies = [], mogup = page({}, { answer: body => { bodies.push(body); return echo()(body) } })
  await mogup.runTranslation('de')
  assert.equal(mogup.problem, null)
  const state = mogup.translationState('de')
  assert.deepEqual([state.done, state.fresh.length], [true, 0])
  // The echo keeps every rule, so a line that fails here could never be translated.
  assert.deepEqual(state.failed, [])
  assert.equal(mogup.toasts.length, 1)
  assert(bodies.every(body => body.translation === true && body.effort === 'low' && Object.keys(body).sort().join() === 'effort,messages,model,provider,translation'))
  mogup.setLanguage('de')
  assert.equal(mogup.tr('hdri.save'), '~' + mogup.english('hdri.save'))
  assert.equal(mogup.builtInName('Box'), '~Box')
  assert.equal(mogup.storedLabel(mogup.english('app.original')), '~Original')
  const again = page(mogup.store)
  assert.equal(again.language, 'de')
  assert.equal(again.tr('hdri.save'), mogup.tr('hdri.save'))
})
test('an interrupted translation goes on from the same place and does not touch the chosen language', async () => {
  let asked = 0
  const agent = { answer: body => { if (++asked === 4) throw new TypeError('fetch failed'); return echo()(body) } }, mogup = page({}, agent)
  await mogup.runTranslation('de')
  assert.deepEqual([mogup.problem.kind, mogup.language, mogup.translationState('de').done], ['connection', 'en', false])
  const left = mogup.translationState('de').fresh.length, total = mogup.translationIds().length, sent = []
  assert(left < total && left > 0)
  const again = page(mogup.store, { answer: body => { sent.push(...Object.keys(linesOf(body))); return echo()(body) } })
  await again.runTranslation('de')
  assert.equal(sent.length, left)
  assert.equal(again.translationState('de').done, true)
})
test('rubbish, an extra number, a tag and a lost parameter', async () => {
  const silent = page({}, { answer: () => 'Sorry, I cannot do that.' })
  await silent.runTranslation('de')
  assert.deepEqual([silent.problem.kind, silent.readTranslation('de')], ['silent', null])
  const broken = echo((value, line, n) => n === '1' ? '<img src=x onerror=alert(1)>' : typeof line === 'string' && line.includes('{') ? value.replace(/\{\w+\}/, '') : value)
  const mogup = page({}, { answer: body => 'Here it is:\n' + JSON.stringify({ ...JSON.parse(broken(body)), 9999: 'extra', __proto__x: 'y', 'hdri.save': 'hacked' }) + '\nDone.' })
  await mogup.runTranslation('de')
  const state = mogup.translationState('de')
  assert(state.done && state.failed.length > 0)
  assert(!JSON.stringify(mogup.store).match(/onerror|"extra"|hacked/))
  mogup.setLanguage('de')
  for (const id of state.failed.filter(id => id[0] === 'm')) assert.equal(mogup.dictionaries.de.messages[id.slice(2)], undefined)
})
test('a limit, a full disk and a double click', async () => {
  const limit = page({}, { answer: () => { throw Object.assign(Error('no'), { status: 429, until: '3pm' }) } })
  await limit.runTranslation('de')
  assert.deepEqual([limit.problem.kind, limit.problem.until], ['limit', '3pm'])
  const full = page({}, { full: true, answer: echo() })
  await full.runTranslation('de')
  assert.deepEqual([full.problem.kind, full.savedTranslations()], ['disk', []])
  let asked = 0
  const twice = page({}, { answer: body => { asked++; return echo()(body) } })
  await Promise.all([twice.runTranslation('de'), twice.runTranslation('de')])
  assert.equal(asked, twice.translationParts(twice.translationIds()).length)
})
test('after an update only the new and the changed lines are asked for', async () => {
  const first = page({}, { answer: echo() })
  await first.runTranslation('de')
  const saved = JSON.parse(first.store['mogup-translation:de'])
  delete saved.messages['hdri.save']
  delete saved.english['m:hdri.save']
  saved.english['m:app.frames'] = saved.english['m:app.frames'].replace(/^\w+/, 'old')
  first.store['mogup-translation:de'] = JSON.stringify(saved)
  first.store['mogup-language'] = 'de'
  let lines = []
  const next = page(first.store, { answer: body => { lines.push(...Object.values(linesOf(body))); return echo()(body) } })
  assert.deepEqual(next.translationState('de').fresh.sort(), ['m:app.frames', 'm:hdri.save'])
  assert.equal(next.tr('hdri.save'), next.english('hdri.save'))
  await next.runTranslation('de')
  assert.equal(lines.length, 2)
  assert.equal(next.translationState('de').fresh.length, 0)
})
test('saved data is checked again when it is read', () => {
  const { sourceHash, dictionaries } = page(), line = dictionaries.en.messages['hdri.save']
  const mogup = page({ 'mogup-language': 'de', 'mogup-translation:de': JSON.stringify({ done: true, strings: { 'm:hdri.save': [sourceHash(line), '<script>'], 'm:__proto__': ['x', 'y'], 'm:none': ['x', 'y'] } }) })
  assert.equal(mogup.tr('hdri.save'), line)
  for (const text of ['', '{', '[]', 'null', '4', '{"strings":4}', '{"messages":[1],"names":null,"english":"x"}', '{"messages":{"__proto__":{"hdri.save":"x"}}}'])assert.equal(page({ 'mogup-language': 'de', 'mogup-translation:de': text }).tr('hdri.save'), line)
})
const german = text => ({ 'mogup-language': 'de', ...text && { 'mogup-translation:de': text } })
const file = (...rows) => ['{', '  "messages": {', ...rows, '  }', '}'].join('\n')
test('a file made by hand is a language, and what it leaves out is in English', () => {
  const mogup = page(german(), {}, { own: { de: '\ufeff' + file('    "hdri.save": "Sichern"') } })
  assert.deepEqual([mogup.language, mogup.tr('hdri.save'), mogup.tr('app.original')], ['de', 'Sichern', 'Original'])
  assert.deepEqual(mogup.dictionaries.de.problems, [])
  const state = mogup.translationState('de')
  assert.deepEqual([state.done, state.fresh.length, state.failed.length], [true, 0, mogup.translationIds().length - 1])
  // The same data in one line, as a program would write it.
  assert.equal(page(german(), {}, { own: { de: '{"messages":{"hdri.save":"Sichern"}}' } }).tr('hdri.save'), 'Sichern')
})
test('a mistake in a file names its line, and the other lines work', () => {
  const rows = ['    "hdri.save": "Sichern",', '    "app.original": "Urbild",', '    "hdri.close": "Zu"']
  const problems = (...changed) => {
    const mogup = page(german(), {}, { own: { de: file(...changed) } })
    return [mogup.tr('hdri.save'), mogup.dictionaries.de.problems.map(problem => problem.line), mogup.languagePanel().match(/<strong>(.*?)<\/strong><small role="status">(.*?)<\/small>/)?.slice(1)]
  }
  assert.deepEqual(problems('    "hdri.save": "Sichern",', '    "app.original": "Ur"bild",', rows[2]), ['Sichern', [4], ['1 line in de.json is not used', 'Line 4: check the quotes and commas']])
  assert.deepEqual(problems(rows[0], rows[1].slice(0, -1), rows[2])[1], [4])
  assert.deepEqual(problems(rows[0], rows[2] + ',')[1], [4])
  assert.deepEqual(problems(rows[0], '    "no.such": "x"').slice(1), [[4], ['1 line in de.json is not used', 'Line 4: Mogup has no such text']])
  assert.deepEqual(problems(rows[0], '    "app.original": "<b>x</b>"')[2][1], 'Line 4: empty, too long or with HTML signs')
  const key = Object.entries(page().dictionaries.en.messages).find(([, line]) => typeof line === 'string' && /\{name\}/.test(line) && !line.includes('{count}'))[0]
  assert.equal(problems(rows[0], '    ' + JSON.stringify(key) + ': "Name"')[2][1], 'Line 4: {name} is missing')
  assert.equal(problems(rows[0], '    ' + JSON.stringify(key) + ': "{name} {x}"')[2][1], 'Line 4: {x} is not in the English text')
  assert.deepEqual(problems(rows[0], '', '    "app.frames": {', '      "one": "{count} Bild"', '    }').slice(1), [[5], ['1 line in de.json is not used', 'Line 5: needs the forms one, other']])
  // Plural forms that are not closed do not take the next lines with them.
  assert.deepEqual(problems('    "app.frames": {', '      "one": "{count} Bild",', '      "other": "{count} Bilder"', ...rows).slice(0, 2), ['Sichern', [3]])
  assert.match(problems(rows[0], ...Array.from({ length: 5 }, (_, i) => '    "no.' + i + '": "x"' + (i < 4 ? ',' : '')))[2][1], /^(Line \d: Mogup has no such text<br>){3}and 2 more$/)
  // The key of a line goes to the page too.
  assert(!page(german(), {}, { own: { de: '{"messages":{"<img src=x>":"x"}}' } }).languagePanel().includes('<img'))
  for (const text of ['', 'Hallo', '{}', '[]']) assert.match(page(german(), {}, { own: { de: text } }).languagePanel(), /de\.json is not used/, text)
})
test('the file of the agent can be edited by hand and goes on from there', async () => {
  const disk = { own: {} }, mogup = page({}, { answer: echo() }, disk)
  await mogup.runTranslation('de')
  assert.deepEqual([mogup.translationState('de').fresh, Object.keys(mogup.store).filter(key => key.startsWith('mogup-translation'))], [[], []])
  const saved = mogup.parseTranslation(disk.own.de)
  assert.equal(mogup.translationText(saved), disk.own.de)
  disk.own.de = disk.own.de.replace(JSON.stringify('~' + mogup.english('hdri.save')), '"Sichern"')
  mogup.switchLanguage('de')
  assert.equal(mogup.tr('hdri.save'), 'Sichern')
  assert.deepEqual([mogup.translationState('de').fresh, mogup.dictionaries.de.problems], [[], []])
})
test('translations from the browser storage move to the folder, and a file there is not replaced', async () => {
  const { sourceHash, english } = page(), old = JSON.stringify({ done: true, strings: { 'm:hdri.save': [sourceHash(english('hdri.save')), 'Sichern'], 'm:app.original': [sourceHash(english('app.original'))] } })
  const disk = { own: {} }, mogup = page(german(old), {}, disk)
  assert.equal(mogup.tr('hdri.save'), 'Sichern')
  await new Promise(setImmediate)
  assert.equal(mogup.store['mogup-translation:de'], undefined)
  const strings = mogup.parseTranslation(disk.own.de).strings
  assert.deepEqual([strings['m:hdri.save'][1], strings['m:app.original'].length], ['Sichern', 1])
  assert.equal(page(german(), {}, disk).tr('hdri.save'), 'Sichern')
  const kept = { own: { de: file('    "hdri.save": "Behalten"') } }
  assert.equal(page(german(old), {}, kept).tr('hdri.save'), 'Behalten')
  await new Promise(setImmediate)
  assert.match(kept.own.de, /Behalten/)
  const full = page(german(old), { full: true }, { own: {} })
  await new Promise(setImmediate)
  assert.equal(full.store['mogup-translation:de'], old)
})
test('the own file is over the one that comes with Mogup, and deleting it can be undone', async () => {
  const disk = { own: { de: file('    "hdri.save": "Meins"') }, shipped: { de: file('    "hdri.save": "Sichern",', '    "app.original": "Urbild"') } }
  const mogup = page(german(), {}, disk), text = disk.own.de
  assert.deepEqual([mogup.tr('hdri.save'), mogup.tr('app.original')], ['Meins', 'Urbild'])
  await mogup.deleteLanguage()
  assert.deepEqual([mogup.language, disk.own.de], ['en', undefined])
  mogup.switchLanguage('de')
  assert.equal(mogup.tr('hdri.save'), 'Sichern')
  await mogup.deleteLanguage()
  const other = { own: { de: text } }, again = page(german(), {}, other)
  await again.deleteLanguage()
  await again.undeleteLanguage()
  assert.deepEqual([again.language, other.own.de], ['de', text])
})
test('GitHub gets the checked lines of the interface and nothing else', () => {
  const disk = { own: { de: file('    "hdri.save": "Sichern"').replace('{', '{\n  "author": "Jane, /Users/jane",') } }, mogup = page(german(), {}, disk)
  assert.match(mogup.languagePanel(), /data-language="send"/)
  const sent = mogup.sentTranslation('de')
  assert.deepEqual([JSON.parse(sent).messages, Object.keys(JSON.parse(sent))], [{ 'hdri.save': 'Sichern' }, ['messages', 'names', 'sizes', 'english']])
  assert.equal(mogup.sendPage('de'), 'https://github.com/icons8/mogup/new/main?filename=i18n%2Fde.json')
  const shipped = page(german(), {}, { ...disk, shipped: { de: file('    "app.original": "Urbild"') } })
  assert.equal(shipped.sendPage('de'), 'https://github.com/icons8/mogup/edit/main/i18n/de.json')
  assert.deepEqual(JSON.parse(shipped.sentTranslation('de')).messages, { 'hdri.save': 'Sichern', 'app.original': 'Urbild' })
  // The same as the shipped one, or with a mistake: there is nothing to send.
  for (const change of [{ own: { de: sent }, shipped: { de: sent } }, { own: { de: file('    "no.such": "x",', '    "hdri.save": "Sichern"') } }]) assert.doesNotMatch(page(german(), {}, change).languagePanel(), /data-language="send"/)
})
test('the translations that come with Mogup are whole files with good lines', () => {
  const { checkTranslation, parseTranslation, translationSource, sourceHash } = page()
  // A line whose English has changed since is only shown in English, so it is no mistake.
  const mistakes = (name, text) => {
    const code = name.slice(0, -5), { broken, strings } = parseTranslation(text)
    return [...isLanguageFile(name) ? [] : ['name'], ...text.length > LANGUAGE_LIMIT ? ['size'] : [], ...broken, ...Object.keys(strings).length ? [] : ['no texts'],
      ...Object.entries(strings).filter(([id, [hash, value]]) => value != null && translationSource(id) && hash === sourceHash(translationSource(id)) && checkTranslation(translationSource(id), value, code) == null).map(([id]) => id)]
  }
  assert.deepEqual(mistakes('de.json', file('    "hdri.save": "Sichern"')), [])
  assert.deepEqual(mistakes('german.json', '{}'), ['name', 'no texts'])
  assert.deepEqual(mistakes('de.json', file('    "hdri.save": "<b>"')), ['m:hdri.save'])
  assert.deepEqual(mistakes('de.json', file('    "hdri.save": "Sichern",')), [3])
  for (const name of readdirSync(new URL('../../i18n/', import.meta.url)).filter(name => name.endsWith('.json'))) assert.deepEqual(mistakes(name, read('i18n/' + name)), [], name)
})
test('the names of the light maps are translated like the names of the light', async () => {
  const mogup = page({}, { answer: echo() })
  assert(mogup.translationIds().includes('n:Neutral fill'))
  assert.equal(mogup.builtInName('Neutral fill'), 'Neutral fill')
  await mogup.runTranslation('de')
  mogup.setLanguage('de')
  assert.equal(mogup.builtInName('Neutral fill'), '~Neutral fill')
})
test('the headings of the library and the kinds of glass are translated', async () => {
  const mogup = page({}, { answer: echo() })
  await mogup.runTranslation('de')
  mogup.setLanguage('de')
  assert.equal(mogup.builtInName('Frosted'), '~Frosted')
  assert.equal(mogup.builtInName('Stationery and merch'), '~Stationery and merch')
})
test('the agent gets only the lines of the interface, and the price of a key is known before', () => {
  const mogup = page({}, { connections: [{ provider: 'openai', name: 'OpenAI', model: 'm' }] })
  const ids = mogup.translationIds()
  assert.match(mogup.translationCost(ids), /^About [\d,]+ tokens, charged to your OpenAI key\.$/)
  for (const part of mogup.translationParts(ids)) assert(mogup.translationRequest(part, 'de').length < 9000)
  assert.match(page().translationCost(ids), /ChatGPT subscription/)
})
test('the server translates beside the chat, one part at a time', async t => {
  const waiting = [], prompts = []
  const cli = prompt => new Promise(resolve => { prompts.push(prompt); waiting.push(resolve) })
  const server = studioServer({}, fetch, cli, { state: 'ready', models: [{ id: 'gpt-6.1-sol', levels: ['low', 'high'] }] }).listen(0, '127.0.0.1')
  t.after(() => server.close())
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  const { providers } = await (await fetch(origin + '/agent')).json(), { id: provider, models: [model] } = providers.find(p => p.id === 'codex')
  const post = translation => fetch(origin + '/agent', { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify({ provider, model, effort: 'low', translation, messages: [{ role: 'user', content: 'x' }] }) })
  const until = async n => { while (waiting.length < n) await new Promise(resolve => setTimeout(resolve, 5)) }
  const first = post(true)
  await until(1)
  assert.equal((await post(true)).status, 409)
  const chat = post(undefined)
  await until(2)
  assert.equal((await post(undefined)).status, 409)
  waiting.forEach(resolve => resolve('{}'))
  assert.deepEqual([(await first).status, (await chat).status], [200, 200])
  assert(!prompts[0].includes('scene design') && prompts[1].includes('scene design'))
})

// Page scripts share one scope: a name declared twice stops the whole second file, and only a browser shows it.
test('translate.js declares no name that another page script already has', () => {
  const page = readFileSync(new URL('../../index.html', import.meta.url), 'utf8')
  const files = [...page.matchAll(/<script src="((?:src\/)?[^"/]+\.js)"/g)].map(match => match[1])
  assert.ok(files.includes('src/translate.js'))
  const names = file => [...readFileSync(new URL('../../' + file, import.meta.url), 'utf8').matchAll(/^(?:const|let|var|class|(?:async )?function\*?) +([\w$]+)(.*)/gm)]
    .flatMap(([line, name, rest]) => /^(const|let)/.test(line) ? [name, ...[...rest.matchAll(/, ([\w$]+) = /g)].map(match => match[1])] : [name])
  const own = new Set(names('src/translate.js'))
  for (const file of files) if (file !== 'src/translate.js') assert.deepEqual(names(file).filter(name => own.has(name)), [], file)
})
test('a language written from right to left turns the windows, and the page goes back with English', () => {
  const { addLanguage, setLanguage, html } = page()
  for (const [code, rtl] of [['ar', true], ['de', false], ['he', true], ['ur', true], ['pa-Arab', true], ['ru', false], ['en', false]]) {
    if (code !== 'en') addLanguage(code, { messages: {} })
    setLanguage(code)
    assert.deepEqual([html.lang, html['data-rtl']], [code, rtl])
  }
})
