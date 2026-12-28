import https from 'node:https';
import dns from 'node:dns/promises';
import net from 'node:net';
import { createHash } from 'node:crypto';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import '../src/romanize.js';

const blocked = new net.BlockList();
for (const [address, prefix] of [ ['0.0.0.0',8], ['10.0.0.0',8], ['100.64.0.0',10], ['127.0.0.0',8], ['169.254.0.0',16], ['172.16.0.0',12], ['192.0.0.0',24], ['192.0.2.0',24], ['192.88.99.0',24], ['192.168.0.0',16], ['198.18.0.0',15], ['198.51.100.0',24], ['203.0.113.0',24], ['224.0.0.0',4], ['240.0.0.0',4] ]) blocked.addSubnet(address, prefix, 'ipv4');

function safeUrl(value, base) {
  const url = new URL(value, base);
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) throw new Error('Only public HTTPS addresses are allowed.');
  return url;
}

async function get(value, limit, deadline, redirects = 0) {
  const url = safeUrl(value);
  if (Date.now() >= deadline || redirects > 3) throw new Error('The load time or the number of redirects is exceeded.');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  // IPv6-only hosts are skipped; add a full IPv6 public-range policy before supporting them.
  if (net.isIP(host) === 6) throw new Error('IPv6 addresses are not supported.');
  const records = net.isIP(host) === 4 ? [{address: host}] : await Promise.race([
    dns.lookup(host, {all: true, family: 4}),
    new Promise((_, reject) => setTimeout(() => reject(new Error('DNS timed out.')), Math.max(1, deadline - Date.now())).unref())
  ]);
  if (!records.length || records.some(({address}) => blocked.check(address, 'ipv4'))) throw new Error('The website address is not public.');
  return new Promise((resolve, reject) => {
    const req = https.get(url, {family: 4, lookup: (_host, _opts, cb) => cb(null, records[0].address, 4), headers: {'User-Agent': 'MockupStudio/1.0', 'Accept-Encoding': 'identity'}}, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        try { resolve(get(safeUrl(res.headers.location, url), limit, deadline, redirects + 1)); } catch (error) { reject(error); }
        return;
      }
      if (res.statusCode !== 200 || (res.headers['content-encoding'] && res.headers['content-encoding'] !== 'identity')) { res.resume(); reject(new Error('The website did not return an accessible resource.')); return; }
      const chunks = []; let size = 0;
      res.on('data', chunk => { size += chunk.length; if (size > limit) req.destroy(new Error('The resource is too large.')); else chunks.push(chunk); });
      res.on('end', () => resolve({body: Buffer.concat(chunks), type: (res.headers['content-type'] || '').split(';')[0].toLowerCase(), charset: charsetOf(res.headers['content-type'] || ''), url: url.href}));
      res.on('error', reject);
    });
    const timer = setTimeout(() => req.destroy(new Error('The download timed out.')), Math.max(1, deadline - Date.now()));
    req.on('close', () => clearTimeout(timer));
    req.on('error', reject);
  });
}

const charsetOf = text => text.match(/charset\s*=\s*["']?\s*([\w.:-]+)/i)?.[1] || '';
// The encoding comes from the byte order mark, the server or the page itself, as in a browser; UTF-8 when nobody names a known one.
export function pageText(body, charset) {
  const head = body.subarray(0, 4096).toString('latin1');
  const named = head.startsWith('\u00ef\u00bb\u00bf') ? 'utf-8' : charset || head.match(/<meta\b[^>]{0,500}>/gi)?.map(charsetOf).find(Boolean) || 'utf-8';
  try { return new TextDecoder(named).decode(body); } catch { return new TextDecoder().decode(body); }
}

// Colors may come from a gradient and a shape from a mask of the same file. Everything that can load or run is refused, and
// everything that hides a reference: character codes, comments, instructions. A prefix does not change what an element is.
const refused = /<[!?]|\\|&#|<\s*(?:[^\s<>\/:]+:)?(?:script|foreignObject|style|image|use|a|animate\w*|set|marker)\b|\bon\w+\s*=|image-set\s*\(|[\0-\x08\x0e-\x1f]/i;
const drawLimit = 100000;
// A filter works on every pixel of its area, not on one shape. A matrix is the slowest, then a wide outline and noise.
const slowFilters = {feconvolvematrix: 12000, femorphology: 4000, feturbulence: 2000};
const filterWeight = (tag, rest) => (slowFilters[tag.replace(/^.*:/, '').toLowerCase()] || (/^(?:.*:)?fe[A-Z]/i.test(tag) ? 200 : 0)) + 200 * (rest.match(/\b(?:blur|drop-shadow)\s*\(/gi)?.length || 0);
export function safeSvg(text) {
  const start = text.match(/^\ufeff?\s*<\?xml\s[^<>]*\?>/)?.[0] || '';
  // In another encoding the browser could read other tags than the ones that are counted here.
  if (/encoding\s*=\s*["'](?!(?:utf-8|us-ascii|iso-8859-\d+|windows-125\d)["'])/i.test(start)) return false;
  text = text.slice(start.length);
  if (refused.test(text)) return false;
  // Masks inside masks and patterns inside patterns turn a few kilobytes into billions of elements. So count what would be
  // drawn: every element with all it refers to, once for each element that may inherit the reference. A long path counts for more.
  // A name or a link that cannot be read for certain is refused: what is not counted here the browser could still draw.
  const items = [], open = [], ids = new Map();
  let tags = 0;
  for (const [, close, tag, rest] of text.matchAll(/<(\/?)([^\s<>\/]+)((?:"[^"]*"|'[^']*'|[^"'<>])*)>/g)) {
    tags++;
    if (close) { if (!open.length) return false; items[open.pop()].end = items.length; continue; }
    const attributes = /\s([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g, refs = [];
    if (rest.replace(attributes, '').trim().replace('/', '')) return false;
    for (const [, name, double, single] of rest.matchAll(attributes)) {
      const value = double ?? single;
      if (name === 'id') ids.set(value, [...ids.get(value) || [], items.length]);
      if (/^(?:.*:)?href$/i.test(name)) { if (!/^#[\w.:-]+$/.test(value)) return false; refs.push(value.slice(1)); }
      const left = value.replace(/url\(\s*(["']?)#([\w.:-]+)\1\s*\)/gi, (_, quote, id) => { refs.push(id); return ''; });
      // One variable can be used many times in one place.
      if (/url\s*\(/i.test(left) || left !== value && left.includes('--')) return false;
    }
    items.push({parent: open.at(-1), refs, own: 1 + rest.length / 100 + filterWeight(tag, rest), end: items.length + 1});
    if (!rest.endsWith('/')) open.push(items.length - 1);
  }
  if (open.length || tags !== text.split('<').length - 1) return false;
  const drawn = new Map();
  function draw(id) {
    if (drawn.has(id)) return drawn.get(id);
    drawn.set(id, Infinity); // a circle, or an element that is not there
    let sum = ids.has(id) ? 0 : Infinity;
    for (const at of ids.get(id) || []) sum += range(at);
    drawn.set(id, sum);
    return sum;
  }
  function range(at) {
    let sum = 0;
    for (let i = at; i < items[at].end && sum <= drawLimit; i++) sum += items[i].own + inherited(i);
    return sum;
  }
  function inherited(i) {
    const item = items[i];
    return item.inherited ??= (item.parent === undefined ? 0 : inherited(item.parent)) + item.refs.reduce((sum, id) => sum + 20 + draw(id), 0);
  }
  return items.length > 0 && range(0) <= drawLimit && items[0].end === items.length;
}

function attrs(tag) {
  return Object.fromEntries([...tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)].map(m => [m[1].toLowerCase(), (m[2] ?? m[3] ?? m[4]).replaceAll('&amp;', '&')]));
}

const generic = /^(?:inherit|initial|unset|revert|serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-[\w-]+|-apple-system|blinkmacsystemfont|emoji|math|var\(.*)$/i;
const plain = html => html.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

// Fonts named by the styles of the page: the body and the headings, through CSS variables. Only system fonts mean no brand font.
export function siteFonts(css) {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@(?:charset|import)\b[^;{}]*;/gi, '');
  const vars = new Map([...clean.matchAll(/(--[\w-]+)\s*:\s*([^;{}]+)/g)].map(m => [m[1], m[2].trim()]));
  const family = value => {
    for (let i = 0; i < 5; i++) value = value.replace(/var\(\s*(--[\w-]+)\s*(?:,([^()]*))?\)/g, (_, name, spare) => vars.get(name) ?? spare ?? '');
    const first = value.split(',')[0].replace(/!important/i, '').trim().replace(/^["']|["']$/g, '').trim();
    return first && !generic.test(first) && /^[\p{L}\d_][\p{L}\d _.+-]*$/u.test(first) ? first.slice(0, 80) : '';
  };
  // Next.js and icon sets give fonts service names.
  const tidy = name => name.replace(/^_+/, '').replace(/_[\da-f]{6}$/i, '').replaceAll('_', ' ');
  const find = wanted => {
    for (const [, selector, body] of clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (!selector.split(',').some(s => wanted.test(s.trim()))) continue;
      const value = body.match(/(?:^|;)\s*font-family\s*:\s*([^;]+)/i)?.[1] ?? body.match(/(?:^|;)\s*font\s*:[^;]*?\d(?:px|r?em|%|pt|vw)(?:\s*\/\s*[\w.%]+)?\s+([^;]+)/i)?.[1];
      const name = value && family(value);
      if (name) return tidy(name);
    }
    return '';
  };
  const body = find(/^(?:body|html|:root|\*)$/i);
  return Object.fromEntries(Object.entries({heading: find(/^h[12]$/i) || body, body}).filter(([, v]) => v));
}

export const pageStyles = html => [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi)].map(m => m[1]).join('\n');

// The name before the slogan, and the contacts the page links to.
export function siteDetails(html, url) {
  const tags = [...html.matchAll(/<(?:meta|a)\b[^>]*>/gi)].map(m => attrs(m[0]));
  const title = plain(html.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i)?.[1] || '');
  const name = plain(tags.find(t => /^og:site_name$/i.test(t.property || t.name || ''))?.content || '') || title.split(/\s+[\u2014\u2013|\u00b7\u2022-]\s+|:\s/)[0];
  const link = scheme => {
    const value = tags.find(t => t.href?.toLowerCase().startsWith(scheme))?.href.slice(scheme.length).split('?')[0] || '';
    try { return decodeURIComponent(value).trim().slice(0, 80); } catch { return ''; }
  };
  const contacts = {site: new URL(url).hostname.replace(/^www\./, ''), email: link('mailto:'), phone: link('tel:')};
  return {title: name.slice(0, 80), contacts: Object.fromEntries(Object.entries(contacts).filter(([, v]) => v))};
}

// One icon comes in many sizes: the largest goes first, the others stay for the case it does not load.
export function siteImages(tags) {
  const size = t => /svg/i.test(t.type || t.href) ? 1e4 : Math.max(0, ...(t.sizes || '').split(/\s+/).map(v => parseInt(v) || 0)) || (/apple-touch/i.test(t.rel) ? 180 : 0);
  const icons = tags.filter(t => t.tag === 'link' && /icon/i.test(t.rel || '') && !/mask-icon/i.test(t.rel) && t.href).sort((a, b) => size(b) - size(a)).map(t => t.href);
  // Russian websites describe their logo with a Russian word.
  const rest = tags.filter(t => (t.tag === 'img' && /logo|brand|LOGOTIP/.test(romanize(`${t.alt || ''} ${t.class || ''} ${t.id || ''} ${t.src || ''}`)) && t.src) || (t.tag === 'meta' && /^(?:og:image|twitter:image)$/i.test(t.property || t.name || '') && t.content)).map(t => t.src || t.content);
  return {icons: [...icons, '/favicon.ico'], rest};
}

function readPage(html, input) {
  const tags = [...html.matchAll(/<(?:link|img|meta)\b[^>]*>/gi)].map(m => ({tag: m[0].slice(1).split(/[\s>]/)[0].toLowerCase(), ...attrs(m[0])}));
  return {...siteDetails(html, input), ...siteImages(tags),
    styles: tags.filter(t => t.tag === 'link' && /(?:^|\s)stylesheet(?:\s|$)/i.test(t.rel || '') && t.href).slice(0, 4).map(t => t.href)};
}

function readStyles(html, css) {
  const colors = [];
  for (const m of [html, ...css].join('\n').matchAll(/#(?:[\da-f]{6}|[\da-f]{3})\b|\brgba?\(\s*(\d{1,3})[,\s]+(\d{1,3})[,\s]+(\d{1,3})(?=\s*[,/)])/gi)) {
    const rgb = m.slice(1).map(Number);
    if (m[1] && rgb.some(n => n > 255)) continue;
    let c = m[1] ? '#' + rgb.map(n=>n.toString(16).padStart(2,'0')).join('').toUpperCase() : m[0].toUpperCase(); if (c.length === 4) c = '#' + [...c.slice(1)].map(x => x + x).join('');
    if (!colors.includes(c)) colors.push(c);
    if (colors.length === 32) break;
  }
  return {colors, fonts: siteFonts([pageStyles(html), ...css].join('\n'))};
}

// A page can be built so that reading it takes minutes. In a thread of its own it does not stop Mogup and can be ended.
const readers = {readPage, readStyles, safeSvg}, job = 'mogup-website';
if (!isMainThread && workerData?.[job]) parentPort.postMessage(readers[workerData[job]](...workerData.input));
export function inThread(name, input, deadline) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), {workerData: {[job]: name, input}});
    const timer = setTimeout(() => { reject(new Error('The website takes too long to read.')); void worker.terminate(); }, Math.max(1, deadline - Date.now()));
    worker.once('message', resolve);
    worker.once('error', reject);
    worker.once('exit', () => { clearTimeout(timer); reject(new Error('The website could not be read.')); });
  });
}

export async function websiteKit(input, limit = 12000) {
  const deadline = Date.now() + limit;
  const page = await get(safeUrl(input), 1024 * 1024, deadline);
  if (page.type !== 'text/html' && page.type !== 'application/xhtml+xml') throw new Error('There is no HTML page at this address.');
  const html = pageText(page.body, page.charset);
  const {title, contacts, icons, rest, styles} = await inThread('readPage', [html, input], deadline);
  // A style that never comes must leave time to read what has come.
  const css = [], stylesUntil = deadline - limit / 4;
  for (const href of styles) { try { const r = await get(safeUrl(href, page.url), 512 * 1024, stylesUntil); if (r.type === 'text/css') css.push(pageText(r.body, r.charset)); } catch {} }
  const {colors, fonts} = await inThread('readStyles', [html, css], deadline);
  const assets = []; const seen = new Set(); let icon = false;
  for (const candidate of [...icons.slice(0, 6), ...rest.slice(0, 11)]) {
    if (icon && icons.includes(candidate)) continue;
    try {
      const u = safeUrl(candidate, page.url).href; if (seen.has(u)) continue; seen.add(u);
      const r = await get(u, 512 * 1024, deadline);
      if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/svg+xml', 'image/x-icon', 'image/vnd.microsoft.icon'].includes(r.type)) continue;
      if (r.type === 'image/svg+xml' && !await inThread('safeSvg', [r.body.toString('utf8')], deadline)) continue;
      const hash = createHash('md5').update(r.body).digest('hex');
      if (seen.has(hash)) continue; seen.add(hash);
      if (icons.includes(candidate)) icon = true;
      assets.push({name: assets.length ? 'Graphic element' : 'Logo', src: `data:${r.type};base64,${r.body.toString('base64')}`});
      if (assets.length === 6) break;
    } catch {}
  }
  if (!colors.length && !assets.length) throw new Error('Could not find brand colors or suitable images on the website.');
  return {colors, assets, title, contacts, fonts};
}
