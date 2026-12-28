// Rebuilds assets/google-fonts.js, the list of Google Fonts that ships with Mogup, by popularity:
//   node server/google-fonts-catalog.mjs
// One font is "name|category|weights/italic weights|c", where 4 is the weight 400 and c marks Cyrillic letters.
import { writeFile } from 'node:fs/promises'

const response = await fetch('https://fonts.google.com/metadata/fonts', { signal: AbortSignal.timeout(60000) })
if (!response.ok) throw Error('Google Fonts answered with HTTP ' + response.status)
const text = await response.text()
const { familyMetadataList: list } = JSON.parse(text.slice(text.indexOf('{')))
const rows = list.filter(f => f.isOpenSource && /^[A-Za-z0-9 ]{1,60}$/.test(f.family)).sort((a, b) => a.popularity - b.popularity).map(f => {
  const digits = end => Object.keys(f.fonts).filter(k => RegExp('^[1-9]00' + end + '$').test(k)).map(k => k[0]).sort().join('')
  return [f.family, f.category, digits('') + '/' + digits('i'), f.subsets.includes('cyrillic') ? 'c' : ''].join('|')
})
if (rows.length < 1500) throw Error('The list of Google Fonts is too short: ' + rows.length)
await writeFile(new URL('../assets/google-fonts.js', import.meta.url),
  '// Made by google-fonts-catalog.mjs from https://fonts.google.com/metadata/fonts\nconst googleFontRows = `' + rows.join('\n') + '`.split("\\n")\n')
console.log(rows.length + ' fonts')
