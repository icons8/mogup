import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import './romanize.js'
import './russian-requests.js'
// The phrases are written as romanize() returns them and turned back into Cyrillic here,
// so the repository stays free of Russian text.
const letters = 'A,B,V,G,D,E,ZH,Z,I,J,K,L,M,N,O,P,R,S,T,U,F,H,TS,CH,SH,SCH,,Y,,E,YU,YA'.split(',')
const ru = text => text.replace(/SCH|ZH|TS|CH|SH|YU|YA|[A-Z]/g, letter => String.fromCodePoint(0x430 + letters.indexOf(letter)))
const {englishRequest, russianRequests, romanize, searchTerms} = globalThis
const read = name => readFileSync(new URL(name, import.meta.url), 'utf8').replaceAll('\r\n', '\n')
const slice = (source, from, to) => {
  const start = source.indexOf(from), end = source.indexOf(to, start)
  assert(start >= 0 && end > start, from)
  return source.slice(start, end)
}
const flow = read('flow.js'), agent = read('agent.js'), context = read('agent-context.js'), dot = read('dot-generation.js')
const chat = (item = {}) => Function('item', `
  const tr = key => key, bound = (v,a,b) => Math.max(a, Math.min(b, v)), current = () => item
  const chatLaptop = o => o?.kind === 'laptopAir', flexibleSheet = kind => kind === 'sheetA4', sheetBends = o => flexibleSheet(o?.kind), flatSheet = {bendX:0,bendY:0,waveX:0,waveY:0}
  ${read('assets/products.js')}
  ${slice(read('app.js'), 'const kinds = {', 'const parts')}
  for (const p of Object.values(products)) kinds[p.id] = p.name
  ${slice(flow, 'const renamedModels', '\n')}
  ${slice(flow, 'const retiredModels', '\n')}
  ${slice(flow, 'const patterns = {', 'function createFromPrompt(')}
  ${slice(agent, 'function isModelRequest(', 'async function connectAgent')}
  ${slice(agent, 'function localIdea(', '\n}\n')}
  }
  ${slice(context, 'function explicitImageRequest(', 'async function agentWorkflow')}
  ${slice(dot, 'function target(', 'function valid(')}
  return {promptKinds, clearCreation, parseColor, localIdea, isModelRequest, explicitImageRequest, target, backend}
`)(item)
const {promptKinds, clearCreation, parseColor, isModelRequest, explicitImageRequest, target, backend} = chat()

test('romanized phrases turn into Cyrillic and back', () => {
  for (const text of ['SCHIT', 'CHASHKA', 'YUDZU', 'TSVET a4']) assert.equal(romanize(ru(text)), text)
  assert.equal(englishRequest('Make a Mug'), 'Make a Mug')
})
test('Russian requests find the same objects', () => {
  for (const [text, kinds] of [['SDELAJ MOKAP BRELKA','keyRound'], ['SOZDAJ KADR S KRUZHKOJ','cup'], ['KRUZHKA S RUCHKOJ','cup'], ['VIZITKA 90×50','card90'], ['VIZITKA 85H55','cardEuro'],
    ['KOROBKU DLYA VIZITOK','box'], ['SCHIT','board6'], ['STAKAN DLYA LATTE','cupLatte'], ['STEKLYANNYJ STAKAN','cupGlass'], ['STEKLYANNAYA KRUZHKA','mugGlass'], ['AJFON 18 PRO','phone18Pro'], ['AJFON 17','phone17'], ['PIKSEL 11','phonePixel11'], ['AJPAD PRO','tabletPro13'],
    ['SOZDAJ PAPKU 90×50','folderPFI'], ['ZAKRYTAYA PAPKA','folderClosed'], ['TONKAYA RUCHKA','penEntity'], ['LISTOVKA A4','sheetA4'], ['BEJDZH UCHASTNIKA','badgeEvent'], ['KRUZHKU I BANKU','cup,can'],
    ['BELAYA FUTBOLKA','teeClassic'], ['MAJKU','teeClassic'], ['FUTBOLKA POLO','polo'], ['POLO','polo'], ['SVITSHOT','sweatshirt'], ['HUDI','hoodie'], ['TOLSTOVKU S KAPYUSHONOM','hoodie'], ['POLOSA',''],
    ['KOROBKA PODUSHKA','packPillow'], ['SHESTIGRANNAYA KOROBKA','packHex'], ['KOROBKA S RUCHKOJ','packGable'], ['KOROBKA PIRAMIDKA','packTetra'],
    ['PAKET MOLOKA','packMilk'], ['SKOSHENNAYA KOROBKA','packSlope'], ['DOJPAK','packPouch'], ['FLAKON S PIPETKOJ','dropperRound'], ['BUTYLKA DLYA CHAYA','flaskStrainer'], ['STALNAYA BUTYLKA','flaskCord'], ['BUTYLKA S KARABINOM','flaskHook'], ['ZASCHITNOE STEKLO',''], ['CHEHOL DLYA SMARTFONA',''], ['KOTA','']]) assert.equal(promptKinds(ru(text)).join(), kinds, text)
  const clear = text => clearCreation(ru(text), promptKinds(ru(text)))
  for (const text of ['SDELAJ MOKAP KRUZHKI', 'DOBAV KRASNUYU MATOVUYU KRUZHKU BEZ POLA', 'TRI BANKI']) assert(clear(text), text)
  for (const text of ['KRUZHKA NA PLYAZHE', 'PAPKA 228.6×304.8', 'CHASHKA']) assert(!clear(text), text)
})
test('Russian quick edits change the same settings', () => {
  const laptop = chat({kind:'laptopAir'}), sheet = chat({kind:'sheetA4'}), patch = (c, text) => c.localIdea(ru(text)).patch
  assert.equal(parseColor(ru('GOLUBOJ')), '#95ceeb')
  assert.deepEqual(patch(laptop, 'SDELAJ FON KRASNYM'), {ground:'#dc413a'})
  assert.deepEqual(patch(laptop, 'OTKROJ NOUTBUK NA 120°'), {lidAngle:120})
  assert.deepEqual(patch(laptop, 'ZAKROJ KRYSHKU'), {lidAngle:0})
  assert.deepEqual(patch(sheet, 'SOGNI NA 90°'), {bendX:90})
  assert.deepEqual(patch(sheet, 'VOLNA 30%'), {waveX:30})
  assert.deepEqual(patch(sheet, 'RASPRYAMI LIST'), {bendX:0,bendY:0,waveX:0,waveY:0})
  assert.deepEqual(patch(laptop, 'VYKLYUCHI PLYUS DARKER'), {tintShadows:false})
  assert.deepEqual(patch(laptop, 'VID SVERHU, MATOVYJ, BEZ POLA'), {floating:true,angle:0,elev:89.9,gloss:6})
})
test('a Russian refusal never starts a generation', () => {
  for (const text of ['SGENERIRUJ FON', 'OBMAZH GENERASHKOJ', 'SGENERIRUJ KADR BEZ PALMY']) assert(explicitImageRequest(ru(text)), text)
  for (const text of ['SGENERIRUJ FON BEZ II', 'SGENERIRUJ FOTO BEZ NEJROSETI', 'SGENERIRUJ KADR TOLKO 3d', 'SGENERIRUJ FON, NE ISPOLZUJ gpt Image', 'BEZ GENERATSII SGENERIRUJ FON',
    'SGENERIRUJ FOTO, NE RASHODUYA MOJ LIMIT', 'SGENERIRUJ MOKAPY']) assert(!explicitImageRequest(ru(text)), text)
  assert.equal(target(ru('SGENERIRUJ FOTO KAK FON')), 'background')
  assert.equal(target(ru('NARISUJ NAKLEJKU')), 'decal')
  assert.equal(target(ru('SGENERIRUJ KARTINKU')), 'frame')
  assert.equal(target(ru('SGENERIRUJ FON BEZ II')), null)
  assert.equal(backend(ru('SGENERIRUJ FON CHEREZ GENERATOR mogup')), 'app')
})
test('Russian model requests, exports and library search', () => {
  assert(isModelRequest(ru('SMODELIRUJ FLAKON')) && !isModelRequest(ru('SDELAJ FON TEMNEE')))
  assert(russianRequests.wantsExport(ru('SKACHAJ png')) && !russianRequests.wantsExport(ru('NE SKACHIVAJ png')))
  assert(searchTerms(ru('KRUZH')).includes('mug') && searchTerms(ru('BLOK')).includes('notebook'))
  assert.deepEqual(searchTerms('mug'), ['mug'])
})
