import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'
import vm from 'node:vm'

const read = name => readFileSync(new URL('../../' + name, import.meta.url), 'utf8')
const icons = vm.runInNewContext(read('assets/icons.js') + '\nicons')

// The position of the icon name in each helper that draws one.
const helpers = { icon: 0, ico: 1, sceneGroup: 2, groupHeader: 2, disclosure: 0, rowContent: 0, menu: 1, tab: 1, handle: 1, action: 1, nav: 1, option: 1 }
// Arguments without a name of their own: helper parameters, and tables checked below.
const passed = new Set(['k', 'ic', 'glyph', 'image', 'centerTool[0]', 'categories[id][1]'])

// Split the arguments of a call that starts right after its opening bracket.
function args(code, at) {
  const list = ['']
  for (let depth = 0, quote = ''; at < code.length; at++) {
    const c = code[at]
    if (quote) {
      if (c === '\\') list[list.length - 1] += code[at++]
      else if (c === quote) quote = ''
    } else if (/['"`]/.test(c)) quote = c
    else if (/[([{]/.test(c)) depth++
    else if (/[)\]}]/.test(c)) { if (!depth--) return list }
    else if (c === ',' && !depth) { list.push(''); continue }
    list[list.length - 1] += code[at]
  }
  return list
}
const names = text => [...text.matchAll(/['"]([A-Z]\w*)['"]/g)].map(m => m[1])

test('every icon the interface asks for is in the set', () => {
  const asked = []
  for (const file of ['mcp-contract.js', ...readdirSync(new URL('../../src/', import.meta.url)).filter(f => f.endsWith('.js')).map(f => 'src/' + f)]) {
    const code = read(file)
    for (const m of code.matchAll(/(?<![\w.$]|function )(icon|ico|sceneGroup|groupHeader|disclosure|rowContent|menu|tab|handle|action|nav|option)\(/g)) {
      const argument = args(code, m.index + m[0].length)[helpers[m[1]]]?.trim()
      const where = file + ':' + code.slice(0, m.index).split('\n').length
      const found = names(argument || '')
      if (!found.length) assert.ok(passed.has(argument), `${where} takes its icon from "${argument}": teach this test where the name comes from`)
      asked.push(...found.map(name => [name, where]))
    }
  }
  const table = (file, pattern, count) => {
    const found = [...read(file).match(pattern)[0].matchAll(/\['[^']+', '([A-Z]\w*)'/g)].map(m => m[1])
    assert.equal(found.length, count, file)
    asked.push(...found.map(name => [name, file]))
  }
  table('src/app.js', /const tools = \[[\s\S]*?\n  \]/, 5)
  table('src/flow.js', /const categories = \[[\s\S]*?\n\]/, 10)
  asked.push(...names(read('src/editing.js').match(/const centerTool = .*/)[0]).map(name => [name, 'src/editing.js']))
  assert.ok(asked.length > 200, `only ${asked.length} icons found`)
  assert.deepEqual(asked.filter(([name]) => !icons[name]).map(entry => entry.join(' ')), [])
})
