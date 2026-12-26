import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createPackage} from '@electron/asar'
import {checkApp,removalScript} from './windows-installer.mjs'

async function build(root,text='same'){
  const source=join(root,'source'),editor=join(source,'editor')
  await mkdir(join(editor,'assets','deep'),{recursive:true})
  await writeFile(join(source,'package.json'),'{"version":"1.2.3"}')
  await writeFile(join(editor,'main.mjs'),'main')
  await writeFile(join(editor,'assets','deep','a.txt'),'same')
  await createPackage(editor,join(root,'editor.asar'))
  await writeFile(join(editor,'assets','deep','a.txt'),text)
  const app=join(root,'app')
  await mkdir(join(app,'resources'),{recursive:true})
  await createPackage(source,join(app,'resources','app.asar'))
  return {app,editor:join(root,'editor.asar')}
}

test('installer accepts only the app that carries the same editor and version',async()=>{
  const root=await mkdtemp(join(tmpdir(),'mogup-installer-'))
  try{
    const good=await build(join(root,'good')),other=await build(join(root,'other'),'diff')
    checkApp(good.app,good.editor,'1.2.3')
    assert.throws(()=>checkApp(good.app,good.editor,'1.2.4'),/build\.mjs --windows/)
    assert.throws(()=>checkApp(other.app,other.editor,'1.2.3'),/a\.txt differs/)
  }finally{await rm(root,{recursive:true,force:true})}
})

test('uninstaller removes every installed file before its folder',async()=>{
  const root=await mkdtemp(join(tmpdir(),'mogup-installer-'))
  try{
    const {app}=await build(root)
    await writeFile(join(app,'Mogup.exe'),'')
    assert.deepEqual(removalScript(app).trim().split('\n'),[
      'Delete "$INSTDIR\\resources\\app.asar"','Delete "$INSTDIR\\Mogup.exe"','RMDir "$INSTDIR\\resources"'])
  }finally{await rm(root,{recursive:true,force:true})}
})
