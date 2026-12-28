import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';import test from 'node:test';
const code=fs.readFileSync(new URL('../../src/studio.js',import.meta.url),'utf8');
const env={products:{ampoule:{profile:[[1,0],[1,1]]},boxTuck:{size:[1,1,1]}},printScale:()=>2};
vm.createContext(env);vm.runInContext(code.slice(code.indexOf('function printPeriod('),code.indexOf('function print(o,')),env);
const offsets=(...a)=>Array.from(env.printTileOffsets(...a),x=>x||0);
test('wall is periodic; cards/boxes/unknown assets do not repeat',()=>{for(const k of ['ampoule','can','bottle','cup'])assert.equal(env.printPeriod(k),1024);for(const k of ['boxTuck','card90','unknown'])assert.equal(env.printPeriod(k),0)});
test('centred chart is painted once, flat chart is always clipped naturally',()=>{assert.deepEqual(offsets(1000,0,180),[0]);assert.deepEqual(offsets(0,490,180),[0])});
test('both seam directions maintain full square; rotated bounds enter seam',()=>{assert.deepEqual(offsets(1000,455,70),[-1000,0]);assert.deepEqual(offsets(1000,-455,70),[1000,0]);const x=410,w=70,h=250,a=Math.PI/4;assert.deepEqual(offsets(1000,x,w/2),[0]);assert.deepEqual(offsets(1000,x,(w*Math.cos(a)+h*Math.sin(a))/2),[-1000,0])});
test('selection and drag measure 2 units instead of jumping 998',()=>{assert.equal(env.printDelta(-998,1000),2);assert.equal(env.printDelta(998,1000),-2);assert.equal(env.printDelta(-998,0),-998)});
test('opaque wall only; wrapped alpha does not move primary copy; periodic translation',()=>{for(const x of [-3100,-1550,0,665,3000]){const a=offsets(1000,x,190).map(offset=>x+offset),b=offsets(1000,x+1000,190).map(offset=>x+1000+offset);assert.deepEqual(a,b)}});
test('Face artwork uses the actual supplier print circumference',()=>{
 const app=fs.readFileSync(new URL('../../src/app.js',import.meta.url),'utf8'), a=app.indexOf("  if (key === 'face')"),b=app.indexOf("  if (key === 'lock')",a);
 const e={key:'face',o:{kind:'ampoule',yaw:0,layers:{logo:{x:984/.8514461976109626}}},selected:'logo',s:{zoom:1},cameraOrigin:{},change:f=>f(),printPeriod:()=>2048/.8514461976109626,flatModel:()=>false};vm.createContext(e);vm.runInContext('(function(){'+app.slice(a,b)+'})()',e);
 assert.ok(Math.abs(e.s.angle-172.96875)<1e-9,'Expected printed surface normal, not unscaled atlas X: '+e.s.angle)
});
