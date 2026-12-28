import {readFileSync} from 'node:fs';import assert from 'node:assert/strict';import vm from 'node:vm';import test from 'node:test';
const r=f=>readFileSync(new URL('../../'+f,import.meta.url),'utf8'),ctx=vm.createContext({});vm.runInContext('const studioMaps={};'+r('assets/atelier-ibl.js'),ctx)
const map=vm.runInContext('studioMaps.atelier',ctx),ktx=Buffer.from(map.ktx,'base64');
test('atlas: 6 faces, four GGX radiance levels, HDR packed float, valid diffuse SH and thumbnail',()=>{
 assert.equal(ktx.readUInt32LE(16),0x8c3a);assert.equal(ktx.readUInt32LE(36),128);assert.equal(ktx.readUInt32LE(52),6);assert.equal(ktx.readUInt32LE(56),4);
 let o=64;for(let i=0;i<4;i++){let b=4*(128>>i)**2;assert.equal(ktx.readUInt32LE(o),b);o+=4+6*b}assert.equal(o,ktx.length);assert.equal(map.sh.length,27);assert.ok(map.sh.every(Number.isFinite));assert.ok(Math.max(...map.sh.slice(0,3))-Math.min(...map.sh.slice(0,3))<.04);assert.match(map.preview,/^data:image\/png;base64,/)
});
test('same neutral camera transform; explicit HDRI independent of visible backdrop; angle / intensity still configurable',()=>{
 const src=r('src/renderer.js');vm.runInContext(src.slice(0,src.indexOf('let render\n')),ctx);vm.runInContext(r('src/hdri.js').match(/function environmentId\(s\) \{.*?\n\}/s)[0],ctx);
 const frame={look:'studio',ground:'#124ef6',items:[{color:'#ff00ff'}]};const old=JSON.stringify(frame.items);
 ctx.applyLightPreset(frame,'atelier');assert.equal(ctx.environmentId(frame),'atelier');assert.equal(frame.ground,'#124ef6');assert.equal(JSON.stringify(frame.items),old);assert.equal(ctx.lightPreset(frame).card,35);frame.hdri='strip';assert.equal(ctx.environmentId(frame),'strip');ctx.applyLightPreset(frame,'studio');assert.equal(ctx.environmentId(frame),'bank');
 assert.ok(r('index.html').indexOf('assets/hdri.js')<r('index.html').indexOf('assets/atelier-ibl.js'));assert.ok(r('server/static-assets.mjs').includes("'assets/atelier-ibl.js'") && r('server.mjs').includes("from './server/static-assets.mjs'"))
});
