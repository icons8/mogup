import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
// The editor files are plain browser scripts: take the request parser out of them and run it on the real catalog.
const read = name => readFileSync(new URL('../../' + name, import.meta.url), 'utf8').replaceAll('\r\n', '\n')
const slice = (source, from, to) => {
  const start = source.indexOf(from), end = source.indexOf(to, start)
  assert(start >= 0 && end > start, from)
  return source.slice(start, end)
}
const flow = read('src/flow.js'), agent = read('src/agent.js'), app = read('src/app.js')
const load = (state = {}) => Function('state', `
  const {item} = state, tr = key => key, bound = (v,a,b) => Math.max(a, Math.min(b, v)), current = () => item
  const chatLaptop = o => o?.kind === 'laptopAir', flexibleSheet = kind => kind === 'sheetA4', sheetBends = o => flexibleSheet(o?.kind), flatSheet = {bendX:0,bendY:0,waveX:0,waveY:0}
  const openingOf = o => o?.controls ? {max: 100, half: 50, unit: '%', controls: o.controls} : ({folder: {max: 180, half: 110, unit: '°'}, box: {max: 100, half: 50, unit: '%'}, sticker: {max: 100, half: 50, unit: '%', names: 'peel'}, envelope: {max: 180, half: 110, unit: '°', sheet: true}})[({stickerRound: 'sticker', envelopeDL: 'envelope'})[o?.kind] ?? products[o?.kind]?.shape]
  ${read('src/romanize.js')}
  ${read('src/russian-requests.js')}
  ${read('assets/products.js')}
  ${slice(app, 'const kinds = {', 'const parts')}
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
  return {promptKinds, promptText, askedFold, clearCreation, parseColor, localIdea, isModelRequest, retiredModels, products, kinds}
`)(state)
const chat = load()
const kindsOf = text => chat.promptKinds(text).join()

test('every catalog name and search word finds its own object', () => {
  const owners = {}
  for (const p of Object.values(chat.products)) for (const name of [p.name, ...p.aliases]) (owners[name.toLowerCase()] ??= new Set()).add(p.id)
  // A word shared by several models, such as "macbook", opens one of them.
  for (const [name, ids] of Object.entries(owners)) {
    const found = chat.promptKinds('make a mockup of ' + name)
    assert(found.length === 1 && ids.has(found[0]), name + ' -> ' + found)
  }
})
test('ids of kinds and retired models keep working', () => {
  for (const id of ['can','bottle','box','cup','book']) assert.equal(kindsOf(id), id)
  for (const [id, now] of Object.entries(chat.retiredModels)) assert.equal(kindsOf(id), now)
})
test('requests name objects in plain words', () => {
  for (const [text, expected] of [
    ['Make a keyring mockup','keyRound'], ['make me a mug','cup'], ['Create a frame with a mug','cup'], ['a red can','can'], ['three cans','can'],
    ['Create a mockup for a bottle','bottle'], ['Can you make a mug mockup?','cup'], ['website mockup','siteWide'], ['phone','phone18Pro'],
    ['iPhone 18 Pro','phone18Pro'], ['iPhone 17 Pro','phone18Pro'], ['iPhone 17','phone17'], ['make an iphone mockup','phone18Pro'], ['Pixel 11','phonePixel11'], ['iPad','tabletAir'], ['iPad Pro','tabletPro13'], ['macbook','laptopAir'], ['notebooks','noteWire'],
    ['business card 90×50','card90'], ['business card 85x55','cardEuro'], ['square business card','cardSquare'], ['American business card','cardUS'],
    ['A4','sheetA4'], ['poster A2','posterA2'], ['vertical badge','badgeEvent'], ['flyer','flyerDL'], ['closed folder','folderClosed'],
    ['make a folder 90×50','folderClosed'], ['open folder','folderPFI'], ['a pocket folder','folderPFI'], ['a folder with pockets','folderPFI'], ['a slim pen','penEntity'], ['a pen','penMetal'], ['latte cup','cupLatte'], ['paper cup','cupLatte'],
    ['a glass','cupGlass'], ['two glasses','cupGlass'], ['glass mug','mugGlass'], ['a mug made of clear glass','mugGlass'], ['a metal camping mug','mugCamp'],
    ['mug and notebook','cup,noteWire'], ['a mug, a pen and a folder','cup,penMetal,folderClosed'], ['notebook with a pen','noteWire,penMetal'],
    ['box with a sleeve','boxSleeve'], ['a frosted glass bottle','bottle'], ['a tote','toteCotton'], ['a white t-shirt','teeClassic'], ['two tees','teeClassic'], ['polo shirt','polo'], ['a sweatshirt','sweatshirt'],
    ['black hoodies','hoodie'], ['hooded sweatshirt','hoodie'], ['a hoodie and a mug','hoodie,cup'], ['brochure','bookletA5'], ['iPhone SE','phone17'], ['a black iphone','phone18Pro'], ['coffee cup','cupLatte'], ['mug with a logo','cup'],
  ]) assert.equal(kindsOf(text), expected, text)
})
test('a new folder takes the angle named in the request', () => {
  for (const [text, angle] of [['a closed folder',0], ['a closed blue pocket folder',0], ['make a folder that is closed',0], ['an open folder',180],
    ['Make an open pocket folder and a mug',180], ['a folder',undefined], ['a half open folder',undefined], ['a folder and an open laptop',undefined]])
    assert.equal(chat.askedFold(chat.promptText(text)), angle, text)
})
test('an object named only as a purpose or a verb is not created', () => {
  for (const [text, expected] of [
    ['a box for business cards','box'], ['business card box','box'], ['mug box','box'], ['t-shirt box','box'], ['a phone case',''], ['a case for a smartphone',''], ['iphone 17 pro case',''],
    ['tempered glass',''], ['a white background',''], ['a mug I can print on','cup'], ['a boxer',''], ['canopy',''],
  ]) assert.equal(kindsOf(text), expected, text)
})
test('an unambiguous request opens the object, anything else is confirmed', () => {
  const clear = text => chat.clearCreation(text, chat.promptKinds(text))
  for (const text of ['Make a mug mockup','create a frame with a mug','a tall red bottle','three cans','can you make a glossy black bottle?','add a mug to this case',
    'a matte mug without the floor','a light blue mug','#ff8800 box','A4','iPhone 18 Pro','iPhone 17','Pixel 11','business card 90×50']) assert(clear(text), text)
  for (const text of ['a folder 228.6×304.8','a folder 90×50','a cup','a flask','a mug on a beach','packaging','a mug and a unicorn']) assert(!clear(text), text)
})
test('colors', () => {
  for (const [text, color] of [['red','#dc413a'],['a light blue mug','#95ceeb'],['blue','#365bc7'],['Mint green','#a9daca'],['GREY','#aaaab0'],['gray','#aaaab0'],
    ['make it #12ab34','#12ab34'],['a tiered blueprint',undefined]]) assert.equal(chat.parseColor(text), color, text)
})
test('quick edits of the open frame', () => {
  const patch = (text, item, point) => load({item}).localIdea(text, point).patch
  const sheet = {kind:'sheetA4'}, laptop = {kind:'laptopAir'}, folder = {kind:'folderPFI'}, box = {kind:'boxDrawer'}, sticker = {kind:'stickerRound'}, envelope = {kind:'envelopeDL'}
  for (const [text, expected, item] of [
    ['Make it blue',{color:'#365bc7'}], ['a white background',{ground:'#ffffff'}], ['White background without a floor',{ground:'#ffffff',floating:true}],
    ['make it red, no floor',{color:'#dc413a',floating:true}], ['put it on the floor',{floating:false}], ['view from above',{angle:0,elev:89.9}],
    ['front view',{angle:0,elev:0}], ['matte',{gloss:6}], ['glossy',{gloss:85}],
    ['turn on Plus Darker',{tintShadows:true}], ['turn off plus darker',{tintShadows:false}], ['match the shadows to the background',{tintShadows:true}],
    ['close the laptop',{lidAngle:0},laptop], ['open the lid',{lidAngle:90},laptop], ['open the lid to 45°',{lidAngle:45},laptop], ['open the lid to 45 degrees',{lidAngle:45},laptop],
    ['open the lid',{}], ['bend the sheet',{bendX:-110},sheet], ['bend it 60 degrees lengthwise',{bendY:60},sheet], ['roll it into a spiral',{bendX:-225,bendY:210},sheet],
    ['straighten it',{bendX:0,bendY:0,waveX:0,waveY:0},sheet], ['unroll the sheet',{bendX:0,bendY:0,waveX:0,waveY:0},sheet],
    ['add a wave of 30%',{waveX:30},sheet], ['remove the waves',{waveX:0,waveY:0},sheet], ['bend it the other way',{bendReverse:true},{...sheet,bendX:-110}],
    ['fold the folder',{fold:0},folder], ['close the folder',{fold:0},folder], ['open the folder',{fold:180},folder], ['unfold the folder',{fold:180},folder],
    ['fold the folder to 60 degrees',{fold:60},folder], ['open the folder to 60°',{fold:60},folder], ['open the folder halfway',{fold:110},folder], ['half open the folder',{fold:110},folder],
    ['a red folder',{color:'#dc413a'},folder], ['fold the folder',{}],
    ['open the box',{fold:100},box], ['close the box',{fold:0},box], ['open the lid halfway',{fold:50},box], ['open it to 30%',{fold:30},box], ['open the folder to 50%',{fold:90},folder],
    ['remove the lid',{fold:100},box], ['take the cap off',{fold:100},box], ['uncap it',{fold:100},box], ['put the cap back on',{fold:0},box], ['a red cap',{color:'#dc413a'},box], ['remove the stopper',{fold:100},box], ['put the lid back on',{fold:0},box], ['remove the logo from the lid',{},box], ['get close to the box',{},box], ['a close-up',{},box],
    ['peel the corner',{fold:50},sticker], ['fold the corner back',{fold:100},sticker], ['peel it to 30%',{fold:30},sticker], ['lay the sticker flat',{fold:0},sticker], ['a red sticker',{color:'#dc413a'},sticker],
    ['open the envelope',{fold:180},envelope], ['close the envelope',{fold:0},envelope], ['open the envelope halfway',{fold:110},envelope],
    ['pull the sheet out',{pull:100},envelope], ['open the envelope and pull the letter out',{pull:100},envelope], ['pull the sheet halfway out',{pull:50},envelope],
    ['slide the sheet out 30%',{pull:30},envelope], ['put the sheet back in',{pull:0},envelope], ['hide the letter',{pull:0},envelope],
    ['pull the sheet out',{},box], ['put a logo on the sheet',{},envelope], ['a red sheet',{color:'#dc413a'},envelope],
    ['turn on the strap',{strap:true},{kind:'badgeClip'}], ['add a lanyard',{strap:true},{kind:'badgeEvent'}], ['turn off the strap',{strap:false},{kind:'badgeClip'}],
    ['without the lanyard',{strap:false},{kind:'badgeEvent'}], ['a red strap',{strapColor:'#dc413a'},{kind:'badgeClip'}], ['turn on the strap',{},sheet],
    ['turn off the screen glare',{glare:false},{kind:'phone17'}], ['add the glare back',{glare:true},{kind:'laptopAir'}], ['turn off the glare',{},sheet],
    ['how are you',{}],
  ]) assert.deepEqual(patch(text, item), expected, text)
  // Named parts have sliders of their own. Without a name the words are about all of it.
  const cabinet = {kind:'cabinet', controls:[{name:'Drawer',max:100,unit:'%'},{name:'Doors',max:95,unit:'°'}]}
  for (const [text, openParts] of [
    ['open the drawer',{Drawer:100}], ['open only the drawer',{Drawer:100,Doors:0}], ['pull the drawer out halfway',{Drawer:50}], ['close the doors',{Doors:0}], ['open the door to 30°',{Doors:30}],
    ['open the drawer and close the doors',{Drawer:100,Doors:0}], ['open the drawer and the doors',{Drawer:100,Doors:95}], ['open the drawer and the doors halfway',{Drawer:50,Doors:48}],
    ['slide the drawer back in',{Drawer:0}], ['push the drawer in, then open the doors',{Drawer:0,Doors:95}], ['open the drawer to 40%',{Drawer:40}],
  ]) assert.deepEqual(patch(text, cabinet), {openParts}, text)
  for (const [text, expected] of [['open it',{fold:100}], ['close it',{fold:0}], ["open the drawer but don't touch the doors",{}], ['a red drawer',{color:'#dc413a'}]]) assert.deepEqual(patch(text, cabinet), expected, text)
  const pair = {kind:'cabinet', controls:[{name:'Left door',max:95,unit:'°'},{name:'Right door',max:95,unit:'°'},{name:'Drawer 2',max:100,unit:'%'}]}
  for (const [text, openParts] of [['open the left door',{'Left door':95}], ['open the doors',{'Left door':95,'Right door':95}], ['open the drawer',{'Drawer 2':100}]]) assert.deepEqual(patch(text, pair), {openParts}, text)
  assert.deepEqual(patch('red', null, {target:laptop,material:1}), {cap:'#dc413a'})
  assert.deepEqual(patch('red', null, {target:null}), {ground:'#dc413a'})
})
test('requests that need a new model', () => {
  for (const text of ['Build a folder from this dieline','Make a glass 124 mm high','I need a box with a window','add a new object',
    'I need an envelope 162 × 114 mm','A square brochure 210x210, partly open','round sticker 80 x 80 mm','Make a badge 90 × 130 on a strap','I want a hardcover book',
    'Make a slide-out box 140 × 90 × 40 mm, slightly open','Make a dark red box 200 × 150 × 80 mm with my logo','Create a rectangular sticker, a rectangle 90 × 60 mm']) assert(chat.isModelRequest(text), text)
  for (const text of ['make the logo on the box 200 x 100','Make a logo for the box 200 x 100','make a light background','Make the background white','make the logo larger','thank you','open the box','close the envelope','scale the box to 200 x 100','peel the sticker','open the folder to 90']) assert(!chat.isModelRequest(text), text)
})
test('the instructions name the side each yaw sign turns to', () => {
  assert(read('src/agent-context.js').includes('Left and right are as the viewer sees them: lowering yaw turns the front to the left, raising it to the right. If a sheet'))
})
test('image generation needs an explicit request', () => {
  const context = read('src/agent-context.js')
  const explicit = Function(slice(context, 'function explicitImageRequest(', '\n}\n') + '\n}\nreturn explicitImageRequest')()
  // The same requests as in case_agent_test.py, which needs a browser.
  for (const text of [
    "generate mockups", "render 3D", "without generation generate a background",
    "do not generate a background", "don't generate a photo", "no photo, without generating",
    "Generate 3D mockups, change the background to green", "don’t generate a background", "do not generate an image",
    "no image generation", "without image generation", "Generate a frame in 3D",
    "Generate a frame in 3D without GPT Image", "generate a background without AI", "generate a photo without a neural network",
    "generate a frame, only 3D", "generate a background, do not use GPT Image", "generate a photo without spending the limit",
    "Generate a background without using GPT Image", "generate a background without any neural network", "generate a photo without using up my limit",
    "generate a background with no use of AI", "generate a frame without GPT Image", "generate an image without AI",
    "generate a background without neural networks", "generate a frame only 3D", "generate an image, do not use GPT Image",
    "generate a frame without using credits", "generate a background without the use of GPT Image", "generate a photo without spending any credits",
    "generate a photo, don't use any AI",
  ]) assert.equal(explicit(text), false, text)
  for (const text of [
    "generate a background", "please generate the background", "Generate a frame without a palm tree",
    "generate an image", "For me generate a background", "in this scene generate a photo",
    "No palms, generate a background", "Without palms generate a background", "Without palms generate a background with AI",
  ]) assert.equal(explicit(text), true, text)
})
