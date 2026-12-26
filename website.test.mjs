import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pageStyles, siteDetails, siteFonts, siteImages, websiteKit } from './website.mjs';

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
