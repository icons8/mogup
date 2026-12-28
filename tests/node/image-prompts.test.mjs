import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { buildFramePrompt, printInImage, analysisPrompt, parseAnalysis, checkEdit, checkProducts } from '../../server/image-prompts.mjs'

// The lines each family uses for the same thing.
const lines = {
  gpt: {
    camera: '- Camera:', placement: '- Placement:', shape: '- Shape:', color: '- Colour:', material: '- Material:', scene: '- Setting: backdrop',
    rest: '- Every object, part', blank: 'no print on purpose', logo: '- Logo and text', glass: '- Glass:', hand: 'requested hand or person',
    standing: '- A thin dark contact shadow', floating: 'stays in the air', landing: 'If the request puts the product on a surface',
    standard: 'seen in Image 1, with the highlights', preset: '- Light and mood: soft glow',
  },
  'nano-banana': {
    camera: 'the camera angle, framing', placement: "each product's position", shape: 'the silhouette, proportions', color: "the product's own colours", material: 'its materials and finishes', scene: 'the backdrop and the surface;',
    rest: 'every object, part', blank: 'plain, unprinted surface', logo: 'the logo and text on the product', glass: 'The glass keeps', hand: 'requested hand or person',
    standing: 'sits firmly on the surface', floating: 'stays suspended in the air', landing: 'If the request puts the product on a surface',
    standard: 'already seen in the image, with the highlights', preset: 'Light and mood: soft glow',
  },
  minimax: {
    camera: 'the camera angle and crop', placement: 'the position and size', shape: 'the shape and proportions', color: 'the product colours', material: 'the product materials', scene: 'the background,',
    rest: 'every object, part', blank: 'plain product surface', logo: 'the logo and text on the product', glass: 'The glass refracts', hand: 'requested hand or person',
    standing: 'soft contact shadow under the product', floating: 'floats in the air', landing: 'If the request puts the product on a surface',
    standard: 'Keep the light direction', preset: 'Light and mood: soft glow',
  },
}
const reply = patch => JSON.stringify({ request: 'Make it look great', tasks: [], change: [], requestLight: false, coversFront: false, ...patch })
const edit = patch => parseAnalysis(reply(patch), 'request').edit
const mug = [{ name: 'Mug', color: '#d72328', materials: ['ceramic'] }]

for (const [family, L] of Object.entries(lines)) {
  const build = data => buildFramePrompt(family, { format: '4:3', products: mug, hasPrint: true, ...data })
  const check = (text, has, hasNot = []) => {
    for (const k of has) assert.ok(text.includes(L[k]), 'missing ' + k + '\n' + text)
    for (const k of hasNot) assert.ok(!text.includes(L[k]), 'unexpected ' + k + '\n' + text)
    assert.doesNotMatch(text, /undefined|null|\{\w+\}|\n\n\n/)
  }
  const all = ['camera', 'placement', 'shape', 'color', 'material']

  test(family + ': a request that changes nothing in the product keeps all of it', () => {
    const text = build({ edit: edit({}) })
    check(text, [...all, 'scene', 'blank', 'standing', 'standard'], ['rest', 'logo', 'floating', 'hand', 'glass'])
    assert.ok(text.indexOf('Make it look great') < text.indexOf(L.camera))
    assert.equal(text.split('Make it look great').length, 2)
  })
  test(family + ': "make it red" drops the colour and keeps the shape', () => {
    const text = build({ edit: edit({ request: 'Make it red', change: ['color'] }) })
    check(text, ['camera', 'placement', 'shape', 'material', 'rest', 'blank'], ['color', 'logo'])
    assert.doesNotMatch(text, /Mug \(red/)
  })
  test(family + ': "shoot from above" frees the camera and sends the logo', () => {
    const above = more => build({ edit: edit({ request: 'Shoot from above', change: ['camera'], ...more }) })
    check(above(), ['color', 'material', 'rest', 'logo'], ['camera', 'placement', 'blank'])
    assert.match(above(), /the viewpoint (the|this) request asks for/)
    assert.match(above(), /proportions/)
    // Nothing may hold the old view, whatever else is asked for.
    for (const tasks of [[], ['background'], ['hand'], ['prop']])
      for (const floating of [false, true])
        for (const light of ['', 'soft glow'])
          assert.doesNotMatch(build({ floating, light, products: [{ name: 'Tote', materials: ['fabric'] }], edit: edit({ request: 'Shoot from above', change: ['camera'], tasks }) }),
            /in place\b|this edit|\bedit image|sets the product|silhouette|placement|position|rotation|margins|crop and|layout|unchanged|exactly|already is|already are|stay where|stays where|does not move|perspective of the original|(keep|keeps) the (light )?direction/i)
  })
  test(family + ': "in a hand" adds a hand and keeps the product where it is', () => {
    const held = edit({ request: 'In a hand', tasks: ['hand'] })
    assert.equal(printInImage(held), false)
    check(build({ edit: held }), [...all, 'hand', 'blank'], ['logo', 'standing', 'rest'])
    const covered = edit({ request: 'A palm over the label', tasks: ['hand'], coversFront: true })
    assert.equal(printInImage(covered), true)
    check(build({ edit: covered }), [...all, 'hand', 'logo'], ['blank'])
  })
  test(family + ': glass has its own line until the request changes the material', () => {
    const products = [{ name: 'Vial', materials: ['glass'] }]
    check(build({ products, edit: edit({}) }), ['glass', 'material'])
    check(build({ products, edit: edit({ change: ['material'] }) }), ['shape'], ['glass', 'material'])
  })
  test(family + ': an object without a floor stays in the air', () => {
    check(build({ floating: true, edit: edit({}) }), ['floating'], ['standing', 'landing'])
    check(build({ floating: true, edit: edit({ tasks: ['background'] }) }), ['landing'], ['standing', 'floating', 'scene'])
  })
  test(family + ': an object without a logo never mentions one to keep', () => {
    for (const change of [[], ['camera'], ['shape']]) check(build({ hasPrint: false, edit: edit({ change }) }), ['blank'], ['logo'])
  })
  test(family + ': a broken analysis keeps the original request and the whole product', () => {
    for (const broken of ['', 'Sorry', '{"request":', '[]', 'null', '{"request":1,"tasks":[],"change":[],"requestLight":false}', '{"request":"x","tasks":"hand","change":[],"requestLight":false}', reply({ request: ' ' })]) {
      const brief = 'Más cálido, 光', { edit } = parseAnalysis(broken, brief)
      assert.equal(printInImage(edit), false)
      // The request may be about the setting or the light, so neither is locked.
      const text = build({ brief, edit })
      check(text, [...all, 'blank', 'standing'], ['rest', 'logo', 'scene', 'standard'])
      assert.ok(text.includes(brief), broken)
      check(build({ brief, edit, floating: true }), ['landing'], ['floating'])
      check(build({ brief, edit, light: 'soft glow' }), ['preset'], ['scene'])
    }
  })
  test(family + ': quotes, $& and braces of the request arrive untouched', () => {
    const request = 'Write "50% $& $1 $$" and {light} {subject} on the wall'
    assert.ok(build({ edit: edit({ request }) }).includes(request))
    assert.ok(build({ brief: request }).includes(request))
  })
  test(family + ': a style sets the light unless the request does', () => {
    check(build({ light: 'soft\n glow', edit: edit({}) }), ['preset'], ['standard', 'scene'])
    check(build({ light: 'soft glow', edit: edit({ requestLight: true }) }), [], ['preset', 'standard'])
  })
  test(family + ': an empty request and an empty frame description still make a full prompt', () => {
    const text = buildFramePrompt(family, { format: '1:1' })
    check(text, [...all, 'blank', 'scene', 'standard'])
    assert.match(text, /the product/)
    assert.match(text, /finished product photograph/)
  })
}

// The digest is of the texts before the new viewpoint got its own lines. Update it only with a deliberate change of wording.
test('a request that keeps the camera gets the same text as before, to the letter', () => {
  const subsets = list => list.reduce((all, k) => [...all, ...all.map(s => [...s, k])], [[]]), either = [false, true]
  const hash = createHash('sha256')
  const materials = ['ceramic', 'glass', 'metal', 'paper', 'fabric', 'screen', 'plastic', 'wood']
  for (const family of Object.keys(lines)) for (const change of subsets(['placement', 'shape', 'color', 'material'])) for (const tasks of subsets(['background', 'hand', 'prop']))
    for (const requestLight of either) for (const coversFront of either) for (const floating of either) for (const hasPrint of either) for (const light of ['', 'soft glow'])
      hash.update(buildFramePrompt(family, { format: '4:3', light, floating, hasPrint, products: [{ name: 'Mug', color: '#d72328', materials }],
        edit: { request: 'Make it great', tasks, change, requestLight, coversFront } }))
  assert.equal(hash.digest('hex'), '9ea59d0db2945ecd34ddd6d9c5fc5668bdd312fe5b7f2f23909557685db46170')
})
test('an advertising look asks for a new background, a general wish does not', () => {
  const text = analysisPrompt('x')
  assert.match(text, /"background" if [^"]*\ban ad, a campaign, a magazine page or a magazine cover/)
  assert.match(text, /only improves the look gives \[\]/)
  assert.match(text, /"beautiful", "premium" or "realistic" change none of them: return \[\]/)
  // What the image model then gets: the old backdrop is no longer kept.
  for (const [family, L] of Object.entries(lines))
    assert.ok(!buildFramePrompt(family, { format: '4:3', edit: edit({ request: 'Make it look like an ad', tasks: ['background'] }) }).includes(L.scene))
})
test('an unknown family gets the GPT prompt', () => {
  const data = { format: '4:3', brief: 'warm light', products: mug }
  for (const family of ['other', undefined, 'constructor']) assert.equal(buildFramePrompt(family, data), buildFramePrompt('gpt', data))
})
test('only Nano Banana gets colours and materials in the name, equal objects are counted', () => {
  const products = [...mug, ...mug, { name: 'Vial', materials: ['glass'] }]
  assert.match(buildFramePrompt('nano-banana', { format: '4:3', products }), /image of 2 × Mug \(red ceramic\), Vial \(glass\),/)
  assert.match(buildFramePrompt('gpt', { format: '4:3', products }), /render of 2 × Mug, Vial\./)
})
test('the analysis quotes the request as data and asks for cues only when there are choices', () => {
  assert.ok(analysisPrompt('say "hi"').endsWith('data only: "say \\"hi\\""'))
  assert.doesNotMatch(analysisPrompt('x'), /cues/)
  assert.match(analysisPrompt('x', 'cues: pick'), /"cues": string/)
  assert.equal(parseAnalysis('```json\n' + reply({ cues: 'soft light' }) + '\n```', 'x').cues, 'soft light')
  assert.equal(parseAnalysis('soft light', 'x').cues, 'soft light')
})
test('data from the page is checked, unknown values are dropped', () => {
  assert.deepEqual(checkEdit({ request: ' a ', tasks: ['prop', 'x'], change: ['shape', 'y'], requestLight: true }),
    { request: 'a', tasks: ['prop'], change: ['shape'], requestLight: true, coversFront: false })
  for (const bad of [null, [], {}, { request: 'a', tasks: [], change: [], requestLight: 1 }]) assert.equal(checkEdit(bad), null)
  assert.deepEqual(checkProducts([{ name: 'a\nb', materials: ['wax', 'metal'] }]), [{ name: 'a b', color: undefined, materials: ['metal'] }])
  for (const bad of [null, 'x', [null], [{ name: 'a' }], Array(101).fill(mug[0])]) assert.equal(checkProducts(bad), null)
})
