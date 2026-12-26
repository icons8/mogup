import{createRequire}from'node:module';import{fileURLToPath}from'node:url';import{resolve,join,dirname}from'node:path';import{mkdir,writeFile,copyFile,readFile,realpath,rename}from'node:fs/promises';import{execFileSync}from'node:child_process'
const cwd=dirname(fileURLToPath(import.meta.url)),proj=resolve(cwd,'../../..'),req=createRequire(join(proj,'native/desktop/build.mjs')),{createPackage}=await import(req.resolve('@electron/asar'))
const [d,i]=process.argv.slice(2),cfg=JSON.parse(await readFile(join(d,'fixture-config.json'))),src=join(d,'app-src-'+i),name='Mogup Test Runtime '+i
await mkdir(src);for(const f of ['broker-client.mjs','broker-store.mjs','record-validation.mjs'])await copyFile(join(proj,'dot-runtime/macos',f),join(src,f))
await copyFile(join(cwd,'electron-fixture-main.mjs'),join(src,'main.mjs'));await writeFile(join(src,'fixture-config.json'),JSON.stringify(cfg));await writeFile(join(src,'package.json'),JSON.stringify({name:'mogup-broker-fixture-'+i.toLowerCase(),version:'0.0.1',type:'module',main:'main.mjs'}))
const out=join(d,'pack-'+i);await mkdir(out);execFileSync('/usr/bin/ditto',['-x','-k',join(cfg.cache,'electron-v45.8.2-darwin-arm64.zip'),out],{stdio:'ignore'})
const app=join(out,name+'.app');await rename(join(out,'Electron.app'),app);const c=join(app,'Contents'),res=join(c,'Resources'),pi=join(c,'Info.plist')
await rename(join(c,'MacOS','Electron'),join(c,'MacOS',name))
for(const [k,v]of Object.entries({CFBundleExecutable:name,CFBundleName:name,CFBundleIdentifier:'studio.mogup.fixture.'+i.toLowerCase()}))execFileSync('/usr/bin/plutil',['-replace',k,'-string',v,pi])
execFileSync('/usr/bin/plutil',['-replace','LSUIElement','-bool','true',pi]);await createPackage(src,join(res,'app.asar'));await copyFile(join(d,'dot-verify-peer'),join(res,'dot-verify-peer'))
execFileSync('/usr/bin/codesign',['--force','--sign','-','--deep',app],{stdio:'ignore'});await writeFile(join(d,'app-path-'+i),await realpath(app))
