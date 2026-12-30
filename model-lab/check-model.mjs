// Checks a model that a person sends to community-models. The file is only read as data.
//   node model-lab/check-model.mjs my-model.json           check a file
//   node model-lab/check-model.mjs --print my-model.json   print the model the way Mogup saves it
//   node model-lab/check-model.mjs --commit SHA            check a pull request: the hash of refs/pull/NUMBER/merge
import {execFileSync} from 'node:child_process'
import {readFileSync, readdirSync, statSync} from 'node:fs'
import {basename, join} from 'node:path'
import {fileURLToPath, pathToFileURL} from 'node:url'
import {isDeepStrictEqual} from 'node:util'

const root = fileURLToPath(new URL('../', import.meta.url))
const folder = 'community-models'
export const maxBytes = 32 * 1024
// The same code that opens a saved sketch in the editor.
const {readDesign, sketchShelves, buildProduct, T} = Function(
  ['assets/geometry.js', 'assets/garments.js', 'src/products.js', 'src/liquid.js'].map(file => readFileSync(join(root, file), 'utf8')).join('\n') +
  '\nreturn {readDesign, sketchShelves, buildProduct, T}')()

const vessel = '"profile" needs 2 to 48 [radius, height] points that go up from height 0. "print", "wall", "base", "handle" and "cap" must fit inside it.'
const sheet = '"size" needs [width, height, thickness] in mm, from 0.05 to 3000, with width and height of 5 or more.'
const hints = {
  cup: vessel, bottle: vessel, card: sheet + ' An envelope or a sticker has narrower limits.',
  folder: sheet + ' "spine" is up to 30% of the width, "pocket" up to the height.',
  box: sheet + ' "style" is lid, tuck, drawer, mailer or sleeve, "seam" is more than 1 mm and inside the box.',
  book: sheet + ' Width and height are 40 to 1000 mm, "binding" is perfect, hard, wire or staple.',
  badge: sheet + ' The width is 40 to 200 mm, the height 40 to 300 mm.',
  assembly: '"pieces" needs 2 to 24 parts that fill "size", "moves" 1 to 4 movements of them.',
}
const isObject = value => value !== null && typeof value === 'object'
const show = value => {
  const text = JSON.stringify(value)
  return text.length > 80 ? text.slice(0, 77) + '...' : text
}

// Everything the reader dropped, replaced or added. A model saved by Mogup reads back the same.
function differences(file, read, path = '') {
  const found = []
  for (const [key, value] of Object.entries(file)) {
    const name = show(path + key)
    if (!Object.hasOwn(read, key)) found.push(`Mogup does not know the field ${name}. Remove it.`)
    else if (isObject(value) && isObject(read[key]) && Array.isArray(value) === Array.isArray(read[key]) &&
      (!Array.isArray(value) || value.length === read[key].length)) found.push(...differences(value, read[key], path + key + '.'))
    else if (!isDeepStrictEqual(value, read[key])) found.push(`${name} is ${show(value)}, but Mogup reads it as ${show(read[key])}. Correct the value.`)
  }
  for (const key of Object.keys(read)) if (!Object.hasOwn(file, key))
    found.push(`The field ${show(path + key)} is missing. Mogup saves it as ${show(read[key])}.`)
  return found
}

const picture = /\.(?:png|jpe?g|gif|webp|avif|svg|tiff?|bmp|heic|psd|ai|glb|gltf|obj|fbx|stl|usdz|blend|zip|js|mjs|html?)(?![\p{L}\d])/iu
// A link leads to a page. Pictures, 3D files and addresses with a password are refused.
function linkProblem(link) {
  let url
  try { url = new URL(link) } catch { return 'address' }
  if (url.protocol !== 'https:' || url.username || url.password || /[\s<>"'`{}\\]|\p{C}/u.test(link)) return 'address'
  if (picture.test(url.pathname.replace(/\.html?$/i, '')) || picture.test(url.search)) return 'file'
}
function textProblem(full) {
  const links = full.match(/https:\/\/[^\s<>"'`{}\\),;]+/gi) || []
  if (links.some(linkProblem)) return 'has a link to a picture or another file. A link may only lead to an https page.'
  const text = links.reduce((rest, link) => rest.replace(link, 'link'), full)
  if (/\p{C}/u.test(text)) return 'has invisible characters or line breaks. Type it again as plain text.'
  if (/[a-z][a-z\d+.-]*:\/\/|\bwww\.|\bdata:[a-z]+\/|\b(?:javascript|file):\S/i.test(text)) return 'has a link that is not an https page. Remove it.'
  if (/(?:^|[\s"'(=])(?:~|\.{1,2})?\/[^\s/]+\/|(?:^|[\s"'(=])\.{1,2}\/|\b[a-z]:\\/i.test(text)) return 'has a path to a file. Remove it.'
  if (picture.test(text)) return 'names a file. Remove it: a model has no pictures or other files.'
  if (/[<>{}`\\]|=>/.test(text)) return 'has characters of code: < > { } ` \\. Write it in plain words.'
}
function sourceProblem(source) {
  const wanted = '"source" must be the https address of the page with the dimensions, or "" when you measured the object yourself.'
  if (source === '') return
  const problem = linkProblem(source)
  if (problem) return (problem === 'file' ? '"source" leads to a picture or another file. ' : '') + wanted
}
// Letters of other alphabets. Accents and signs such as é, ×, Ø and ″ stay.
const otherLetters = /[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u
const tooDeep ='The fields are nested too deep for a model. Save it from Mogup again.'
function textProblems(value, path = '', depth = 0) {
  if (depth > 8) return [tooDeep]
  if (typeof value === 'string') {
    const problem = path === 'source' ? sourceProblem(value) : textProblem(value)
    return [...(otherLetters.test(value) ? [`${show(path)} has letters that are not Latin. Write the texts of a model in English.`] : []),
      ...(problem ? [path === 'source' ? problem : `${show(path)} ${problem}`] : [])]
  }
  if (!isObject(value)) return []
  const inside = Object.entries(value).flatMap(([key, v]) => textProblems(v, path ? path + '.' + key : key, depth + 1))
  // The reader takes ["#ffffff"] for "#ffffff". Only the names of the parts are a list of texts.
  return Array.isArray(value) && path !== 'parts' && value.some(v => typeof v === 'string') ? [`${show(path)} must not be a list of texts.`, ...inside] : inside
}
// JSON.parse keeps only the last of two fields with one name, so the first would stay in the file unseen.
function countFields(value) {
  let count = 0
  for (const queue = [value]; queue.length;) {
    const next = queue.pop()
    if (!isObject(next)) continue
    if (!Array.isArray(next)) count += Object.keys(next).length
    for (const v of Object.values(next)) queue.push(v)
  }
  return count
}
const fieldsInText = text => [...text.matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?/g)].filter(m => m[1]).length

function parse(bytes) {
  if (bytes.length > maxBytes) return {problems: [`The file is ${Math.ceil(bytes.length / 1024)} KB. A model takes up to ${maxBytes / 1024} KB.`]}
  let raw, text
  try { raw = JSON.parse(text = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true}).decode(bytes)) }
  catch (error) { return {problems: ['The file is not JSON in UTF-8: ' + error.message]} }
  if (fieldsInText(text) !== countFields(raw)) return {problems: ['A field is written twice. Leave one of each.']}
  return isObject(raw) && !Array.isArray(raw) ? {raw, problems: []} : {problems: ['The file must have one model: a JSON object in { }.']}
}
const savedId = raw => typeof raw.id === 'string' && /^draft[0-9a-f]{32}$/.test(raw.id) ? raw.id : undefined
function open(raw, id) {
  if (typeof raw.shape !== 'string' || !Object.hasOwn(sketchShelves, raw.shape))
    return {problem: `"shape" must be one of: ${Object.keys(sketchShelves).join(', ')}.`}
  let read
  // A missing part of the editor is our mistake, not a bad model.
  try { read = readDesign(raw, id) } catch (error) { if (error instanceof ReferenceError) throw error }
  return read ? {read: JSON.parse(JSON.stringify(read))} : {problem: 'Mogup cannot open this model: its numbers are outside the limits. ' + hints[raw.shape]}
}
function meshProblem(model) {
  try {
    const group = buildProduct(model, 1), size = new T.Box3().setFromObject(group).getSize(new T.Vector3()).toArray()
    let whole = size.every(n => Number.isFinite(n) && n > 0)
    group.traverse(part => { if (part.geometry) whole &&= part.geometry.attributes.position.array.every(Number.isFinite) })
    if (whole) return
  } catch {}
  return 'Mogup reads the numbers but cannot build the shape from them. Open the model in Mogup and correct it.'
}

// others: a map from the id of every model already in the folder to its file name.
export function checkModel(bytes, name, others = new Map()) {
  const problems = []
  if (!/^[a-z\d]+(?:-[a-z\d]+)*\.json$/.test(name) || name.length > 60)
    problems.push('Name the file with small Latin letters, digits and hyphens, up to 60 characters, for example tumbler-124.json.')
  const {raw, problems: unreadable} = parse(bytes)
  if (!raw) return [...problems, ...unreadable]
  const texts = textProblems(raw)
  problems.push(...texts)
  const id = savedId(raw)
  if (!id) problems.push('"id" must be the one Mogup gave the model: "draft" and 32 characters from 0-9 and a-f. For a model written by hand, --print adds it.')
  else if (others.has(raw.id) && others.get(raw.id) !== name) problems.push(`The model ${others.get(raw.id)} already has this "id". A new model needs its own.`)
  if (typeof raw.measured !== 'string' || !/\d/.test(raw.measured)) problems.push('"measured" must give the real dimensions in mm, for example "Height 124 mm, top 94 mm".')
  if (texts.includes(tooDeep)) return problems
  const {read, problem} = open(raw, id)
  if (problem) return [...problems, problem]
  problems.push(...differences({...raw, id: read.id}, read))
  if (!problems.length) problems.push(...[meshProblem(read)].filter(Boolean))
  return problems
}

export function modelIds(dir = join(root, folder)) {
  const ids = new Map()
  for (const name of readdirSync(dir).filter(name => name.endsWith('.json'))) {
    const {raw} = parse(readFileSync(join(dir, name)))
    if (raw?.id) ids.set(raw.id, name)
  }
  return ids
}

// The files come from git, so nothing of the pull request is written to disk or run.
export function checkCommit(commit, {cwd = root, others = modelIds()} = {}) {
  if (!/^[0-9a-f]{40}$/.test(commit)) throw Error('--commit needs a full commit hash')
  const git = (...args) => execFileSync('git', args, {cwd, maxBuffer: 64 * 1024 * 1024})
  // Only a merge compares the whole pull request with main. The last commit of a branch hides what the earlier ones changed.
  if (git('show', '-s', '--format=%P', commit).toString().trim().split(' ').length !== 2)
    return ['--commit needs the merge commit of the pull request, with two parents: git rev-parse refs/pull/NUMBER/merge. This commit is not a merge.']
  const parts = git('diff', '--raw', '-z', '--no-renames', '--no-abbrev', commit + '^1', commit).toString().split('\0').slice(0, -1)
  const changes = []
  for (let i = 0; i < parts.length; i += 2) {
    const [, mode, , hash, status] = parts[i].split(' ')
    changes.push({mode, hash, status, path: parts[i + 1]})
  }
  const [change] = changes, name = change?.path.slice(folder.length + 1)
  if (changes.length !== 1) return [`A pull request with a model must change one file, this one changes ${changes.length}: ` +
    changes.slice(0, 5).map(c => show(c.path)).join(', ') + (changes.length > 5 ? ' and others' : '') + '. Leave only the model.']
  if (!change.path.startsWith(folder + '/') || name.includes('/') || !name.endsWith('.json'))
    return [`Put the model into ${folder}/ as one .json file. This pull request has ${show(change.path)}.`]
  if (change.status === 'D') return [`This pull request removes ${show(change.path)}. The check is only for adding or changing a model.`]
  if (change.mode !== '100644') return ['The model must be an ordinary file, not a link, a program or a folder of another repository.']
  if (Number(git('cat-file', '-s', change.hash)) > maxBytes) return [`The file is too large. A model takes up to ${maxBytes / 1024} KB.`]
  return checkModel(git('cat-file', 'blob', change.hash), name, others)
}

function readFile(path) {
  if (statSync(path).size > maxBytes) throw Error(`The file is too large. A model takes up to ${maxBytes / 1024} KB.`)
  return readFileSync(path)
}
function printModel(path) {
  const {raw, problems} = parse(readFile(path))
  if (!raw) return problems
  const {read, problem} = open(raw, savedId(raw))
  if (problem) return [problem]
  console.log(JSON.stringify(read, null, 2))
  return []
}
function main([mode, value, ...rest]) {
  const local = mode && !mode.startsWith('--')
  if (rest.length || (local ? value : !['--print', '--commit'].includes(mode) || !value))
    return ['Usage: node model-lab/check-model.mjs [--print] my-model.json']
  if (mode === '--print') return printModel(value)
  const problems = local ? checkModel(readFile(mode), basename(mode), modelIds()) : checkCommit(value)
  if (!problems.length) console.log('The model is fine: Mogup opens it and nothing in the file is lost.')
  return problems
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let problems
  try { problems = main(process.argv.slice(2)) } catch (error) { problems = [error.message] }
  // One line each and never at the start of a line: GitHub reads commands from the log.
  for (const problem of problems) console.error('- ' + problem.replace(/\p{C}+/gu, ' ').replaceAll('##[', '# # ['))
  if (problems.length) process.exitCode = 1
}
