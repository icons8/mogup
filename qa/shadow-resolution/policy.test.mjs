import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
const studio=readFileSync(new URL('../../src/studio.js',import.meta.url),'utf8')
function run(expr){const ctx=vm.createContext({products:{},flatModel:()=>false,flowSheets:()=>0});return JSON.parse(vm.runInContext(studio.slice(studio.indexOf('let inkDeviceEdge='),studio.indexOf('function backIsFlat'))+'\nfunction backIsFlat(k){return k==="box"}; JSON.stringify('+expr+')',ctx))}
test('×3 linear dimensions, original size is independent of adaptive requests',()=>assert.deepEqual(run('[inkSceneScale([{kind:"box"}],16384,96*1024**2),textureSize("box",false),inkSize([1536,864],3)]'),[3,[2048,1152],[4608,2592]]))
test('hardware cap keeps aspect ratio even below the original base size',()=>assert.deepEqual(run('(inkDeviceEdge=1024,textureSize("box",false))'),[1024,576]))
test('low-RAM budget accounts for reverse face, sticker and surface anchor',()=>{const scale=run('inkSceneScale([{kind:"box",backLabel:{text:"back"},layers:{s:{sticker:true},a:{anchor:{}}}}],8192,24*1024**2)');assert.ok(scale>1&&scale<2)})
test('GPU edge limit is applied independently of aggregate budget',()=>assert.equal(run('inkSceneScale([{kind:"box"}],4096,96*1024**2)'),2))
test('large scenes do not promote artwork above original allocation when budget exhausted',()=>assert.equal(run('inkSceneScale(Array.from({length:20},()=>({kind:"box"})),8192,24*1024**2)'),1))
