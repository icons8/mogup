import https from 'node:https';
import dns from 'node:dns/promises';
import net from 'node:net';
import { createHash } from 'node:crypto';
import './romanize.js';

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
      res.on('end', () => resolve({body: Buffer.concat(chunks), type: (res.headers['content-type'] || '').split(';')[0].toLowerCase(), url: url.href}));
      res.on('error', reject);
    });
    const timer = setTimeout(() => req.destroy(new Error('The download timed out.')), Math.max(1, deadline - Date.now()));
    req.on('close', () => clearTimeout(timer));
    req.on('error', reject);
  });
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

export async function websiteKit(input) {
  const deadline = Date.now() + 12000;
  const page = await get(safeUrl(input), 1024 * 1024, deadline);
  if (page.type !== 'text/html' && page.type !== 'application/xhtml+xml') throw new Error('There is no HTML page at this address.');
  const html = page.body.toString('utf8');
  const {title, contacts} = siteDetails(html, input);
  const tags = [...html.matchAll(/<(?:link|img|meta)\b[^>]*>/gi)].map(m => ({tag: m[0].slice(1).split(/[\s>]/)[0].toLowerCase(), ...attrs(m[0])}));
  const styles = tags.filter(t => t.tag === 'link' && /(?:^|\s)stylesheet(?:\s|$)/i.test(t.rel || '') && t.href).slice(0, 4);
  const {icons, rest} = siteImages(tags);
  const css = [html];
  for (const t of styles) { try { const r = await get(safeUrl(t.href, page.url), 512 * 1024, deadline); if (r.type === 'text/css') css.push(r.body.toString('utf8')); } catch {} }
  const colors = [];
  for (const m of css.join('\n').matchAll(/#(?:[\da-f]{6}|[\da-f]{3})\b|\brgba?\(\s*(\d{1,3})[,\s]+(\d{1,3})[,\s]+(\d{1,3})(?=\s*[,/)])/gi)) {
    const rgb = m.slice(1).map(Number);
    if (m[1] && rgb.some(n => n > 255)) continue;
    let c = m[1] ? '#' + rgb.map(n=>n.toString(16).padStart(2,'0')).join('').toUpperCase() : m[0].toUpperCase(); if (c.length === 4) c = '#' + [...c.slice(1)].map(x => x + x).join('');
    if (!colors.includes(c)) colors.push(c);
    if (colors.length === 32) break;
  }
  const assets = []; const seen = new Set(); let icon = false;
  for (const candidate of [...icons.slice(0, 6), ...rest.slice(0, 11)]) {
    if (icon && icons.includes(candidate)) continue;
    try {
      const u = safeUrl(candidate, page.url).href; if (seen.has(u)) continue; seen.add(u);
      const r = await get(u, 512 * 1024, deadline);
      if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/svg+xml', 'image/x-icon', 'image/vnd.microsoft.icon'].includes(r.type)) continue;
      if (r.type === 'image/svg+xml' && /<!|<\s*(?:script|foreignObject|style|image|use|a|animate|set)\b|\bon\w+\s*=|(?:href|url\s*\()/i.test(r.body.toString('utf8'))) continue;
      const hash = createHash('md5').update(r.body).digest('hex');
      if (seen.has(hash)) continue; seen.add(hash);
      if (icons.includes(candidate)) icon = true;
      assets.push({name: assets.length ? 'Graphic element' : 'Logo', src: `data:${r.type};base64,${r.body.toString('base64')}`});
      if (assets.length === 6) break;
    } catch {}
  }
  if (!colors.length && !assets.length) throw new Error('Could not find brand colors or suitable images on the website.');
  return {colors, assets, title, contacts, fonts: siteFonts([pageStyles(html), ...css.slice(1)].join('\n'))};
}
