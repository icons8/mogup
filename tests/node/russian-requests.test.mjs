import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import '../../src/romanize.js'
import '../../src/russian-requests.js'
// The phrases are written as romanize() returns them and turned back into Cyrillic here,
// so the repository stays free of Russian text.
const letters = 'A,B,V,G,D,E,ZH,Z,I,J,K,L,M,N,O,P,R,S,T,U,F,H,TS,CH,SH,SCH,,Y,,E,YU,YA'.split(',')
const ru = text => text.replace(/SCH|ZH|TS|CH|SH|YU|YA|[A-Z]/g, letter => String.fromCodePoint(0x430 + letters.indexOf(letter)))
const {englishRequest, russianRequests, romanize, searchTerms} = globalThis
const read = name => readFileSync(new URL('../../' + name, import.meta.url), 'utf8').replaceAll('\r\n', '\n')
const slice = (source, from, to) => {
  const start = source.indexOf(from), end = source.indexOf(to, start)
  assert(start >= 0 && end > start, from)
  return source.slice(start, end)
}
const flow = read('src/flow.js'), agent = read('src/agent.js'), context = read('src/agent-context.js'), dot = read('src/dot-generation.js')
const chat = (item = {}) => Function('item', `
  const tr = key => key, bound = (v,a,b) => Math.max(a, Math.min(b, v)), current = () => item
  const chatLaptop = o => o?.kind === 'laptopAir', flexibleSheet = kind => kind === 'sheetA4', sheetBends = o => flexibleSheet(o?.kind), flatSheet = {bendX:0,bendY:0,waveX:0,waveY:0}
  const openingOf = o => o?.controls ? {max: 100, half: 50, unit: '%', controls: o.controls} : ({folder: {max: 180, half: 110, unit: '°'}, box: {max: 100, half: 50, unit: '%'}, sticker: {max: 100, half: 50, unit: '%', names: 'peel'}, envelope: {max: 180, half: 110, unit: '°', sheet: true}})[({stickerRound: 'sticker', envelopeDL: 'envelope'})[o?.kind] ?? products[o?.kind]?.shape]
  ${read('assets/products.js')}
  ${slice(read('src/app.js'), 'const kinds = {', 'const parts')}
  for (const p of Object.values(products)) kinds[p.id] = p.name
  ${slice(flow, 'const renamedModels', '\n')}
  ${slice(flow, 'const retiredModels', '\n')}
  ${slice(flow, 'const patterns = {', 'function createFromPrompt(')}
  ${slice(agent, 'function isModelRequest(', 'async function connectAgent')}
  const litScreen = kind => ['phone','tablet','laptop','monitor','watch'].includes(products[kind]?.device)
  const canStrap = kind => products[kind]?.shape === 'badge', partColor = part => ['color', 'cap', 'ring', 'strapColor'][part]
  ${slice(agent, 'function askedParts(', '\n}\nfunction localIdea(')}
  }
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
    ['SOZDAJ PAPKU 90×50','folderClosed'], ['OTKRYTAYA PAPKA','folderPFI'], ['ZAKRYTAYA PAPKA','folderClosed'], ['TONKAYA RUCHKA','penEntity'], ['LISTOVKA A4','sheetA4'], ['BEJDZH UCHASTNIKA','badgeEvent'], ['KRUZHKU I BANKU','cup,can'],
    ['BELAYA FUTBOLKA','teeClassic'], ['MAJKU','teeClassic'], ['FUTBOLKA POLO','polo'], ['POLO','polo'], ['SVITSHOT','sweatshirt'], ['HUDI','hoodie'], ['TOLSTOVKU S KAPYUSHONOM','hoodie'], ['POLOSA',''],
    ['KOROBKA PODUSHKA','packPillow'], ['SHESTIGRANNAYA KOROBKA','packHex'], ['KOROBKA S RUCHKOJ','packGable'], ['KOROBKA PIRAMIDKA','packTetra'],
    ['PAKET MOLOKA','packMilk'], ['SKOSHENNAYA KOROBKA','packSlope'], ['DOJPAK','packPouch'], ['BUMAZHNYJ PAKET','bagPaper'], ['PAKET S RUCHKAMI','bagPaper'], ['KONVERT','envelopeDL'], ['RASKRYTYJ BUKLET','brochureOpen'], ['BUKLET','bookletA5'], ['SHNUROK DLYA BEJDZHA','lanyardHook'], ['LENTA DLYA BEJDZHA','lanyardHook'], ['KRUGLAYA NAKLEJKA','stickerRound'], ['FLAKON S PIPETKOJ','dropperRound'], ['BUTYLKA DLYA CHAYA','flaskStrainer'], ['STALNAYA BUTYLKA','flaskCord'], ['BUTYLKA S KARABINOM','flaskHook'], ['MARMELADKA','gummy'], ['KUSOK MYLA','soapBar'], ['LEDENETS NA PALOCHKE','lollipop'],
    ['CHEHOL DLYA NAUSHNIKOV','budsCase'], ['SILIKONOVYJ BRASLET','wristband'], ['SILIKONOVYJ BRELOK','keyBarrel'], ['KRUGLYJ SILIKONOVYJ BRELOK','keyDisc'], ['BRELOK DOMIK','keyHouse'],
    ['MONITOR','monitor27'], ['UMNYE CHASY','watch46'], ['SHTENDER','aBoard'], ['ROLL AP','rollUp'], ['ROLLAP','rollUp'], ['DOJPAK S NOSIKOM','pouchSpout'], ['KOSMETICHKA','bagCosmetic'],
    ['PAKET S BEGUNKOM','bagSlider'], ['PAKET DLYA KOFE','bagCoffee'], ['PAKET IZ FOLGI','pouchFlat'], ['PAKET S BIRKOJ','pouchFlat'],
    ['BANOCHKA KREMA','creamJar'], ['TYUBIK KREMA','creamTube'], ['FLAKON S DOZATOROM','pumpBottle'], ['BALZAM DLYA GUB','balmStick'], ['ZASCHITNOE STEKLO',''], ['CHEHOL DLYA SMARTFONA',''], ['KOTA','']]) assert.equal(promptKinds(ru(text)).join(), kinds, text)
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
  const folder = chat({kind:'folderClosed'})
  for (const [text, fold] of [['SLOZHI PAPKU', 0], ['ZAKROJ PAPKU', 0], ['RASKROJ PAPKU', 180], ['OTKROJ PAPKU', 180], ['PRIOTKROJ PAPKU', 110], ['SLOZHI PAPKU NA 60°', 60]]) assert.deepEqual(patch(folder, text), {fold}, text)
  const box = chat({kind:'boxDrawer'})
  for (const [text, fold] of [['ZAKROJ KOROBKU', 0], ['OTKROJ KOROBKU', 100], ['PRIOTKROJ KRYSHKU', 50], ['SNIMI KRYSHKU', 100], ['SNIMI PROBKU', 100], ['VERNI KRYSHKU', 0], ['OTKROJ KOROBKU NA 30%', 30]]) assert.deepEqual(patch(box, text), {fold}, text)
  const sticker = chat({kind:'stickerRound'})
  for (const [text, fold] of [['OTOGNI UGOLOK', 50], ['ZAGNI UGOLOK', 50], ['OTVERNI UGOLOK SILNEE', 100], ['OTOGNI NA 30%', 30], ['RASPRAV UGOLOK', 0], ['RAZGLAD NAKLEJKU', 0]]) assert.deepEqual(patch(sticker, text), {fold}, text)
  const cabinet = chat({kind:'cabinet', controls:[{name:'Drawer',max:100,unit:'%'},{name:'Doors',max:95,unit:'°'}]})
  for (const [text, openParts] of [['OTKROJ YASCHIK', {Drawer:100}], ['OTKROJ TOLKO YASCHIK', {Drawer:100,Doors:0}], ['VYDVIN YASCHIK NAPOLOVINU', {Drawer:50}], ['PRIOTKROJ DVERTSY', {Doors:48}], ['ZAKROJ DVERTSU', {Doors:0}],
    ['ZADVIN YASCHIK', {Drawer:0}], ['OTKROJ YASCHIK I DVERTSY', {Drawer:100,Doors:95}], ['OTKROJ YASCHIK I ZAKROJ DVERTSY', {Drawer:100,Doors:0}]]) assert.deepEqual(patch(cabinet, text), {openParts}, text)
  assert(isModelRequest(ru('SDELAJ TUMBU 400x500x350 MM S YASCHIKOM I DVUMYA DVERTSAMI')) && isModelRequest(ru('SDELAJ DEREVYANNYJ YASCHIK 300x200x150 MM')))
  const envelope = chat({kind:'envelopeDL'})
  for (const [text, expected] of [['OTKROJ KONVERT', {fold:180}], ['PRIOTKROJ KONVERT', {fold:110}], ['ZAKROJ KONVERT', {fold:0}], ['VYTASCHI LIST', {pull:100}], ['DOSTAN PISMO', {pull:100}], ['VYTASCHI LIST NA 30%', {pull:30}],
    ['SPRYACH LIST', {pull:0}]]) assert.deepEqual(patch(envelope, text), expected, text)
  assert.deepEqual(patch(sheet, 'SOGNI NA 90°'), {bendX:90})
  assert.deepEqual(patch(sheet, 'VOLNA 30%'), {waveX:30})
  assert.deepEqual(patch(sheet, 'RASPRYAMI LIST'), {bendX:0,bendY:0,waveX:0,waveY:0})
  const badge = chat({kind:'badgeClip'})
  assert.deepEqual(patch(badge, 'VKLYUCHI REMESHOK'), {strap:true})
  assert.deepEqual(patch(badge, 'VYKLYUCHI REMESHOK'), {strap:false})
  assert.deepEqual(patch(badge, 'UBERI REMESHOK'), {strap:false})
  assert.deepEqual(patch(chat({kind:'phone17'}), 'UBERI BLIK S EKRANA'), {glare:false})
  assert.deepEqual(patch(chat({kind:'phone17'}), 'VKLYUCHI BLIKI'), {glare:true})
  assert.deepEqual(patch(badge, 'KRASNYJ REMESHOK'), {strapColor:'#dc413a'})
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
  // A board of the case is not a new model.
  for (const text of [ru('SOBERI SETKU IZ ETIH MOKAPOV, KVADRAT, TEMNYJ FON, SOHRANI V PDF'), ru('DOBAV MOKAP NA BORD'), 'Put these mockups on a board', 'Make a board of these mockups']) assert(!isModelRequest(text), text)
  for (const text of [ru('POSTAV KOROBKU NA BORD'), ru('SDELAJ SETKU IZ KOROBOK'), ru('SDELAJ KRUZHKU KRUPNEE NA BORDE'), ru('SDELAJ BORD S KRUZHKOJ'), 'Put the box on the board', 'Make a board with a box and a mug', 'Create a card grid from these mockups', 'Make the mug bigger on the board']) assert(!isModelRequest(text), text)
  // A new thing stays one, wherever it goes next.
  for (const text of [ru('SDELAJ KOROBKU 200x150x80 I POSTAV NA BORD'), ru('SOZDAJ NOVUYU KOROBKU DLYA BORDA'), 'Make a box on the board', 'Build a new gift box 200x150x80 and put it on the board', 'I need a cardboard box for the board']) assert(isModelRequest(text), text)
  assert(isModelRequest(ru('SDELAJ SITI BORD')) && isModelRequest(ru('SDELAJ BILBORD')))
  assert(isModelRequest(ru('SMODELIRUJ FLAKON')) && !isModelRequest(ru('SDELAJ FON TEMNEE')))
  for (const text of ['SDELAJ KOROBKU S KRYSHKOJ 200x150x80, CHTOBY OTKRYVALAS', 'NUZHEN KONVERT 162x114', 'BROSHYURA 21x21 SM', 'SDELAJ KRUGLUYU NAKLEJKU 8 SM',
    'BEJDZH 90x130 S REMESHKOM', 'SDELAJ TVERDUYU KNIGU 130x200x22',
    'SDELAJ KRASNUYU KOROBKU 200x150x80 S MOIM LOGOTIPOM', 'SOZDAJ GLYANTSEVUYU PAPKU 220x310, TSVET SINIJ']) assert(isModelRequest(ru(text)), text)
  for (const text of ['SDELAJ LOGOTIP NA KOROBKE 200x100', 'SDELAJ FON KOROBKI 200x100','OTKROJ KOROBKU', 'ZAKROJ KONVERT', 'OTOGNI UGOLOK NAKLEJKI', 'PRIOTKROJ KNIGU']) assert(!isModelRequest(ru(text)), text)
  for (const text of ['V RUKE', 'RUKI DERZHAT KRUZHKU', 'PALTSY NA RUCHKE', 'LADON SBOKU', 'CHELOVEK S KRUZHKOJ', 'LIMON PERED KRUZHKOJ'].map(ru).concat(
    'Generate a frame with a hand holding the mug', 'a woman at the table', 'a lemon in front of the mug', 'a leaf in front of the white bottle', 'Generate a photo, a hand in front of the mug', 'no text, a hand on the handle'))
    assert(russianRequests.coversFront(text), text)
  for (const text of ['KRUZHKA S BELOJ RUCHKOJ', 'RUKAV SVITERA', 'PALMY U MORYA', 'BEZ RUK I LYUDEJ', 'PEREDELAJ KADR', 'KRUZHKA PERED OKNOM', 'KAFE, LYUDI NA FONE'].map(ru).concat(
    'Generate a frame with soft light', 'a handmade mug, handle to the left', 'a mug on wet slate, no hands or people', 'a mug in front of a window', 'a cafe with people in the background'))
    assert(!russianRequests.coversFront(text), text)
  assert(russianRequests.wantsExport(ru('SKACHAJ png')) && !russianRequests.wantsExport(ru('NE SKACHIVAJ png')))
  assert(searchTerms(ru('KRUZH')).includes('mug') && searchTerms(ru('BLOK')).includes('notebook'))
  assert.deepEqual(searchTerms('mug'), ['mug'])
})
