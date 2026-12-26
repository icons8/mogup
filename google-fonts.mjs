// Google Fonts for the editor. The page never talks to Google: it asks this module, which knows the fonts of
// the bundled list only, sends the name of the font and nothing about the person, and keeps every file on the disk.
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { readStaticAsset } from './static-assets.mjs'

const CSS_LIMIT = 2 * 1024 * 1024, FILE_LIMIT = 16 * 1024 * 1024
// Google picks the file format by the browser: this one gets WOFF2 in parts.
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'
const filePath = /^s\/[a-z0-9]{1,80}\/v\d{1,5}\/[\w-]{1,300}(\.\d{1,4})?\.woff2$/
export const fontStyle = /^([1-9]00)(i?)$/

// The desktop app passes its own data folder. The editor opened in a browser uses the cache folder of the system.
export function fontFolder(env = process.env, platform = process.platform) {
  if (env.MOGUP_FONT_CACHE) return env.MOGUP_FONT_CACHE
  if (platform === 'darwin') return join(homedir(), 'Library', 'Caches', 'Mogup', 'fonts')
  if (platform === 'win32') return join(env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'Mogup', 'fonts')
  return join(env.XDG_CACHE_HOME || join(homedir(), '.cache'), 'mogup', 'fonts')
}
export function parseFaces(css) {
  const faces = []
  for (const [, body] of css.matchAll(/@font-face\s*\{([^}]*)\}/g)) {
    const file = /url\(https:\/\/fonts\.gstatic\.com\/([^)\s]+)\)\s*format\('woff2'\)/.exec(body)?.[1]
    const range = /unicode-range:\s*([^;]+)/.exec(body)?.[1].trim() || 'U+0-10FFFF'
    if (!filePath.test(file || '') || !/^U\+[\dA-F?-]+(,\s*U\+[\dA-F?-]+)*$/i.test(range)) throw Error('Unexpected font data')
    faces.push({ file, range })
  }
  if (!faces.length) throw Error('The font has no files')
  return faces
}
export function googleFonts({ folder = fontFolder(), send = fetch } = {}) {
  const running = new Map()
  let names
  async function get(url, limit) {
    const response = await send(url, { headers: { 'User-Agent': UA }, redirect: 'error', referrerPolicy: 'no-referrer', credentials: 'omit', signal: AbortSignal.timeout(15000) })
    if (!response.ok) throw Error('HTTP ' + response.status)
    const chunks = []
    let length = 0
    for await (const chunk of response.body) {
      if ((length += chunk.length) > limit) throw Error('The font file is too large')
      chunks.push(chunk)
    }
    return Buffer.concat(chunks, length)
  }
  // Two requests for one file share the download. A file appears under its name only when it is complete.
  function kept(name, good, load) {
    const path = join(folder, name)
    if (!running.has(name)) running.set(name, (async () => {
      const saved = await readFile(path).catch(() => null)
      if (saved && good(saved)) return saved
      const data = await load()
      if (!good(data)) throw Error('Unexpected font data')
      const part = path + '.' + randomUUID()
      // A full or read-only disk must not take the font from the person: it only is not kept.
      try {
        await mkdir(folder, { recursive: true })
        await writeFile(part, data)
        await rename(part, path)
      } catch { await rm(part, { force: true }).catch(() => {}) }
      return data
    })().finally(() => running.delete(name)))
    return running.get(name)
  }
  const facesIn = data => { try { return parseFaces(data.toString('utf8')) } catch { return null } }
  return {
    async known(family) {
      names ??= new Set((await readStaticAsset('assets/google-fonts.js')).toString('utf8').split(/[`\n]/).filter(row => row.includes('|')).map(row => row.split('|')[0]))
      return names.has(family)
    },
    async faces(family, style) {
      const [, weight, italic] = fontStyle.exec(style)
      const url = 'https://fonts.googleapis.com/css2?family=' + family.replaceAll(' ', '+') + ':ital,wght@' + (italic ? 1 : 0) + ',' + weight
      return facesIn(await kept(family.replaceAll(' ', '_') + '-' + style + '.css', facesIn, () => get(url, CSS_LIMIT)))
    },
    // null: not an address of a font file.
    async file(path) {
      if (!filePath.test(path)) return null
      const name = createHash('sha256').update(path).digest('hex').slice(0, 40) + '.woff2'
      return kept(name, data => data.subarray(0, 4).toString('latin1') === 'wOF2', () => get('https://fonts.gstatic.com/' + path, FILE_LIMIT))
    },
  }
}
