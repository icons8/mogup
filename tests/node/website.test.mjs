import { test } from 'node:test';
import assert from 'node:assert/strict';
import https from 'node:https';
import dns from 'node:dns/promises';
import { EventEmitter } from 'node:events';
import { inThread, pageStyles, pageText, safeSvg, siteDetails, siteFonts, siteImages, websiteKit } from '../../server/website.mjs';

test('rejects non-HTTPS, credentials and private addresses', async () => {
  for (const url of ['http://example.com', 'https://user:pass@example.com', 'https://127.0.0.1', 'https://169.254.169.254', 'https://192.168.1.1', 'https://[::1]']) {
    await assert.rejects(websiteKit(url));
  }
});

test('imports a public website', {skip:!process.env.TEST_PUBLIC_SITE}, async () => {
  const kit = await websiteKit('https://www.wikipedia.org/');
  assert.ok(kit.colors.length || kit.assets.length);
  assert.equal(typeof kit.title, 'string');
  assert.ok(kit.assets.every(a => a.src.startsWith('data:image/')));
});

test('reads the fonts of a page from its styles', () => {
  assert.deepEqual(siteFonts('/* body{font-family:Old} */:root{--text:"Graphik",Arial;--head:var(--display)}@media print{body{color:#000}}:root{--display:Georgia,serif}body{margin:0;font-family:var(--text)}h1,h2{font-family:var(--head)!important}'), {heading:'Georgia', body:'Graphik'});
  assert.deepEqual(siteFonts('html,body{font:400 16px/1.5 "Inter",sans-serif}'), {heading:'Inter', body:'Inter'});
  assert.deepEqual(siteFonts('body{font-family:__Roboto_a1b2c3,sans-serif}'), {heading:'Roboto', body:'Roboto'});
  assert.deepEqual(siteFonts(pageStyles('<title>A</title><style media="all">@charset "utf-8";body{font-family:Graphik}</style><p>Text</p>')), {heading:'Graphik', body:'Graphik'});
  assert.deepEqual(siteFonts('body{font-family:system-ui,Roboto}.card{font-family:Lobster}'), {});
});

test('takes one icon of many sizes, the largest first', () => {
  const link = (href, sizes, rel = 'icon') => ({tag:'link', rel, href, sizes});
  const {icons, rest} = siteImages([link('/16.png','16x16'), link('/192.png','192x192'), link('/touch.png',undefined,'apple-touch-icon'), {tag:'img', alt:'Our logo', src:'/logo.svg'}, {tag:'img', alt:'Team', src:'/team.jpg'}]);
  assert.deepEqual(icons, ['/192.png','/touch.png','/16.png','/favicon.ico']);
  assert.deepEqual(rest, ['/logo.svg']);
});

test('takes the name and the contacts only when the page has them', () => {
  assert.deepEqual(siteDetails('<title>Northline \u2014 studio for small brands</title><a href="mailto:hello@northline.studio?subject=Hi">Mail</a><a href="tel:+14155550134">Call</a>', 'https://www.northline.studio/about'),
    {title:'Northline', contacts:{site:'northline.studio', email:'hello@northline.studio', phone:'+14155550134'}});
  assert.deepEqual(siteDetails('<title>Paper</title>', 'https://paper.example/'), {title:'Paper', contacts:{site:'paper.example'}});
});

test('reads a page in the encoding named by the server or by the page', () => {
  // The Russian letters \u041c \u0438 \u0440 in windows-1251.
  const word = Buffer.from([0xcc, 0xe8, 0xf0]), russian = '\u041c\u0438\u0440', html = meta => Buffer.concat([Buffer.from(meta + '<title>'), word, Buffer.from('</title>')]);
  assert.match(pageText(html(''), 'windows-1251'), new RegExp(russian));
  for (const meta of ['<meta charset=windows-1251>', '<meta name="a" content="b"><meta http-equiv="Content-Type" content="text/html; charset=windows-1251" />'])
    assert.equal(siteDetails(pageText(html(meta), ''), 'https://a.example/').title, russian);
  assert.equal(pageText(Buffer.from(russian), ''), russian);
  assert.equal(pageText(Buffer.from(russian), 'no-such-encoding'), russian);
  assert.equal(pageText(Buffer.from('\ufeff' + russian), 'windows-1251'), russian);
});

test('keeps an SVG logo with its own gradient, mask or filter and refuses one that can load or run something', () => {
  const svg = inside => '<svg xmlns="http://www.w3.org/2000/svg">' + inside + '</svg>';
  for (const inside of ['<linearGradient id="a"/><path fill="url(#a)"/>', "<linearGradient id='a'/><path style=\"fill:url( '#a' )\"/>", '<linearGradient id="a"/><radialGradient id="b" xlink:href="#a"/>', '<mask id="m"><path d="M0 0"/></mask><g mask="url(#m)"><path/></g>',
    '<g>' + '<path d="M0 0h1"/>'.repeat(5000) + '</g>']) assert.equal(safeSvg(svg(inside)), true, inside.slice(0, 200));
  for (const encoding of ['utf-8', 'UTF-8', 'windows-1251']) assert.equal(safeSvg(`<?xml version="1.0" encoding="${encoding}"?>\n` + svg('<path/>')), true);
  for (const encoding of ['iso-2022-jp', 'utf-16', 'utf-8x']) assert.equal(safeSvg(`<?xml version="1.0" encoding="${encoding}"?>` + svg('<path/>')), false);
  // As Figma and Illustrator write them.
  assert.equal(safeSvg(svg('<g clip-path="url(#clip0_1_2)">\n  <path d="M1 1"\n\t  fill="url(#paint0_linear_1_2)" style="mix-blend-mode:multiply"/>\n</g><defs><linearGradient id="paint0_linear_1_2"><stop stop-color="#fff"/></linearGradient><clipPath id="clip0_1_2"><rect width="9" height="9" fill="white"/></clipPath></defs>')), true);
  assert.equal(safeSvg(svg('<linearGradient id="SVGID_1_" gradientUnits="userSpaceOnUse"><stop offset="0" style="stop-color:#FFF"/></linearGradient><path style="fill:url(#SVGID_1_);" d="M0,0"/><g id="Layer 1"/>')), true);
  for (const inside of ['<path fill="url(https://a.example/x)"/>', '<path fill="url(&quot;https://a.example&quot;)"/>', '<linearGradient href="https://a.example/x#a"/>', '<linearGradient href = "/x#a"/>',
    '<g id="a"/><use href="#a"/>', '<g id="a"/><s:use href="#a"/>', '<image href="#a"/>', '<script>1</script>', '<s:script>1</s:script>', '<path onclick="1"/>', '<style>a{}</style>', '<g id="a"/><path fill="url(#a)"/><path fill="url(//a.example)"/>',
    '<g id="a"/><path style="fill:u\\72l(#a)"/>', '<g id="a"/><path style="fill:&#117;rl(#a)"/>', '<path fill="url(#nowhere)"/>', '<g id="a b"/><path fill="url(\'#a b\')"/>', '<g id="a"/><path fill="url(#%61)"/>', '<g id="a"/><path fill="url(#a"/>', '<g id="a"/><linearGradient href="#a b"/>', '<path fill=red/>', '<g id="a"/><path style="--a:url(#a);mask:var(--a),var(--a)"/>', '<path style="mask:image-set(\'data:image/svg+xml,x\')"/>', '<path d="\x1b$B"/>', '<mask id="m"><path mask="url(#m)"/></mask>', '<g>', '</g>']) assert.equal(safeSvg(svg(inside)), false, inside);
});

test('refuses a small SVG that grows into millions of elements', () => {
  const svg = inside => '<svg xmlns="http://www.w3.org/2000/svg">' + inside + '</svg>';
  // Each level refers ten times to the one before: by itself, or once in a group that hands the color to its children.
  const direct = (tag, use) => Array.from({length:9}, (_, n) => `<${tag} id="l${n}">` + `<rect ${n ? use + `="url(#l${n - 1})"` : ''}/>`.repeat(10) + `</${tag}>`).join('') + `<rect ${use}="url(#l8)"/>`;
  // The name that counts is hidden from a careless reader: in another attribute, behind a space or in a percent code.
  const hidden = [
    direct('mask', 'mask').replace(/<mask id="l(\d)">/g, (_, n) => `<mask data-x=" id='l0'" id="l${n}">`),
    direct('mask', 'mask').replace(/<mask id="l(\d)">/g, '<mask id="a $1">').replace(/url\(#l(\d)\)/g, "url('#a $1')").replace(/$/, '<g id="a"/>'),
    direct('mask', 'mask').replace(/url\(#l(\d)\)/g, 'url(#l%3$1)') + Array.from({length:9}, (_, n) => `<g id="l%3${n}"/>`).join(''),
  ];
  const handed = Array.from({length:9}, (_, n) => `<pattern id="l${n}"><g ${n ? `style="fill:url(#l${n - 1})"` : ''}>` + '<rect/>'.repeat(10) + '</g></pattern>').join('') + '<rect fill="url(#l8)"/>';
  for (const inside of [direct('mask', 'mask'), direct('pattern', 'fill'), direct('clipPath', 'clip-path'), handed, ...hidden]) {
    assert.ok(inside.length < 6000);
    const start = Date.now();
    assert.equal(safeSvg(svg(inside)), false);
    assert.ok(Date.now() - start < 500);
  }
  // Half a million spaces are read at once.
  const start = Date.now();
  assert.equal(safeSvg(svg('<path' + ' '.repeat(500000) + 'd="M0 0"' + ' '.repeat(500000) + '/>')), true);
  assert.equal(safeSvg(svg('<path' + ' '.repeat(500000) + 'd/>')), false);
  assert.ok(Date.now() - start < 500);
  // The same long path in a mask of a thousand shapes.
  assert.equal(safeSvg(svg('<mask id="m"><path d="' + 'M0 0'.repeat(20000) + '"/></mask>' + '<path mask="url(#m)"/>'.repeat(1000))), false);
  // Filters of a few kilobytes that draw for many seconds; the shadows of a usual logo stay.
  const filtered = (inside, times) => safeSvg(svg('<filter id="f">' + inside + '</filter>' + '<rect filter="url(#f)"/>'.repeat(times)));
  assert.equal(filtered('<feTurbulence numOctaves="9"/><feGaussianBlur stdDeviation="99"/>', 1000), false);
  assert.equal(filtered('<s:feGaussianBlur stdDeviation="99"/>', 1000), false);
  assert.equal(safeSvg(svg('<rect style="filter:blur(99px)"/>'.repeat(1000))), false);
  assert.equal(filtered('<feConvolveMatrix order="15"/>', 20), false);
  assert.equal(filtered('<feMorphology radius="1"/><feGaussianBlur stdDeviation="2"/>', 10), true);
  assert.equal(filtered('<feFlood/><feColorMatrix/><feOffset dy="4"/><feGaussianBlur stdDeviation="2"/><feComposite/><feColorMatrix/><feBlend/><feBlend/>', 30), true);
});

test('a page made to be read for minutes is ended in time and does not stop Mogup meanwhile', async () => {
  const ordinary = await inThread('readPage', ['<title>Paper</title><link rel="stylesheet" href="/a.css"><link rel="icon" href="/a.svg">', 'https://paper.example/'], Date.now() + 10000);
  assert.deepEqual(ordinary, {title:'Paper', contacts:{site:'paper.example'}, icons:['/a.svg', '/favicon.ico'], rest:[], styles:['/a.css']});
  assert.deepEqual(await inThread('readStyles', ['<style>body{font-family:Graphik;color:#fff}</style>', ['a{color:rgb(1,2,3)}']], Date.now() + 10000), {colors:['#FFFFFF', '#010203'], fonts:{heading:'Graphik', body:'Graphik'}});
  let ticks = 0;
  const clock = setInterval(() => ticks++, 20), start = Date.now();
  await assert.rejects(inThread('readPage', ['<title>'.repeat(150000), 'https://a.example/'], start + 600), /takes too long/);
  clearInterval(clock);
  assert.ok(Date.now() - start < 3000 && ticks > 10, ticks + ' ticks');
});

test('a style that never comes does not spoil the rest of the website', async t => {
  t.mock.method(dns, 'lookup', async () => [{address:'93.184.215.14'}]);
  const pages = {'/': ['text/html', '<title>Paper</title><style>a{color:#123456}</style><link rel="stylesheet" href="/never.css"><link rel="stylesheet" href="/late.css">']};
  t.mock.method(https, 'get', (url, _options, answer) => {
    const req = Object.assign(new EventEmitter(), {destroy(error) { req.emit('error', error); req.emit('close'); }});
    const [type, body] = pages[url.pathname] || [];
    if (url.pathname !== '/never.css') setImmediate(() => {
      const res = Object.assign(new EventEmitter(), {statusCode: type ? 200 : 404, headers: {'content-type': type}, resume() {}});
      answer(res);
      if (type) { res.emit('data', Buffer.from(body)); res.emit('end'); }
      req.emit('close');
    });
    return req;
  });
  const {title, colors} = await websiteKit('https://paper.example/', 2000);
  assert.deepEqual({title, colors}, {title:'Paper', colors:['#123456']});
});
