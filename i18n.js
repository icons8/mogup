// Interface languages. A language is one file, i18n/<code>.js, that calls addLanguage(), plus its <script> line in index.html.
// i18n/en.js is the reference: it holds every message key. Anything a language leaves out is shown in English.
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
function addLanguage(code, dictionary) {
  dictionaries[code] = dictionary
  if (code === savedLanguage) language = code
  document.documentElement.lang = language
}
function tr(key, params) {
  let message = dictionaries[language]?.messages[key] ?? dictionaries.en.messages[key] ?? key
  if (typeof message === 'object') message = message[new Intl.PluralRules(language).select(params.count)] ?? message.other
  return params ? message.replace(/\{(\w+)\}/g, (match, name) => name in params ? params[name] : match) : message
}
// For the instructions to models.
function languageName() { return dictionaries[language].name }
// Built-in names are stored in scenes and code in English and translated when they are shown.
function builtInName(name) {
  const names = dictionaries[language]?.names
  if (!names || !name) return name
  return names[name] || name.split(' · ').map(part => names[part] || part).join(' · ')
}
function modelSize(id) { return dictionaries[language]?.sizes?.[id] ?? dictionaries.en.sizes[id] }
function localizeStaticLabels() {
  for (const node of document.querySelectorAll('[data-i18n-label]')) node.setAttribute('aria-label', tr(node.dataset.i18nLabel))
}
document.addEventListener('DOMContentLoaded', localizeStaticLabels)
function setLanguage(value) {
  language = dictionaries[value] ? value : 'en'
  document.documentElement.lang = language
  localizeStaticLabels()
  try { localStorage.setItem('mogup-language', language) } catch {}
}
