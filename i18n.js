// Interface languages. i18n/en.js is the reference: it holds every message key. Anything a language leaves out is shown in English.
// Every other language is one file of data, <code>.json: the accepted ones are in i18n/, the person's own ones in the folder
// of languages, made by hand or by an agent (translate.js). Every line passes checkTranslation() each time it is loaded.
const dictionaries = {}
let language = 'en'
let savedLanguage = 'en'
try { savedLanguage = localStorage.getItem('mogup-language') || 'en' } catch {}
document.documentElement.lang = language

// dictionary: {
//   name: 'Deutsch',                          shown in the language menu
//   messages: {'app.close': 'Schließen'},     keys from i18n/en.js; {param} is replaced with a value
//   names: {'Notebook': 'Notizbuch'},         built-in objects, parts, views, backgrounds and styles by English name
//   shortNames: {phone18Pro: '18 Pro'}        optional shorter names for the small library tiles, by object id
//   sizes: {posterA2: '420 × 594 mm'}         sizes in About the model, by object id
// }
// A message with a count is an object with the plural forms of the language: {one: '{count} frame', other: '{count} frames'}.
// The page itself keeps its places: only windows, menus and the chat turn around (flow.css).
function markLanguage() {
  document.documentElement.lang = language
  document.documentElement.toggleAttribute('data-rtl', ['Arab', 'Hebr', 'Thaa', 'Syrc', 'Nkoo', 'Adlm', 'Rohg'].includes(new Intl.Locale(language).maximize().script))
}
function addLanguage(code, dictionary) {
  dictionaries[code] = dictionary
  // The saved translation needs the English lines, and they come with this very call.
  if (code === 'en' && savedLanguage !== 'en') loadTranslation(savedLanguage)
  if (dictionaries[savedLanguage]) language = savedLanguage
  markLanguage()
}
// An unknown code would silently take the plural rules of the computer's own language.
function pluralRules(code) { return new Intl.PluralRules(Intl.PluralRules.supportedLocalesOf(code)[0] || 'en') }
function tr(key, params) {
  const translated = dictionaries[language]?.messages[key]
  let message = translated ?? dictionaries.en.messages[key] ?? key
  if (typeof message === 'object') message = message[pluralRules(translated ? language : 'en').select(params.count)] ?? message.other
  return params ? message.replace(/\{(\w+)\}/g, (match, name) => name in params ? params[name] : match) : message
}
// What is written into a project or sent to a model stays in English, whatever language the person reads.
function inEnglish(work) {
  const shown = language
  language = 'en'
  try { return work() } finally { language = shown }
}
function english(key, params) { return inEnglish(() => tr(key, params)) }
// The language the person reads, for the few answers a model writes to them.
function languageName() { return dictionaries[language].name }

// Names Mogup itself writes into projects, in English. They are translated when they are shown.
const storedLabels = ['app.variant', 'app.original', 'app.newFrame', 'app.newCase', 'app.manual', 'app.beforeRestoring', 'app.myBackground',
  'hdri.copy', 'hdri.myRig', 'flow.custom', 'shoot.checkFrame', 'shoot.background', 'shoot.frame', 'shoot.inPortfolio',
  'brandImport.brandKit', 'dotGeneration.aNewVersionOfThe', 'dotGeneration.aNewBackground', 'dotGeneration.newArtworkOnTheSelected']
function shownLabel(name) {
  const [, text, number = ''] = name.match(/^(.*?)( \d+)?$/s)
  const key = storedLabels.find(key => [text, text + ' {n}'].includes(dictionaries.en.messages[key]))
  return key && (dictionaries.en.messages[key] === text ? tr(key) + number : number && tr(key, { n: number.trim() }))
}
// A name from a project that may have a version number or a second part.
function storedLabel(name) {
  return language === 'en' || !name ? name : name.split(' · ').map(part => shownLabel(part) || part).join(' · ')
}
function englishName(name) {
  const names = dictionaries.en.names
  return names[name] || name.split(' · ').map(part => names[part] || part).join(' · ')
}
// Built-in names are stored in scenes and code in English and translated when they are shown.
function builtInName(name) {
  const names = dictionaries[language]?.names
  if (!names || !name) return name
  if (language === 'en') return englishName(name)
  return names[name] || englishName(name).split(' · ').map(part => names[part] || shownLabel(part) || part).join(' · ')
}
function modelSize(id) { return dictionaries[language]?.sizes?.[id] ?? dictionaries.en.sizes[id] }
function localizeStaticLabels() {
  for (const node of document.querySelectorAll('[data-i18n-label]')) node.setAttribute('aria-label', tr(node.dataset.i18nLabel))
}
document.addEventListener('DOMContentLoaded', localizeStaticLabels)
function setLanguage(value) {
  language = dictionaries[value] ? value : 'en'
  markLanguage()
  localizeStaticLabels()
  try { localStorage.setItem('mogup-language', language) } catch {}
}

// ---- Translations.
// The file: {"messages": {key: line}, "names": {English name: line}, "sizes": {object id: line}, "english": {id: hash}, "partial": true}.
// "english" and "partial" are written by Mogup and may be left out. An id is m:<message key>, n:<English name> or s:<object id>.
// The hash tells which English line was translated, and after a point which translation Mogup wrote: a line edited by hand differs.
// A hash without a translation: the agent was asked and the line did not pass.
// In memory: {done, strings: {id: [hash of the English line, translation, {line} for one written by hand]}}.
// Without a folder (the page opened in a browser) the same text is in the browser storage under mogup-translation:<code>.
const translationPrefix = 'mogup-translation:'
function sourceHash(source) {
  let hash = 5381
  for (const char of JSON.stringify(source)) hash = (hash * 33 ^ char.codePointAt(0)) >>> 0
  return hash.toString(36)
}
// The English line behind an id. The decimal separator is known without an agent, and an empty line has nothing to translate.
function translationSource(id) {
  const key = id.slice(2), { messages, sizes } = dictionaries.en
  if (id[0] === 'n') return key
  const own = { m: messages, s: sizes }[id[0]]
  return own && Object.hasOwn(own, key) && key !== 'app.decimalSeparator' && own[key] ? own[key] : null
}
function languageOwnName(code) {
  let name = code
  try { name = new Intl.DisplayNames([Intl.DisplayNames.supportedLocalesOf(code)[0] || 'en'], { type: 'language' }).of(code) || code } catch {}
  try { name = name[0].toLocaleUpperCase(code) + name.slice(1) } catch {}
  return checkedLine('', name, true) ?? code
}

// Brands, file formats and keys stay as they are in every language.
const keptWords = new RegExp([
  'Mogup', 'Blender', 'Cycles', 'ChatGPT', 'GPT', 'OpenAI', 'Claude Code', 'Claude', 'Anthropic', 'Gemini', 'Codex', 'Dot', 'Google', 'Poly Haven',
  'MiniMax', 'Nano Banana', 'GitHub', 'WebGL', 'Arial', 'Inter', 'Roboto', 'Geist',
  'PDF', 'PNG', 'JPE?G', 'WebP', 'SVG', 'GLB', 'HDRI?', 'EXR', 'ZIP', 'MP4', 'HEX', 'CC0',
  'Esc', 'Alt', 'Ctrl', 'Shift \\+ Enter', 'Enter(?= to )', 'Space(?= \\+)',
].map(word => '\\b' + word + '\\b').join('|') + '|[⌥⌘⇧]', 'g')
const paramsOf = line => (line.match(/\{\w+\}/g) || []).sort()
// One line. Translated lines go into HTML, so nothing that could become a tag, an attribute or an entity passes.
function checkedLine(source, value, free = false) {
  if (typeof value !== 'string' || !value.trim()) return null
  // Quotes inside a word are the Hebrew mark, the others open and close.
  let open = false
  const line = value.trim().replace(/(?<=\p{L})"(?=\p{L})/gu, '״').replace(/"/g, () => (open = !open) ? '“' : '”').replaceAll("'", '’').normalize('NFC')
  // Control characters, line breaks and the marks that turn text around.
  if (/[<>&$`\\\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069\ufeff]/u.test(line)) return null
  // Hidden text, and a line of nothing but signs nobody sees. Inside words some scripts need joiners, direction marks and places to break.
  if (/[\u2061-\u2064\u{e0000}-\u{e007f}]/u.test(line) || !/[\p{L}\p{N}\p{P}\p{S}]/u.test(line.replace(/[\p{DI}\u2800]/gu, ''))) return null
  if (free) return line.length < 60 ? line : null
  if (line.length > source.length * 3 + 40) return null
  if (/[{}]/.test(line.replace(/\{\w+\}/g, ''))) return null
  if ((source.match(keptWords) || []).some(word => !line.includes(word))) return null
  return source.match(/^\s*/)[0] + line + source.match(/\s*$/)[0]
}
// Forms that belong to one single number may leave the number out: “a frame”.
function singleNumberForms(rules) {
  const seen = {}
  for (let n = 0; n <= 200; n++) (seen[rules.select(n)] ??= []).push(n)
  return Object.keys(seen).filter(form => seen[form].length === 1)
}
// The only door for a translation: the agent's reply and the saved data both pass here. Returns the clean value or null.
function checkTranslation(source, value, code) {
  const same = (line, params) => line != null && String(paramsOf(line)) === String(params)
  const counted = typeof source === 'object' || source.includes('{count}')
  if (typeof value === 'string' && typeof source === 'string') {
    const line = checkedLine(source, value)
    return same(line, paramsOf(source)) ? line : null
  }
  if (!counted || !value || typeof value !== 'object') return null
  const rules = pluralRules(code), forms = rules.resolvedOptions().pluralCategories
  if (Object.keys(value).sort().join() !== [...forms].sort().join()) return null
  const single = singleNumberForms(rules), checked = {}
  for (const form of forms) {
    const line = checkedLine(typeof source === 'object' ? source.other : source, value[form])
    const params = paramsOf(source.other ?? source)
    if (!same(line, params) && !(single.includes(form) && same(line, params.filter(param => param !== '{count}')))) return null
    checked[form] = line
  }
  return checked
}

const isObject = value => !!value && typeof value === 'object' && !Array.isArray(value)
const fileSections = { messages: 'm:', names: 'n:', sizes: 's:' }
// Reads the file line by line: where each text stands, and in a file with a mistake every text that is still whole.
function scanTranslation(text) {
  const rows = text.split(/\r\n?|\n/).map(row => row.trim()), data = Object.create(null), lines = Object.create(null), broken = []
  let section
  for (let i = 0; i < rows.length; i++) {
    const start = i
    if (/^([{}],?)?$/.test(rows[i])) { if (rows[i][0] === '}') section = ''; continue }
    const opened = rows[i].match(/^\{?\s*"(messages|names|sizes|english)"\s*:\s*\{$/)?.[1]
    if (opened) { section = opened; data[section] ??= Object.create(null); continue }
    let [, name, value] = rows[i].match(/^("(?:[^"\\]|\\.)*")\s*:\s*(.+)$/) || []
    // Plural forms, each on its own line.
    if (value === '{') while (/^($|\}|"(zero|one|two|few|many|other)")/.test(rows[i + 1]) && !/\},?$/.test(value)) value += rows[++i]
    let next = i + 1
    while (next < rows.length && !rows[next]) next++
    try {
      name = JSON.parse(name)
      const line = JSON.parse(value.replace(/,$/, ''))
      if (section) data[section][name] = line
      else data[name] = line
      if (fileSections[section]) lines[fileSections[section] + name] = start + 1
      if (value.endsWith(',') !== !!rows[next]?.startsWith('"')) broken.push(start + 1)
    } catch { broken.push(start + 1) }
  }
  return { data, lines, broken }
}
function parseTranslation(text) {
  const strings = Object.create(null), saved = { text, done: true, strings, broken: [] }
  let data
  try { data = JSON.parse(text.replace(/^\ufeff/, '')) } catch (error) { data = error }
  // What Mogup kept in the browser storage before there were files.
  if (isObject(data?.strings)) {
    for (const [id, entry] of Object.entries(data.strings)) if (Array.isArray(entry)) strings[id] = entry.slice(0, 2)
    return Object.assign(saved, { done: data.done === true })
  }
  const scan = scanTranslation(text.replace(/^\ufeff/, ''))
  if (data instanceof Error) {
    saved.broken = scan.broken.length ? scan.broken : [+data.message.match(/\bline (\d+)/)?.[1] || 0]
    data = scan.data
  }
  const marks = isObject(data?.english) ? data.english : {}
  for (const [section, letter] of Object.entries(fileSections)) for (const [key, value] of Object.entries(isObject(data?.[section]) ? data[section] : {})) {
    const id = letter + key, source = translationSource(id), [hash, written] = String(marks[id]).split('.')
    strings[id] = written === sourceHash(value) ? [hash, value] : [source ? sourceHash(source) : '', value, { line: scan.lines[id] }]
  }
  for (const [id, mark] of Object.entries(marks)) if (typeof mark === 'string') strings[id] ??= [mark.split('.')[0]]
  return Object.assign(saved, { done: data?.partial !== true, byHand: !isObject(data?.english) })
}
function translationText({ done, strings }) {
  const sections = { messages: [], names: [], sizes: [], english: [] }
  for (const [id, [hash, value]] of Object.entries(strings)) {
    const section = Object.keys(fileSections).find(name => fileSections[name] === id.slice(0, 2))
    if (!section) continue
    if (value != null) sections[section].push([id.slice(2), value])
    sections.english.push([id, hash + (value == null ? '' : '.' + sourceHash(value))])
  }
  const rows = Object.entries(sections).map(([name, lines]) => '  "' + name + '": {\n' + lines.map(([key, line]) => '    ' + JSON.stringify(key) + ': ' + JSON.stringify(line)).join(',\n') + '\n  }')
  return '{\n' + (done ? '' : '  "partial": true,\n') + rows.join(',\n') + '\n}\n'
}

// The page needs a language before it draws anything, so it waits for these small local files.
function localText(path) {
  try {
    const request = new XMLHttpRequest
    request.open('GET', path, false)
    request.send()
    return request.status === 200 ? request.responseText : null
  } catch { return null }
}
// own: the codes in the folder, null when there is no folder. skipped: files there that cannot be a language.
let languageList = null
function languageFiles(again = false) {
  if (again || !languageList) try { languageList = JSON.parse(localText('/languages')) || languageList } catch {}
  return languageList ??= { own: null, shipped: [], skipped: [] }
}
function storedTranslations() {
  try {
    return Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).filter(key => key.startsWith(translationPrefix))
      .map(key => key.slice(translationPrefix.length)).filter(isLanguageCode)
  } catch { return [] }
}
function savedTranslations() { return [...new Set([...languageFiles().own || [], ...storedTranslations()])].filter(isLanguageCode).sort() }
function translationFile(code) {
  let text = languageFiles().own?.includes(code) ? localText('/languages/' + code + '.json') : null
  try { text ??= localStorage.getItem(translationPrefix + code) } catch {}
  return text
}
const readTranslations = new Map
function readTranslation(code, again = false) {
  if (!isLanguageCode(code)) return null
  if (again || !readTranslations.has(code)) {
    const text = translationFile(code)
    readTranslations.set(code, text == null ? null : parseTranslation(text))
  }
  return readTranslations.get(code)
}
async function writeTranslation(code, text) {
  const { own } = languageFiles()
  if (own) {
    const response = await fetch('/languages/' + code + '.json', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: text })
    if (!response.ok) throw Error('The file was not written')
    if (!languageFiles().own.includes(code)) languageFiles().own.push(code)
  } else localStorage.setItem(translationPrefix + code, text)
  if (own) try { localStorage.removeItem(translationPrefix + code) } catch {}
  readTranslations.delete(code)
}
async function removeTranslation(code) {
  const { own } = languageFiles()
  if (own?.includes(code)) {
    const response = await fetch('/languages/' + code + '.json', { method: 'DELETE' })
    if (!response.ok) throw Error('The file was not deleted')
    languageList.own = languageList.own.filter(name => name !== code)
  }
  try { localStorage.removeItem(translationPrefix + code) } catch {}
  readTranslations.delete(code)
}
// Translations made before there was a folder. A file that is already there is the newer one.
async function moveTranslations() {
  const stored = storedTranslations()
  if (!stored.length || !languageFiles().own) return
  for (const code of stored) if (!languageFiles().own.includes(code)) {
    try { await writeTranslation(code, translationText(readTranslation(code))) } catch {}
  }
}
function isLanguageCode(code) { return /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(code) && code !== 'en' }
// Builds the dictionary: the lines that came with Mogup, and over them the person's own. A line that changed in English since then is English again.
function loadTranslation(code) {
  if (!isLanguageCode(code) || dictionaries[code] && !dictionaries[code].data) return
  delete dictionaries[code]
  const own = readTranslation(code), shipped = languageFiles().shipped.includes(code) ? localText('/i18n/' + code + '.json') : null
  if (!own && shipped == null) return
  const dictionary = { data: true, saved: !!own, name: languageOwnName(code), messages: Object.create(null), names: Object.create(null), sizes: Object.create(null),
    changed: false, problems: (own?.broken || []).map(line => ({ line })) }
  const places = { m: dictionary.messages, n: dictionary.names, s: dictionary.sizes }
  for (const strings of [shipped != null && parseTranslation(shipped).strings, own?.strings]) for (const [id, entry] of Object.entries(strings || {})) {
    if (!/^[mns]:./.test(id) || entry[1] == null) continue
    const source = translationSource(id), byHand = strings === own?.strings && entry[2]
    if (!source) {
      if (byHand && !Object.hasOwn(id[0] === 'm' ? dictionaries.en.messages : dictionaries.en.sizes, id.slice(2))) dictionary.problems.push({ ...byHand, id })
      continue
    }
    if (entry[0] !== sourceHash(source)) continue
    const value = checkTranslation(source, entry[1], code), place = places[id[0]], key = id.slice(2)
    if (value == null) { if (byHand) dictionary.problems.push({ ...byHand, id, source, value: entry[1] }) }
    else {
      if (strings === own?.strings && JSON.stringify(place[key]) !== JSON.stringify(value)) dictionary.changed = true
      place[key] = value
    }
  }
  // The number fields read a point or a comma, nothing else.
  try { if (new Intl.NumberFormat(code).format(1.5).includes(',')) dictionary.messages['app.decimalSeparator'] = ',' } catch {}
  return dictionaries[code] = dictionary
}
