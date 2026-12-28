// node installers.mjs [--mac] [--windows] [--linux]
// One installer per named system from its app in dist/; without arguments, all three.
import {execFileSync as run,spawnSync as spawn} from 'node:child_process'
import {existsSync,readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {extractFile,listPackage,statFile} from '@electron/asar'
import {channelId,channelNumber,digest,FIRST_PUBLIC,PUBLIC_URL} from './releases.mjs'
import {checkId,holds,image} from './mac-sign.mjs'

const {version}=JSON.parse(readFileSync('package.json'))
const editor='dist/editor-'+version+'.asar'
const systems={
  mac:{app:'dist/Mogup-darwin-arm64/Mogup.app',resources:'/Contents/Resources',file:'dist/Mogup-arm64.dmg',make:dmg},
  windows:{app:'dist/Mogup-win32-x64',resources:'/resources',file:'dist/Mogup-Setup-x64.exe',make:setup},
  linux:{app:'dist/Mogup-linux-x64',resources:'/resources',file:'dist/Mogup-amd64.deb',make:deb},
}
const args=process.argv.slice(2)
for(const arg of args)assert(systems[arg.slice(2)]&&arg.startsWith('--'),'Unknown option '+arg)
const chosen=args.length?[...new Set(args.map(arg=>arg.slice(2)))]:Object.keys(systems)
const channels=new Set()

// Every app is checked before the first installer is made.
function check({app,resources}){
  const asar=app+resources+'/app.asar'
  assert(existsSync(asar),'Build it first: '+app)
  const pkg=JSON.parse(extractFile(asar,'package.json'))
  assert.equal(pkg.version,version)
  assert.equal(pkg.main,'launch.mjs')
  const files=listPackage(asar)
  const feed=files.includes('/feed.json')?JSON.parse(extractFile(asar,'feed.json')):null
  if(feed&&!channelNumber(feed,version))console.warn('The number '+version+' does not fit this channel: public versions start at '+FIRST_PUBLIC+', private ones stay below')
  channels.add(JSON.stringify([feed?channelId(feed):null,feed?feed.url===PUBLIC_URL?'public':'private':'none']))
  for(const file of ['launch.mjs','editor/main.mjs','editor/index.html','editor/renderer.js','editor/export.js','editor/settings.js',
    'editor/cycles.mjs','editor/windows-cycles.mjs','editor/cycles.py','editor/cycles_device.py']){
    assert(files.includes('/'+file),'Missing '+file)
  }
  assert(files.every(file=>!file.includes('tauri-metal')&&!file.includes('mogup-metal')))
  for(const file of listPackage(editor)){
    if(statFile(editor,file.slice(1)).files)continue
    assert(extractFile(asar,'editor'+file).equals(extractFile(editor,file.slice(1))),file)
  }
}
function dmg({app,file}){
  checkId(app)
  run('codesign',['--verify','--strict','--deep',app])
  const signed=path=>spawn('codesign',['-dv','--verbose=4',path],{encoding:'utf8'}).stderr.includes('Authority=Developer ID Application:')
  if(!signed(app)){
    // Never write a test image over one that was signed on another Mac and brought back.
    assert(!existsSync(file)||!signed(file),file+' is signed, '+app+' is not: put the app from the image in its place, or delete the image')
    console.warn('Ad hoc signature: this DMG is for testing. mac-sign.mjs --dmg makes one that opens on any Mac.')
    return image(app,file)
  }
  // mac-sign.mjs has made the image of a signed app. Check that it is signed, has Apple's ticket and holds this very app.
  assert(existsSync(file),'Run mac-sign.mjs with --dmg='+file)
  run('codesign',['--verify','--strict',file])
  assert(signed(file),'The disk image is not signed: '+file)
  for(const path of [app,file])run('xcrun',['stapler','validate',path],{stdio:'inherit'})
  assert(holds(file,app),'Another app is in '+file)
}
function setup(){
  run(process.execPath,['windows-installer.mjs'],{stdio:'inherit'})
}
function deb(){
  run(process.execPath,['linux-deb.mjs'],{stdio:'inherit'})
}

for(const name of chosen)check(systems[name])
assert.equal(channels.size,1,'The three apps were built for different update channels')
const [channel,kind]=JSON.parse([...channels][0])
console.log('Update channel of the three apps: '+kind)
for(const name of chosen){
  systems[name].make(systems[name])
  console.log(systems[name].file,digest(readFileSync(systems[name].file)))
}
// publish.mjs releases only a full set, by these hashes.
if(chosen.length===3){
  const hashes=Object.fromEntries([editor,...chosen.map(name=>systems[name].file)].map(path=>[path,digest(readFileSync(path))]))
  writeFileSync('dist/paired-'+version+'.json',JSON.stringify({...hashes,channel}))
}
