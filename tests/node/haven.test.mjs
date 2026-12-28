import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { havenGLB, havenList, havenHdriList, havenHDR } from '../../server/haven.mjs';
const original = globalThis.fetch;
after(() => { globalThis.fetch = original; });

test('builds a self-contained GLB and rejects an unknown resource', async () => {
  const gltf = { asset: { version: '2.0' }, buffers: [{ uri: 'mesh.bin', byteLength: 3 }], bufferViews: [{ buffer: 0, byteLength: 3 }], images: [{ uri: 'tex.png' }] };
  gltf.textures = [{ source: 0 }]
  gltf.materials = [{ pbrMetallicRoughness: {
    baseColorTexture: { index: 0 }, baseColorFactor: [.7, .45, .12, 1],
    metallicRoughnessTexture: { index: 0 }, metallicFactor: .9, roughnessFactor: .24,
  } }]
  const entry = { url: 'https://dl.polyhaven.org/model.gltf', include: { 'mesh.bin': { url: 'https://dl.polyhaven.org/mesh.bin', size: 3 }, 'tex.png': { url: 'https://dl.polyhaven.org/tex.png', size: 2 } } };
  globalThis.fetch = async url => {
    const path = new URL(url).pathname;
    return new Response(path.startsWith('/files/') ? JSON.stringify({ gltf: { '1k': { gltf: entry } } }) : path.endsWith('.gltf') ? JSON.stringify(gltf) : path.endsWith('.bin') ? Buffer.from([1, 2, 3]) : Buffer.from([4, 5]));
  };
  const b = await havenGLB('model');
  assert.equal(b.toString('ascii', 0, 4), 'glTF');
  assert.equal(b.readUInt32LE(8), b.length);
  const j = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString());
  assert.equal(j.images[0].mimeType, 'image/png');
  assert.deepEqual(j.materials, gltf.materials);
  assert.deepEqual(j.textures, gltf.textures);
  assert.equal(j.buffers[0].byteLength, 8);
  assert.equal(JSON.stringify(j).includes('uri'), false);
  gltf.images[0].uri = 'https://evil.test/tex.png';
  await assert.rejects(havenGLB('model'), /texture format|resource/);
  await assert.rejects(havenGLB('../model'), /id/);
  entry.url = 'https://evil.test/file.gltf';
  await assert.rejects(havenGLB('model'), /Untrusted/);
});

test('limits the catalog fields', async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({ one: { name: 'x'.repeat(300), tags: ['desk'], category: 'Furniture' }, '../bad': {} }));
  const list = await havenList();
  assert.equal(list.length, 1);
  assert.equal(list[0].name.length, 200);
  assert.match(list[0].tags, /Furniture desk/);
});

test('the HDRI catalog and download check the address, size and signature', async () => {
  const hdr = Buffer.from('#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n');
  const entry = { url: 'https://dl.polyhaven.org/test.hdr', size: hdr.length };
  globalThis.fetch = async url => {
    const u = new URL(url);
    if (u.pathname === '/assets') {
      assert.equal(u.search, '?t=hdris');
      return new Response(JSON.stringify({ street_name: { name: 'Street', tags: ['urban'] }, '../bad': {} }));
    }
    if (u.pathname.startsWith('/files/')) return new Response(JSON.stringify({ hdri: { '1k': { hdr: entry } } }));
    return new Response(hdr);
  };
  assert.deepEqual(await havenHdriList(), [{ id: 'street_name', name: 'Street', tags: 'urban' }]);
  assert.deepEqual(await havenHDR('street_name'), hdr);
  await assert.rejects(havenHDR('../bad'), /id/);
  entry.url = 'https://evil.test/test.hdr';
  await assert.rejects(havenHDR('street_name'), /Untrusted/);
  entry.url = 'https://dl.polyhaven.org/test.hdr';
  entry.size = 8 * 1024 * 1024 + 1;
  await assert.rejects(havenHDR('street_name'), /HDRI/);
  entry.size = hdr.length - 1;
  await assert.rejects(havenHDR('street_name'), /size/);
  entry.size = hdr.length;
  hdr[0] = 0;
  await assert.rejects(havenHDR('street_name'), /Invalid HDRI file/);
});

test('HDRI from the CDN when the API is unavailable', async () => {
  globalThis.fetch = async url => {
    if (url.hostname === 'api.polyhaven.com') throw Error('timeout')
    assert.equal(url.href,'https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/studio_small_04_1k.hdr')
    return new Response('#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n')
  }
  assert.ok((await havenHDR('studio_small_04')).length)
})

test('the search finds whole words, or else words that begin so, never the middle of a word', () => {
  const read = name => readFileSync(new URL('../../' + name, import.meta.url), 'utf8')
  const find = vm.runInNewContext(read('src/romanize.js') + read('src/haven.js') + '\nhavenFound')
  const assets = [['Cannon 01', 'Weapons/Artillery/Cannons props collection: smugglers_cove cast iron'], ['Enamel Mug', 'Tableware/Mugs & Cups'],
    ['Drinking Glasses', 'Tableware wine_glass'], ['Cardboard Box', 'Storage/Boxes'], ['Metal Toolbox', 'Tool Chests']].map(([name, tags]) => ({ name, tags }))
  const names = text => Array.from(find(assets, text), a => a.name)
  assert.deepEqual(names('mug'), ['Enamel Mug'])
  assert.deepEqual(names('CUP, glass'), ['Enamel Mug', 'Drinking Glasses'])
  assert.deepEqual(names('wine glass'), ['Drinking Glasses'])
  assert.deepEqual(names('box'), ['Cardboard Box'])
  assert.deepEqual(names('smugglers cove'), ['Cannon 01'])
  assert.deepEqual(names('\u043a\u0440\u0443\u0436\u043a\u0430'), ['Enamel Mug'])
  // An unfinished word finds what begins with it, but only when there is no whole word.
  assert.deepEqual(names('enam'), ['Enamel Mug'])
  assert.deepEqual(names('can'), ['Cannon 01'])
  assert.deepEqual(names('tool'), ['Metal Toolbox'])
  assert.deepEqual(names('muggl'), [])
  assert.equal(names(' , ').length, assets.length)
})

test('the window says what became of a model in the save dialog', async () => {
  const read = name => readFileSync(new URL('../../' + name, import.meta.url), 'utf8')
  let page, answers = 0
  const links = [], modal = () => { page = {} }
  const $ = name => page[name] ||= { select() {}, focus() {}, isConnected: true, textContent: '', value: '' }
  const context = vm.createContext({ $, modal, page: 'editor', libraryTab: '', productCategories: {}, location: { protocol: 'http:' },
    tr: (key, values) => [key, ...Object.values(values || {})].join(' '), esc: text => text,
    document: { createElement: () => { const link = { click() { links.push(link) } }; return link } }, URL: { createObjectURL: () => 'blob:' + ++answers, revokeObjectURL() {} }, setTimeout() {},
    fetch: async (_url, { body }) => ({ ok: true, json: async () => ['chair', 'sofa'].map(id => ({ id, name: id, tags: '' })),
      blob: async () => ({ size: JSON.parse(body).id.length * 1048576 }) }) })
  const { havenBrowser, downloadDone } = vm.runInContext(read('src/romanize.js') + read('src/haven.js') + read('src/export.js') + '\n;({ havenBrowser, downloadDone })', context)
  const status = () => $('#havenStatus').textContent
  const get = async id => { await $('#havenResults').onclick({ target: { closest: () => ({ dataset: { glb: id } }) } }); return links.at(-1).href }
  await havenBrowser()

  // A browser never answers, so the text promises nothing.
  const saved = await get('chair')
  assert.equal(status(), 'export.sentToDownloads \u00b7 chair.glb')
  downloadDone(saved, true)
  assert.equal(status(), 'haven.savedMb chair.glb 5.0')
  downloadDone(await get('chair'), false)
  assert.equal(status(), 'export.notSaved \u00b7 chair.glb')

  // The dialog may stay open while the person goes on. Its answer must not replace a newer text.
  const first = await get('chair'), second = await get('sofa')
  downloadDone(first, false)
  assert.equal(status(), 'export.sentToDownloads \u00b7 sofa.glb')
  $('#havenQuery').value = 'chair'
  $('#havenQuery').oninput()
  downloadDone(second, false)
  assert.equal(status(), 'haven.found \u00b7 1')

  // The window was closed and opened again.
  const third = await get('chair')
  await havenBrowser()
  const now = status()
  downloadDone(third, false)
  assert.equal(status(), now)
})
