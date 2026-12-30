import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname, join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {checkCommit, checkModel, maxBytes, modelIds} from './check-model.mjs'

const here = dirname(fileURLToPath(import.meta.url)), script = join(here, 'check-model.mjs')
const run = (...args) => spawnSync(process.execPath, [script, ...args], {encoding: 'utf8'})
const temp = t => {
  const dir = mkdtempSync(join(tmpdir(), 'mogup-model-'))
  t.after(() => rmSync(dir, {recursive: true, force: true}))
  return dir
}
// A model of the library, the way the editor would save it as a sketch.
const id = 'draft' + 'a'.repeat(32)
const printed = file => {
  const result = run('--print', file)
  assert.equal(result.status, 0, result.stderr)
  return {...JSON.parse(result.stdout), id}
}
const mug = printed(join(here, 'products/mugClassic.json')), box = printed(join(here, 'products/boxTuck.json'))
const check = (model, name = 'mug-classic.json', others) => checkModel(Buffer.from(typeof model === 'string' ? model : JSON.stringify(model, null, 2)), name, others)
const refused = (model, reason, name, others) => {
  const problems = check(model, name, others)
  assert(problems.some(p => reason.test(p)), JSON.stringify(problems))
}

test('everything the editor can save as a sketch passes', () => {
  const read = file => readFileSync(join(here, '..', file), 'utf8')
  const {readDesign} = Function(['assets/geometry.js', 'assets/garments.js', 'src/products.js', 'src/liquid.js'].map(read).join('\n') + '\nreturn {readDesign}')()
  const library = readdirSync(join(here, 'products')).filter(name => name.endsWith('.json')).map(name => JSON.parse(read('model-lab/products/' + name)))
  const guide = [...read('.agents/skills/mogup-model/SKILL.md').matchAll(/^- [^:\n]+: (\{"shape":"assembly".*\})\.?$/gm)].map(m => ({...JSON.parse(m[1]), measured: 'Width 160 mm'}))
  const starts = [undefined, {liquid: true}, {liquid: true, liquidLevel: 40, liquidColor: '#aa3311'}, 'partly', 'open', {fold: 'open', pull: 50}, {strap: true}]
  const shapes = new Set(), stood = new Set()
  for (const raw of [...library, ...guide]) for (const start of starts) {
    const saved = readDesign({...raw, start})
    if (!saved) continue
    shapes.add(saved.shape + ' ' + (saved.style || saved.binding || ''))
    if (saved.start) stood.add(JSON.stringify(start))
    assert.deepEqual(check(saved), [], raw.id + ' ' + JSON.stringify(start))
  }
  for (const shape of ['cup ', 'bottle ', 'card ', 'card envelope', 'card sticker', 'folder ', 'box tuck', 'book wire', 'badge ', 'assembly '])
    assert(shapes.has(shape), shape)
  assert.equal(stood.size, starts.length - 1, [...stood].join())
})
test('models of the library pass', () => {
  assert.deepEqual(check(mug), [])
  assert.deepEqual(check(box), [])
  assert.deepEqual(check({...mug, name: 'Café Größe mug', ref: 'Ø 90 × 95 mm ± 0.5, 3½″, 20 °C, 8 µm · “tall”'}), [])
  assert.deepEqual(check({...mug, measured: 'Height 95 mm (https://example.com/mug.html), second source: https://example.com/a/b/'}), [])
})
test('the example of the README passes after --print', t => {
  const dir = temp(t), draft = join(dir, 'my-draft.json'), ready = join(dir, 'tumbler-124.json')
  writeFileSync(draft, readFileSync(join(here, '../community-models/README.md'), 'utf8').match(/```json\n([^]*?)```/)[1])
  assert.equal(run(draft).status, 1)
  writeFileSync(ready, run('--print', draft).stdout)
  const result = run(ready)
  assert.equal(result.status, 0, result.stderr)
})
test('every model in the folder passes', () => {
  const dir = join(here, '../community-models'), others = modelIds()
  for (const name of readdirSync(dir).filter(name => name !== 'README.md'))
    assert.deepEqual(checkModel(readFileSync(join(dir, name)), name, others), [], name)
})

for (const [title, model, reason, name] of [
  ['a bad file name', mug, /Name the file/, 'My Mug.json'],
  ['a file that is too large', {...mug, extra: 'x'.repeat(maxBytes)}, /takes up to 32 KB/],
  ['a file that is not JSON', 'export default {}', /not JSON/],
  ['a list instead of one model', [mug], /must have one model/],
  ['a missing id', {...mug, id: undefined}, /"id" must be/],
  ['an unknown field', {...mug, script: 'run'}, /does not know the field "script"/],
  ['an unknown field inside another', {...mug, handle: {...mug.handle, texture: 'wood'}}, /does not know the field "handle\.texture"/],
  ['a field written twice', JSON.stringify(mug).replace('{', '{"ref":"data:image/png;base64,AAAA",'), /written twice/],
  ['a color as a list', {...mug, trimColor: ['#ffffff']}, /"trimColor" must not be a list/],
  ['a missing field', {...mug, category: undefined}, /"category" is missing/],
  ['a value Mogup would change', {...mug, material: 'gold'}, /"material" is "gold", but Mogup reads it as "paper"/],
  ['an unknown shape', {...mug, shape: 'mesh'}, /"shape" must be one of/],
  ['a number over the limit', {...box, size: [100, 9000, 100]}, /outside the limits.*0\.05 to 3000/],
  ['too many points', {...mug, profile: Array.from({length: 49}, (_, i) => [40, i * 2])}, /outside the limits.*2 to 48/],
  ['a number written as text', {...mug, wall: '3'}, /outside the limits/],
  ['no dimensions', {...mug, measured: 'By eye'}, /"measured" must give/],
  ['a link in a text', {...mug, estimated: 'See http://example.com/a'}, /"estimated" has a link that is not/],
  ['a link to a picture in a text', {...mug, estimated: 'See https://example.com/a.png?w=9.'}, /"estimated" has a link to a picture/],
  ['a picture inside a text', {...mug, ref: 'data:image/png;base64,AAAA'}, /"ref" has a link/],
  ['a path of a computer', {...mug, ref: 'From /Users/anna/mug'}, /"ref" has a path/],
  ['a Windows path', {...mug, ref: 'From C:\\work\\mug'}, /"ref" has a path/],
  ['the name of a picture', {...mug, ref: 'Texture wood.png'}, /"ref" names a file/],
  ['code in a text', {...mug, ref: '<img onerror=alert(1)>'}, /"ref" has characters of code/],
  ['invisible characters', {...mug, ref: 'Mug\u202egum'}, /"ref" has invisible characters/],
  ['a name in Russian', {...mug, name: '\u041a\u0440\u0443\u0436\u043a\u0430'}, /"name" has letters that are not Latin.*in English/],
  ['another name in Russian', {...mug, aliases: ['mug', '\u043a\u0440\u0443\u0436\u043a\u0430']}, /"aliases\.1" has letters that are not Latin/],
  ['a link in Russian', {...mug, source: 'https://example.com/\u043a\u0440\u0443\u0436\u043a\u0430'}, /"source" has letters that are not Latin/],
  ['a source that is not https', {...mug, source: 'http://example.com/mug'}, /"source" must be the https address/],
  ['a source that is a picture', {...mug, source: 'https://example.com/mug.jpg?w=2'}, /"source" leads to a picture/],
  ['fields nested too deep', JSON.stringify(mug).replace('{', '{"extra":' + '['.repeat(5000) + ']'.repeat(5000) + ','), /nested too deep/],
]) test('refused: ' + title, () => refused(model, reason, name))

test('every problem is named at once', () => {
  const problems = check({...mug, texture: 'https://example.com/wood.png'}).join('\n')
  assert.match(problems, /"texture" has a link to a picture/)
  assert.match(problems, /does not know the field "texture"/)
})
test('refused: the id of another model, but a model may be changed', () => {
  refused(mug, /tumbler\.json already has this "id"/, 'mug-classic.json', new Map([[id, 'tumbler.json']]))
  assert.deepEqual(check(mug, 'mug-classic.json', new Map([[id, 'mug-classic.json']])), [])
})

test('a pull request has one model and nothing else', t => {
  const cwd = temp(t), text = JSON.stringify(mug, null, 2)
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', '-c', 'core.symlinks=true', ...args], {cwd, encoding: 'utf8'}).trim()
  const write = (path, content) => { mkdirSync(dirname(join(cwd, path)), {recursive: true}); writeFileSync(join(cwd, path), content) }
  git('init', '-q')
  write('community-models/old.json', text)
  git('add', '.'); git('commit', '-qm', 'base')
  const base = git('rev-parse', 'HEAD')
  const checkHead = () => checkCommit(git('rev-parse', 'HEAD'), {cwd, others: new Map()})
  const commit = (...changes) => {
    git('checkout', '-q', '--detach', base)
    for (const change of changes) { change(); git('add', '-A'); git('commit', '-qm', 'change') }
  }
  // The way GitHub makes refs/pull/NUMBER/merge: main first, the branch second.
  const pull = (...changes) => {
    commit(...changes)
    const branch = git('rev-parse', 'HEAD')
    git('checkout', '-q', '--detach', base)
    git('merge', '-q', '--no-ff', '-m', 'merge', branch)
    return checkHead()
  }
  const addMug = () => write('community-models/mug.json', text)
  commit(addMug)
  assert.match(checkHead().join('\n'), /needs the merge commit.*not a merge/)
  assert.match(pull(() => write('server.mjs', ''), addMug).join('\n'), /must change one file, this one changes 2.*server\.mjs/)
  assert.deepEqual(pull(() => write('community-models/mug.json', '{}'), addMug), [])
  assert.deepEqual(pull(addMug), [])
  assert.deepEqual(pull(() => write('community-models/old.json', text + '\n')), [])
  for (const [change, reason] of [
    [() => { write('community-models/mug.json', text); write('community-models/mug-2.json', text) }, /must change one file, this one changes 2/],
    [() => { write('community-models/mug.json', text); write('server.mjs', '') }, /must change one file.*server\.mjs/],
    [() => write('community-models/mug.glb', 'glTF'), /as one \.json file/],
    [() => write('community-models/mugs/mug.json', text), /as one \.json file/],
    [() => write('model-lab/products/mug.json', text), /as one \.json file/],
    [() => rmSync(join(cwd, 'community-models/old.json')), /removes/],
    [() => symlinkSync('/etc/hosts', join(cwd, 'community-models/link.json')), /ordinary file/],
    [() => write('community-models/mug.json', ' '.repeat(maxBytes + 1)), /too large/],
    [() => write('community-models/mug.json', JSON.stringify({...mug, script: 1})), /does not know the field "script"/],
  ]) assert.match(pull(change).join('\n'), reason)
})

test('a refusal takes one line of the log and cannot give GitHub a command', t => {
  const file = join(temp(t), 'mug.json')
  writeFileSync(file, JSON.stringify({...mug, 'a\n::error::b': 1}) + '\n')
  const result = run(file)
  assert.equal(result.status, 1)
  assert(result.stderr.trim().split('\n').every(line => line.startsWith('- ')), result.stderr)
  writeFileSync(file, 'x\n::error::b ##[error]c')
  assert(!run(file).stderr.includes('##['))
  assert(run(file).stderr.trim().split('\n').every(line => line.startsWith('- ')))
})
