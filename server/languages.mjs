// The folder of languages: one file of data for a language, ru.json. A person drops a ready one there, an agent writes there too.
// The page checks every line before it is shown (checkTranslation in i18n.js). Here only the names and the size are checked.
import { randomUUID } from 'node:crypto'
import { lstat, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { files } from './static-assets.mjs'

export const LANGUAGE_LIMIT = 1024 * 1024
// The same rule as isLanguageCode() in i18n.js, and only the usual spelling: pt-BR, not pt-br.
export function isLanguageFile(name) {
  const code = name.slice(0, -5)
  if (!name.endsWith('.json') || !/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(code) || code === 'en') return false
  try { return Intl.getCanonicalLocales(code)[0] === code } catch { return false }
}
// The translations that come with Mogup: i18n/<code>.json.
export const shippedLanguages = [...files].filter(file => file.startsWith('i18n/') && isLanguageFile(file.slice(5))).map(file => file.slice(5, -5))

export function languageFolder({ folder, open, trash = path => rm(path) }) {
  const place = name => {
    if (!isLanguageFile(name)) throw Error('Unexpected file name')
    return join(folder, name)
  }
  return {
    async list() {
      const own = [], skipped = []
      for (const name of (await readdir(folder).catch(() => [])).sort()) {
        if (name.startsWith('.') || !/\.json/i.test(name)) continue
        const about = await lstat(join(folder, name)).catch(() => null)
        if (!about?.isFile()) continue
        if (!isLanguageFile(name)) skipped.push({ name })
        else if (about.size > LANGUAGE_LIMIT) skipped.push({ name, large: true })
        else own.push(name.slice(0, -5))
      }
      return { own, skipped }
    },
    async read(name) {
      const path = place(name), about = await lstat(path).catch(() => null)
      return about?.isFile() && about.size <= LANGUAGE_LIMIT ? readFile(path) : null
    },
    // The file appears under its name only when it is complete.
    async write(name, data) {
      const path = place(name), part = join(folder, '.' + name + '.' + randomUUID())
      await mkdir(folder, { recursive: true })
      try {
        await writeFile(part, data)
        await rename(part, path)
      } catch (error) {
        await rm(part, { force: true }).catch(() => {})
        throw error
      }
    },
    remove: name => trash(place(name)),
    async show() {
      await mkdir(folder, { recursive: true })
      const problem = await open(folder)
      if (problem) throw Error(problem)
    },
  }
}
