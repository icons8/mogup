// Fixture lab only. Writes only private control ASAR + nonsecret manifest in a NEW empty directory.
// No signing keys, no remote, no app launch. Production refuses this marker.
import * as asar from '@electron/asar'
import {mkdir,mkdtemp,readFile,rm,writeFile,stat,chmod} from 'node:fs/promises'
import {join,dirname,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {pathToFileURL} from 'node:url'
import {verifyControl} from './dot-promotion-gate.mjs'
import {need,vcmp} from '../../release/compatibility/dot-promotion-proof.mjs'
import {digest} from './releases.mjs'
const semver=s=>typeof s==='string'&&/^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/.test(s)
export async function buildControl({candidatePath,version,controlVersion,out}){
 need(semver(version)&&semver(controlVersion)&&vcmp(version,controlVersion)<0,'invalid control version')
 const f=await stat(candidatePath);need(f.isFile()&&f.size>0&&f.size<=24e6,'invalid candidate')
 const bytes=await readFile(candidatePath),candidate={version,sha256:digest(bytes),size:bytes.length}
 const dir=await mkdtemp(join(tmpdir(),'dot-control-package-'));let created=false
 try{
  const source=join(dir,'candidate.asar'),src=join(dir,'contents'),archive=join(dir,'control.asar')
  await writeFile(source,bytes,{mode:0o600,flag:'wx'});await mkdir(src)
  const paths=asar.listPackage(source);need(paths.length>0&&paths.length<=8192,'invalid entry count')
  const names=new Set()
  for(const path of paths){
    const name=path.slice(1),parts=name.split('/')
    need(path.startsWith('/')&&parts.every(x=>x&&x!=='.'&&x!=='..'&&!/[. ]$/.test(x)&&!/^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)/i.test(x)&&!/[\\:\x00-\x1f]/.test(x))&&!names.has(name.toLowerCase())&&name!=='fixture-upgrade-control.json','unsafe or ambiguous packed entry')
    names.add(name.toLowerCase());const info=asar.statFile(source,name,false),dest=join(src,...parts)
    need(info&&!info.unpacked&&info.link===undefined,'external members not allowed in control')
    if(info.files){await mkdir(dest,{recursive:true});continue}
    await mkdir(dirname(dest),{recursive:true});await writeFile(dest,asar.extractFile(source,name,false),{flag:'wx',mode:info.executable?0o755:0o644})
    if(info.executable)await chmod(dest,0o755)
  }
  await writeFile(join(src,'fixture-upgrade-control.json'),JSON.stringify({schema:'mogup-fixture-control-v1',candidate,version:controlVersion}),{flag:'wx'})
  await asar.createPackage(src,archive)
  const cb=await readFile(archive),control={version:controlVersion,sha256:digest(cb),size:cb.length}
  await verifyControl(candidate,bytes,control,cb)
  // Never replace a populated output. Only remove dirs created by THIS process on failure.
  await mkdir(out,{recursive:false,mode:0o700});created=true
  await writeFile(join(out,'editor.control.asar'),cb,{flag:'wx',mode:0o600})
  await writeFile(join(out,'manifest.json'),JSON.stringify(control)+'\n',{flag:'wx',mode:0o600})
  return {candidate,control}
 }catch(e){if(created)await rm(out,{recursive:true,force:true});throw e}finally{asar.uncache(join(dir,'candidate.asar'));await rm(dir,{recursive:true,force:true})}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [candidatePath,version,controlVersion,out,...rest]=process.argv.slice(2)
 need(candidatePath&&version&&controlVersion&&out&&!rest.length,'usage: candidate.asar VERSION CONTROL_VERSION NEW-DIR')
 process.stdout.write(JSON.stringify(await buildControl({candidatePath:resolve(candidatePath),version,controlVersion,out:resolve(out)}))+'\n')
}
