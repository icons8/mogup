import { createPackage } from '@electron/asar'
import { transform } from 'esbuild'
import { gzipSync } from 'node:zlib'
import { copyFile, mkdir, mkdtemp, rm, readFile, stat, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { join, resolve, dirname, posix } from 'node:path'
import { tmpdir } from 'node:os'
import {buildFeed} from './public-feed.mjs'
import {channelNumber,FIRST_PUBLIC,PACKAGE_LIMIT,program,PUBLIC_URL} from './releases.mjs'
import { files, packedLimits } from '../../server/static-assets.mjs'

// The code lies in src/, server/ and pilot/, but in the package it is all in the top folder: the installed apps look for
// main.mjs there, and every page file keeps its address. So links between these folders become links inside one folder.
const packedPath=file=>file.replace(/^(src|server|pilot)\//,'')
const packedLinks=text=>text
  .replace(/(\b(?:from|import)\s*\(?\s*['"])\.\.?\/(?:(?:src|server)\/)?/g,'$1./')
  .replace(/(\bURL\(\s*['"]|\burl\()\.\.\//g,'$1')
  .replace(/(['"])src\//g,'$1')
const linksIn=text=>[/\b(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]/g,/\burl\((assets\/[^)]+)\)/g,/\b(?:src|href)="([\w\/.-]+\.\w+)"/g]
  .flatMap(link=>[...text.matchAll(link)].map(m=>m[1]))

const synthetic=process.argv.includes('--synthetic-package')
const editorOnly=process.argv.includes('--editor-only')
if(synthetic&&editorOnly)throw Error('Choose one package mode')
// Existing signed bootstrap already owns the authorized private update channel.
// An editor-only ASAR must never read or contain ANY update feed or channel.
if(editorOnly&&process.argv.some(x=>x.startsWith('--public-feed')||x.startsWith('--private-channel')))throw Error('Editor-only update must not include a feed')
const feed=editorOnly?null:await buildFeed(process.argv,{synthetic})
const outputRoot=synthetic?'qa-dist':'dist'
const dir = await mkdtemp(join(tmpdir(), 'mogup-package-'))
const editor = join(dir,'editor')
const platform=process.argv.includes('--windows')?'win32':process.argv.includes('--linux')?'linux':process.platform
try {
  await mkdir(join(editor, 'assets'),{recursive:true})
  const pkg=JSON.parse(await readFile('package.json'))
  const version=process.argv.find(s=>/^\d+\.\d+\.\d+$/.test(s))||pkg.version
  if(feed&&!synthetic&&!channelNumber(feed,version)) {
    if(feed.url!==PUBLIC_URL)throw Error('Versions from '+FIRST_PUBLIC+' on are public. Give the private build a lower number.')
    console.warn('Version '+version+' is for testing only: public versions start at '+FIRST_PUBLIC)
  }
  await writeFile(join(dir,'package.json'),JSON.stringify({name:pkg.name,main:pkg.main,type:pkg.type,version}))
  if(feed)await writeFile(join(dir,'feed.json'),JSON.stringify(feed))
  for (const f of ['launch.mjs','releases.mjs']) {
    const {code}=await transform(await readFile(f,'utf8'),{minify:true,target:'es2023'})
    await writeFile(join(dir,f),code)
  }
  const packed=new Set(), links=[]
  // Private worker files must travel with the signed editor, outside the HTTP allowlist.
  for (const file of [...files, 'pilot/cycles.mjs','pilot/windows-cycles.mjs','pilot/cycles.py','pilot/cycles_device.py','server/website.mjs','assets/PDFJS-LICENSE.txt','server.mjs','server/image-prompts.mjs','server/image-providers.mjs','server/mmx.mjs','server/static-assets.mjs','server/private-trial-server.mjs','server/codex.mjs','server/scene-cli.mjs','server/install.mjs','server/haven.mjs','server/google-fonts.mjs','server/languages.mjs',
    'assets/COMPOSER-NOTICES.txt', 'assets/FILAMENT-LICENSE.txt', 'assets/LICENSES.txt','main.mjs','releases.mjs','server/damaged-storage.mjs','server/exit-question.mjs','server/dot-native-editor.mjs','server/dot-helper.mjs','server/dot-delegation-store.mjs','server/dot-ipc.mjs','server/dot-preload.cjs','server/dot-trust.mjs','server/dot-stream.mjs','server/dot-trusted-manager.mjs','server/dot-trust-root.mjs',
    'dot-runtime/scene-mcp-host.mjs','dot-runtime/dot-v3-service.mjs','dot-runtime/dot-v3-store.mjs','dot-runtime/dot-v3-http.mjs','dot-runtime/dot-v3-webhook.mjs','dot-runtime/dot-v4-policy.mjs','dot-runtime/editor/mcp-contract.js',
    'dot-runtime/windows/in-process.mjs','dot-runtime/windows/credential-store.mjs','dot-runtime/windows/dpapi.mjs','dot-runtime/windows/tunnel-manifest.mjs','dot-runtime/windows/tunnel-supervisor.mjs','dot-runtime/windows/native-launch.mjs','dot-runtime/windows/native-launch.ps1','dot-runtime/windows/protected-root.mjs','dot-runtime/windows/provisioning.mjs']) {
    const src=['main.mjs','releases.mjs'].includes(file)?file:resolve('../..',file)
    const name=packedPath(file), dest=join(editor,name)
    await mkdir(dirname(dest),{recursive:true})
    if(packed.has(name))throw Error('Two files of the package have the name '+name)
    packed.add(name)
    if(/^[^/]+\.(m?js|css|html)$/.test(name)||/^dot-runtime\/.+\.m?js$/.test(name)){
      const text=await readFile(src,'utf8'), linked=name.includes('/')?text:packedLinks(text)
      links.push(...linksIn(linked).map(link=>posix.join(posix.dirname(name),link)))
      await writeFile(dest,/js$/.test(name)?(await transform(linked,{minify:true,target:'es2023'})).code:linked)
    } else if(packedLimits.has(file)||file==='dot-runtime/windows/native-launch.ps1') {
      // This data remains in the signed package and is decoded locally by the normal static route.
      const data=await readFile(src)
      if(data.length>packedLimits.get(file)) throw Error(file+' is larger than its limit in server/static-assets.mjs')
      await writeFile(dest+'.gz', gzipSync(data, {level:9}))
    } else await copyFile(src,dest)
  }
  for(const link of links)if(!packed.has(link))throw Error('A link in the package leads nowhere: '+link)
  await copyFile(resolve('../../.agents/skills/mogup-label/SKILL.md'),join(editor,'assets/label-skill.md'))
  await mkdir(outputRoot,{recursive:true})
  const pack=outputRoot+'/editor-'+version+'.asar'
  await createPackage(editor,pack)
  const {size}=await stat(pack)
  if(size>PACKAGE_LIMIT) {
    await rm(pack)
    throw Error('The editor package is '+size+' bytes, installed apps accept at most '+PACKAGE_LIMIT+'. Add large text files to packedLimits in server/static-assets.mjs.')
  }
  console.log(pack+': '+size+' bytes')
  if(synthetic){await createPackage(dir,outputRoot+'/app.synthetic.asar')}
  else if(!editorOnly) {
    const {packager}=await import('@electron/packager')
    const [output] = await packager({
      dir, name: 'Mogup', executableName: platform === 'linux' ? 'mogup' : 'Mogup', out: 'dist', overwrite:true, asar:true, prune:false, platform,
      arch:platform==='darwin'?process.arch:'x64',
      electronVersion: '45.8.2', appBundleId: program(feed).bundleId,
      icon: resolve('../tauri-metal/icons/icon'),
      extraResource: ['LICENSE','NOTICE','THIRD-PARTY-NOTICES.md'].map(f=>resolve('../..',f)),
      extendInfo: { NSMicrophoneUsageDescription: 'To dictate messages in the Mogup chat.' },
      // Without these the properties of Mogup.exe name the author of Electron.
      ...platform==='win32'?{win32metadata:{CompanyName:'Icons8 LLC'},appCopyright:'Copyright © 2026 Icons8 LLC'}:{},
    })
    // Electron's own licenses lie beside the program. On a Mac that is outside the app, where the DMG would lose them.
    if (platform==='darwin') {
      const app=join(output,'Mogup.app')
      await copyFile(join(output,'LICENSE'),join(app,'Contents/Resources/LICENSE.electron.txt'))
      await copyFile(join(output,'LICENSES.chromium.html'),join(app,'Contents/Resources/LICENSES.chromium.html'))
      execFileSync('codesign',['--force','--deep','--sign','-',app])
    }
    console.log(output)
  }
} finally {
  await rm(dir,{recursive:true,force:true})
}
