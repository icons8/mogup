// Signs Mogup.app with a Developer ID, has Apple notarize it, then does the same with the disk image it makes of it.
// Run on the Mac that holds the certificate:
//
//   node mac-sign.mjs dist/Mogup-darwin-arm64/Mogup.app --dmg=dist/Mogup-arm64.dmg --team=TEAMID --notary-profile=PROFILE
//   … --adhoc instead of the team and the profile: the same steps without a certificate or Apple, for a test
//
// Without --dmg only the app is signed. Apple asks to sign both and to notarize what people download:
// https://developer.apple.com/documentation/xcode/packaging-mac-software-for-distribution
//
// PROFILE is the name given to `xcrun notarytool store-credentials`. The certificate is the only valid
// "Developer ID Application" of the team in the keychain; --identity=SHA1 chooses one of several.
// If Apple or the network fails, run the same command again: what is signed or notarized already is kept as it is.
// The file needs nothing else from the repository. No names, keys or passwords belong in it.
import {spawnSync} from 'node:child_process'
import {closeSync,existsSync,mkdtempSync,openSync,readFileSync,readdirSync,readSync,realpathSync,rmSync,symlinkSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {basename,join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

// The same as program() in releases.mjs. The channel is in feed.json inside the app; without the file there is none.
const channels={'https://icons8.github.io/mogup':'studio.mogup.public',other:'studio.mogup.editor'}
export function appId(app){
  const bytes=readFileSync(join(app,'Contents/Resources/app.asar'))
  // An asar file: the size of the header at 4, the length of its JSON at 12, the JSON, then the files.
  const feed=JSON.parse(bytes.toString('utf8',16,16+bytes.readUInt32LE(12))).files['feed.json']
  if(!feed)return channels.other
  const at=8+bytes.readUInt32LE(4)+Number(feed.offset)
  return channels[JSON.parse(bytes.toString('utf8',at,at+feed.size)).url]??channels.other
}
export function checkId(app){
  const id=run('plutil',['-extract','CFBundleIdentifier','raw',join(app,'Contents/Info.plist')]).stdout.trim(),wanted=appId(app)
  if(id!==wanted)throw Error('The bundle id is '+id+', the update channel of the app needs '+wanted)
  return id
}
const jit='com.apple.security.cs.allow-jit'
// The hardened runtime takes these away unless they are asked for: JavaScript needs the JIT, dictation the microphone.
const entitlements={
  'Mogup.app':[jit,'com.apple.security.device.audio-input'],
  'Mogup Helper (Renderer).app':[jit],
  'Mogup Helper (GPU).app':[jit],
}

function run(command,args,{ok=false}={}){
  const {status,stdout,stderr,error}=spawnSync(command,args,{encoding:'utf8',maxBuffer:32*1024*1024})
  if(error)throw error
  if(status!==0&&!ok)throw Error([command,args[0],args[1]].join(' ')+': '+(stderr||stdout).trim())
  return {status,stdout,stderr}
}
function isProgram(path){
  const bytes=Buffer.alloc(4),file=openSync(path,'r')
  try{readSync(file,bytes,0,4,0)}finally{closeSync(file)}
  return ['cffaedfe','cafebabe'].includes(bytes.toString('hex'))
}
// Everything that carries a signature, from the inside out: programs and libraries, the bundles around them, the app.
export function parts(app){
  const found=[]
  app=realpathSync(app)
  for(const entry of readdirSync(app,{recursive:true,withFileTypes:true})){
    // The walk follows links: a framework's Versions/Current would bring everything a second time.
    if(realpathSync(entry.parentPath)!==entry.parentPath)continue
    const path=join(entry.parentPath,entry.name)
    if(entry.isDirectory()?/\.(app|framework)$/.test(entry.name):entry.isFile()&&isProgram(path))found.push(path)
  }
  const depth=path=>path.split('/').length
  return [...found.sort((a,b)=>depth(b)-depth(a)),app]
}
function plist(names){
  return '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n'+
    '<plist version="1.0"><dict>'+names.map(name=>'<key>'+name+'</key><true/>').join('')+'</dict></plist>\n'
}
// Only a certificate of the team is ever used, also when one is chosen by its SHA-1.
function findIdentity(team,chosen){
  const {stdout}=run('security',['find-identity','-v','-p','codesigning'])
  const found=[...stdout.matchAll(/([0-9A-F]{40}) "(Developer ID Application: .*)"/g)].filter(([,,name])=>name.endsWith('('+team+')')).map(([,sha])=>sha)
  if(chosen&&found.includes(chosen))return chosen
  if(chosen||found.length!==1)throw Error(found.length+' valid Developer ID Application certificates of '+team+' in the keychain'+(found.length?', choose one: --identity='+found.join('|'):''))
  return found[0]
}

function checkSignature(path,team){
  const {stderr}=run('codesign',['-dv','--verbose=4',path])
  if(!stderr.includes('Authority=Developer ID Application:')||!stderr.includes('TeamIdentifier='+team)||!stderr.includes('Timestamp='))
    throw Error('Not a timestamped Developer ID signature of '+team+': '+path)
}
// Sends file to Apple and staples the ticket to target: the app inside a zip, or the disk image itself.
function notarize(file,target,profile){
  const ask=(...args)=>{
    const {stdout,stderr}=run('xcrun',['notarytool',...args,'--keychain-profile',profile,'--output-format','json'],{ok:true})
    try{return JSON.parse(stdout)}catch{throw Error('No answer from Apple about '+basename(target)+', run the same command again: '+(stderr||stdout).trim())}
  }
  const {id,message}=ask('submit',file)
  if(!id)throw Error('Apple did not take '+basename(target)+': '+message)
  console.log('Waiting for Apple:',basename(target),id)
  const answer=ask('wait',id,'--timeout','60m')
  if(['Invalid','Rejected'].includes(answer.status))
    throw Error('Apple refused '+basename(target)+' '+id+'\n'+run('xcrun',['notarytool','log',id,'--keychain-profile',profile],{ok:true}).stdout)
  if(answer.status!=='Accepted')throw Error('Apple has not finished with '+basename(target)+' '+id+', run the same command again later: '+(answer.status||answer.message))
  // The ticket may reach Apple's servers a little after the answer.
  for(let left=4;run('xcrun',['stapler','staple',target],{ok:left>0}).status!==0;left--)Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,15000)
  run('xcrun',['stapler','validate',target])
}
function checkGatekeeper(target){
  const how=target.endsWith('.dmg')?['-t','open','--context','context:primary-signature']:['-t','exec']
  const verdict=run('/usr/sbin/spctl',['-a',...how,'-vv',target]).stderr
  if(!verdict.includes('source=Notarized Developer ID'))throw Error('Gatekeeper: '+verdict)
  console.log('Notarized',basename(target))
}
const succeeds=check=>{try{check();return true}catch{return false}}
const stapled=path=>succeeds(()=>run('xcrun',['stapler','validate',path]))
// Whether the disk image holds this very app.
export function holds(dmg,app){
  const hash=path=>/^CDHash=([0-9a-f]+)$/m.exec(run('codesign',['-dv','--verbose=4',path]).stderr)?.[1]
  const mount=mkdtempSync(join(tmpdir(),'mogup-dmg-'))
  run('hdiutil',['attach','-nobrowse','-readonly','-mountpoint',mount,dmg])
  try{
    const inside=join(mount,'Mogup.app')
    run('codesign',['--verify','--strict','--deep',inside])
    return !!hash(app)&&hash(app)===hash(inside)
  }finally{run('hdiutil',['detach',mount]);rmSync(mount,{recursive:true,force:true})}
}

// How Finder shows the disk image: a small window, the app on the left, Applications on the right, no background.
// Finder keeps this in a file .DS_Store in the folder. It is written here byte by byte, always the same, because asking
// Finder to arrange the window needs a permission from the person at the Mac. The format, as others have worked it out:
// https://metacpan.org/dist/Mac-Finder-DSStore/view/DSStoreFormat.pod
export const view={
  window:{x:240,y:300,width:540,height:320},   // y counts from the bottom of the screen, the height includes the title
  icon:128,
  at:{Applications:[400,130],'Mogup.app':[140,130]},   // centers of the icons, from the top left; names in alphabetical order
}
const u32=(...numbers)=>{const bytes=Buffer.alloc(numbers.length*4);numbers.forEach((n,i)=>bytes.writeUInt32BE(n,i*4));return bytes}
// A binary property list of one flat dictionary: true, false, short ASCII strings, 1 as a double, 1n as an integer.
function binaryPlist(dictionary){
  const text=value=>Buffer.concat([value.length<15?Buffer.of(0x50|value.length):Buffer.of(0x5f,0x10,value.length),Buffer.from(value,'latin1')])
  const real=value=>{const bytes=Buffer.alloc(9,0x23);bytes.writeDoubleBE(value,1);return bytes}
  const encode=value=>({boolean:()=>Buffer.of(value?9:8),number:()=>real(value),bigint:()=>Buffer.of(0x10,Number(value)),string:()=>text(value)})[typeof value]()
  const keys=Object.keys(dictionary),count=keys.length
  const size=count<15?[0xd0|count]:[0xdf,0x10,count]
  const objects=[Buffer.from([...size,...keys.map((_,i)=>1+i),...keys.map((_,i)=>1+count+i)]),...keys.map(text),...Object.values(dictionary).map(encode)]
  const offsets=Buffer.alloc(objects.length*2)
  let at=8
  objects.forEach((object,i)=>{offsets.writeUInt16BE(at,i*2);at+=object.length})
  return Buffer.concat([Buffer.from('bplist00'),...objects,offsets,Buffer.of(0,0,0,0,0,0,2,1),u32(0,objects.length,0,0,0,at)])
}
export function layout({window,icon,at}=view){
  const blob=bytes=>Buffer.concat([Buffer.from('blob'),u32(bytes.length),bytes])
  const record=(name,id,value)=>Buffer.concat([u32(name.length),Buffer.from(name,'utf16le').swap16(),Buffer.from(id),value])
  const hidden=Object.fromEntries(['ContainerShowSidebar','ShowPathbar','ShowSidebar','ShowStatusBar','ShowTabView','ShowToolbar'].map(name=>[name,false]))
  const records=[
    record('.','bwsp',blob(binaryPlist({...hidden,WindowBounds:`{{${window.x}, ${window.y}}, {${window.width}, ${window.height}}}`}))),
    record('.','icvl',Buffer.from('typeicnv')),
    // Finder ignores the size of the icons unless all of these are here, each of the type it writes itself.
    record('.','icvp',blob(binaryPlist({arrangeBy:'none',backgroundColorBlue:1,backgroundColorGreen:1,backgroundColorRed:1,
      backgroundType:0n,gridOffsetX:0,gridOffsetY:0,gridSpacing:100,iconSize:icon,labelOnBottom:true,scrollPositionX:0,
      scrollPositionY:0,showIconPreview:true,showItemInfo:false,textSize:13,viewOptionsVersion:1n}))),
    record('.','vSrn',Buffer.concat([Buffer.from('long'),u32(1)])),
    ...Object.entries(at).map(([name,[x,y]])=>record(name,'Iloc',blob(u32(x,y,0xffffffff,0xffff0000)))),
  ]
  // Every block starts at a multiple of its size, a power of two. After the header of 32 bytes: the description of the
  // tree at 2^5, the table of blocks at 2^11, the records at 2^12. From every other power of two on, the space is free.
  const file=Buffer.alloc(4+2**13),put=(offset,...parts)=>{Buffer.concat(parts).copy(file,4+offset)}
  const block=power=>2**power+power,used=[5,11,12]
  const free=Array.from({length:32},(_,power)=>power>5&&power<31&&!used.includes(power)?u32(1,2**power):u32(0))
  file.writeUInt32BE(1)
  put(0,Buffer.from('Bud1'),u32(2**11,2**11,2**11))
  put(2**5,u32(2,0,records.length,1,2**12))
  put(2**11,u32(3,0,block(11),block(5),block(12)),Buffer.alloc(253*4),u32(1),Buffer.from('\x04DSDB'),u32(1),...free)
  put(2**12,u32(0,records.length),...records)
  return file
}

// The disk image people download: the app beside a link to Applications.
export function image(app,dmg){
  const stage=mkdtempSync(join(tmpdir(),'mogup-dmg-'))
  try{
    run('ditto',[app,join(stage,'Mogup.app')])
    symlinkSync('/Applications',join(stage,'Applications'))
    writeFileSync(join(stage,'.DS_Store'),layout())
    run('hdiutil',['create','-ov','-volname','Mogup','-srcfolder',stage,'-format','UDZO',dmg])
  }finally{rmSync(stage,{recursive:true,force:true})}
}

export function sign({app,dmg,team,identity,profile,adhoc=false}){
  if(basename(app)!=='Mogup.app')throw Error('Not Mogup.app: '+app)
  if(dmg&&!dmg.endsWith('.dmg'))throw Error('Not a .dmg: '+dmg)
  const bundleId=checkId(app)
  const who=adhoc?'-':findIdentity(team,identity)
  const work=mkdtempSync(join(tmpdir(),'mogup-sign-'))
  const checkApp=()=>{
    run('codesign',['--verify','--deep','--strict',app])
    for(const path of parts(app)){
      const {stderr}=run('codesign',['-dv','--verbose=4',path])
      if(!/flags=0x[0-9a-f]+\([^)]*runtime/.test(stderr))throw Error('No hardened runtime: '+path)
      if(!adhoc)checkSignature(path,team)
    }
  }
  const checkImage=()=>{
    run('codesign',['--verify','--strict',dmg])
    if(!adhoc)checkSignature(dmg,team)
  }
  const how=adhoc?'ad hoc, for a test only':'by '+team
  try{
    // An app or an image that an earlier run of this command has signed is not signed again.
    if(!adhoc&&succeeds(checkApp))console.log('Already signed',basename(app),how)
    else{
      for(const path of parts(app)){
        // Ad hoc parts have no common team, so the hardened runtime would refuse to load Electron's framework.
        const names=[...entitlements[basename(path)]||[],...adhoc&&path.endsWith('.app')?['com.apple.security.cs.disable-library-validation']:[]]
        const file=join(work,'entitlements.plist')
        writeFileSync(file,plist(names))
        run('codesign',['--force','--sign',who,'--options','runtime',...adhoc?[]:['--timestamp'],...names.length?['--entitlements',file]:[],path])
      }
      checkApp()
      console.log('Signed',basename(app),how)
    }
    if(!adhoc){
      if(!stapled(app)){
        const archive=join(work,'Mogup.zip')
        run('ditto',['-c','-k','--sequesterRsrc','--keepParent',app,archive])
        notarize(archive,app,profile)
      }
      checkGatekeeper(app)
    }
    if(!dmg)return
    if(!adhoc&&existsSync(dmg)&&succeeds(checkImage)&&holds(dmg,app))console.log('Already signed',basename(dmg),how)
    else{
      image(app,dmg)
      run('codesign',['--force','--sign',who,'--identifier',bundleId+'.dmg',...adhoc?[]:['--timestamp'],dmg])
      checkImage()
      console.log('Signed',basename(dmg),how)
    }
    if(!adhoc){
      if(!stapled(dmg))notarize(dmg,dmg,profile)
      checkGatekeeper(dmg)
    }
  }finally{rmSync(work,{recursive:true,force:true})}
}

// realpath: /tmp of a Mac is a link, and import.meta.url has it followed.
if(process.argv[1]&&import.meta.url===pathToFileURL(realpathSync(process.argv[1])).href){
  const [app,...rest]=process.argv.slice(2)
  const options={}
  for(const arg of rest){
    const match=/^--(team|notary-profile|identity|dmg)=(.+)$/.exec(arg)
    if(match)options[match[1]]=match[2]
    else if(arg==='--adhoc')options.adhoc=true
    else throw Error('Unknown option '+arg)
  }
  const {team,identity,adhoc,dmg,'notary-profile':profile}=options
  if(!app||!adhoc&&(!/^[A-Z0-9]{10}$/.test(team??'')||!profile))throw Error('node mac-sign.mjs Mogup.app [--dmg=Mogup-arm64.dmg] --team=TEAMID --notary-profile=PROFILE | --adhoc')
  sign({app:resolve(app),dmg:dmg&&resolve(dmg),team,identity,profile,adhoc})
}
