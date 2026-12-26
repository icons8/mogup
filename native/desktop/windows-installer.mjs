// Builds dist/Mogup-Setup-x64.exe on Windows from an app made with `node build.mjs --windows`.
// Needs makensis (NSIS 3) in PATH, or its full path in MAKENSIS. The installer is not signed.
import {execFileSync} from 'node:child_process'
import {readdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join,relative} from 'node:path'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import {extractFile,listPackage} from '@electron/asar'
import {PUBLIC_URL} from './releases.mjs'

const slashes=path=>path.replaceAll('\\','/')

// The app must carry the same version and exactly the same editor as the update package.
export function checkApp(app,editor,version){
  const asar=join(app,'resources','app.asar')
  assert.equal(JSON.parse(extractFile(asar,'package.json')).version,version,'Run node build.mjs --windows again')
  const list=file=>listPackage(file).map(slashes)
  const packed=list(asar).filter(file=>file.startsWith('/editor/')).map(file=>file.slice(7)).sort()
  const files=list(editor).sort()
  assert.deepEqual(packed,files,'The app and the editor package list different files')
  const folders=new Set(files.flatMap(file=>file.split('/').slice(1,-1).map((_,i,parts)=>'/'+parts.slice(0,i+1).join('/'))))
  for(const file of files){
    if(folders.has(file))continue
    const name=join(...file.split('/').filter(Boolean))
    assert(extractFile(asar,join('editor',name)).equals(extractFile(editor,name)),file+' differs')
  }
}

// The uninstaller deletes the files that were installed, one by one, and nothing else.
export function removalScript(app){
  const lines=readdirSync(app,{recursive:true,withFileTypes:true}).map(item=>{
    const path=slashes(relative(app,join(item.parentPath,item.name))).replaceAll('/','\\')
    assert(!path.includes('..')&&!/["$*?]/.test(path),'Unexpected file name '+path)
    return {path,line:(item.isDirectory()?'RMDir':'Delete')+' "$INSTDIR\\'+path+'"'}
  })
  // Longer paths first, so that a folder is empty by the time it is removed.
  return lines.sort((a,b)=>b.path.split('\\').length-a.path.split('\\').length||(a.path<b.path?-1:1)).map(x=>x.line).join('\n')+'\n'
}

// setup.nsi puts the public app beside a private one, not over it.
export function makensisArgs(app,version){
  const asar=join(app,'resources','app.asar')
  const feed=listPackage(asar).map(slashes).includes('/feed.json')?JSON.parse(extractFile(asar,'feed.json')):null
  return ['-V2','-DVERSION='+version,...feed?.url===PUBLIC_URL?['-DPUBLIC']:[],'setup.nsi']
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const {version}=JSON.parse(readFileSync('package.json','utf8'))
  const app=join('dist','Mogup-win32-x64')
  checkApp(app,join('dist','editor-'+version+'.asar'),version)
  writeFileSync(join('dist','remove-files.nsh'),removalScript(app))
  try{execFileSync(process.env.MAKENSIS||'makensis',makensisArgs(app,version),{stdio:'inherit'})}
  catch(error){
    if(error.code!=='ENOENT')throw error
    console.error('makensis was not found. Install NSIS 3 and add its folder to PATH, or set MAKENSIS to the full path of makensis.exe.')
    process.exit(1)
  }
  console.log(join('dist','Mogup-Setup-x64.exe'))
}
