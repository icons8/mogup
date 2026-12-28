const API = 'https://api.polyhaven.com';
const LIMIT = 100 * 1024 * 1024;
const UA = 'Mogup/0.2 (desktop mockup editor)';

async function get(url, limit = LIMIT) {
  let parsed;
  try { parsed = new URL(url); } catch { throw new Error('Invalid Poly Haven address'); }
  if (parsed.protocol !== 'https:' || !['api.polyhaven.com', 'dl.polyhaven.org'].includes(parsed.hostname) || parsed.username || parsed.password || parsed.port) throw new Error('Untrusted Poly Haven address');
  try {
    const response = await fetch(parsed, { headers: { 'User-Agent': UA }, redirect: 'error', signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    if (Number(response.headers.get('content-length')) > limit) throw new Error('the size limit is exceeded');
    const chunks = []; let length = 0;
    for await (const chunk of response.body) {
      length += chunk.length;
      if (length > limit) { await response.body.cancel().catch(() => {}); throw new Error('the size limit is exceeded'); }
      chunks.push(chunk);
    }
    return Buffer.concat(chunks, length);
  } catch (e) { throw new Error(`Poly Haven download error: ${e.message}`); }
}
async function json(url, limit) {
  try { return JSON.parse((await get(url, limit)).toString('utf8')); }
  catch (e) { throw new Error(`Poly Haven data error: ${e.message}`); }
}
async function assetList(type) {
  const assets = await json(`${API}/assets?t=${type}`, 30 * 1024 * 1024);
  return Object.entries(assets).filter(([id, a]) => /^[a-zA-Z0-9_-]{1,100}$/.test(id) && a && typeof a === 'object').map(([id, a]) => ({
    id, name: String(a.name || id).slice(0, 200), tags: [a.category, ...(Array.isArray(a.categories) ? a.categories : []), ...(Array.isArray(a.tags) ? a.tags : [])].filter(x => typeof x === 'string').join(' ').slice(0, 2000)
  }));
}
export function havenList() { return assetList('models'); }
export function havenHdriList() { return assetList('hdris'); }
export async function havenHDR(id) {
  if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(id)) throw new Error('Invalid HDRI id');
  const limit = 8 * 1024 * 1024;
  // The file CDN can remain reachable while the metadata API is unavailable.
  let files;
  try { files = await json(`${API}/files/${id}`, 5 * 1024 * 1024); }
  catch {
    const data = await get(`https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/${id}_1k.hdr`, limit);
    return checkedHDR(data);
  }
  const entry = files?.hdri?.['1k']?.hdr;
  if (!entry?.url || !Number.isSafeInteger(entry.size) || entry.size <= 0 || entry.size > limit) throw new Error('There is no suitable 1K HDRI');
  const data = await get(entry.url, entry.size);
  if (data.length !== entry.size) throw new Error('Incomplete HDRI file');
  return checkedHDR(data);
}
function checkedHDR(data) {
  if (!/^#\?(RADIANCE|RGBE)\r?\n/.test(data.subarray(0, 16).toString('ascii'))) throw new Error('Invalid HDRI file');
  return data;
}
export async function havenGLB(id) {
  if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(id)) throw new Error('Invalid model id');
  const files = await json(`${API}/files/${id}`, 5 * 1024 * 1024);
  const entry = files?.gltf?.['1k']?.gltf;
  if (!entry?.url || !entry.include || typeof entry.include !== 'object') throw new Error('The model has no 1k glTF');
  const gltf = await json(entry.url, 10 * 1024 * 1024);
  if (gltf.asset?.version !== '2.0' || !Array.isArray(gltf.buffers)) throw new Error('Unsupported glTF format');
  const parts = []; let length = 0;
  async function append(uri) {
    if (typeof uri !== 'string' || !Object.hasOwn(entry.include, uri)) throw new Error('Unknown model resource');
    const resource = entry.include[uri];
    if (!resource || !Number.isSafeInteger(resource.size) || resource.size < 0 || resource.size > LIMIT - length) throw new Error('The model exceeds the size limit');
    const data = await get(resource.url, Math.min(LIMIT - length, resource.size));
    if (data.length !== resource.size) throw new Error('Incomplete model resource');
    const offset = length; parts.push(data); length += data.length;
    const padding = (4 - length % 4) % 4; if (padding) { parts.push(Buffer.alloc(padding)); length += padding; }
    return { offset, size: data.length };
  }
  const buffers = [];
  for (const b of gltf.buffers) {
    const data = await append(b.uri);
    if (!Number.isSafeInteger(b.byteLength) || b.byteLength > data.size) throw new Error('Invalid model buffer');
    buffers.push(data);
  }
  for (const view of gltf.bufferViews || []) {
    const b = buffers[view.buffer];
    if (!b || !Number.isSafeInteger(view.byteLength) || !Number.isSafeInteger(view.byteOffset ?? 0) || (view.byteOffset ?? 0) < 0 || view.byteLength < 0 || (view.byteOffset ?? 0) + view.byteLength > b.size) throw new Error('Invalid buffer view');
    view.byteOffset = (view.byteOffset || 0) + b.offset; view.buffer = 0;
  }
  gltf.bufferViews ||= [];
  for (const img of gltf.images || []) {
    if (img.uri === undefined) continue;
    const mime = /\.jpe?g$/i.test(img.uri) ? 'image/jpeg' : /\.png$/i.test(img.uri) ? 'image/png' : null;
    if (!mime) throw new Error('Unsupported texture format');
    const data = await append(img.uri);
    img.bufferView = gltf.bufferViews.length; img.mimeType = mime; delete img.uri;
    gltf.bufferViews.push({ buffer: 0, byteOffset: data.offset, byteLength: data.size });
  }
  gltf.buffers = [{ byteLength: length }];
  function check(value) { if (value && typeof value === 'object') for (const [key, child] of Object.entries(value)) { if (key === 'uri') throw new Error('The model contains an external resource'); check(child); } }
  check(gltf);
  const raw = Buffer.from(JSON.stringify(gltf));
  const jsonChunk = Buffer.alloc(Math.ceil(raw.length / 4) * 4, 0x20); raw.copy(jsonChunk);
  const header = Buffer.alloc(12); header.write('glTF'); header.writeUInt32LE(2, 4); header.writeUInt32LE(12 + 8 + jsonChunk.length + 8 + length, 8);
  const jh = Buffer.alloc(8); jh.writeUInt32LE(jsonChunk.length); jh.write('JSON', 4);
  const bh = Buffer.alloc(8); bh.writeUInt32LE(length); bh.write('BIN\0', 4);
  return Buffer.concat([header, jh, jsonChunk, bh, ...parts]);
}
