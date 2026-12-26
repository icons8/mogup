import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import {tmpdir} from 'node:os'
import {execFileSync} from 'node:child_process'
import {createHash,randomUUID} from 'node:crypto'
import net from 'node:net'
import {launchWindowsVerified} from './native-launch.mjs'
import {verifyWindowsProtectedRoot} from './protected-root.mjs'
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
test('actual Windows verified executable lock and Job Object cleanup; synthetic credentials only',{skip:process.platform!=='win32',timeout:60000},async t=>{
 const dir=await fs.realpath(await fs.mkdtemp(path.join(tmpdir(),'mogup-win-native-')));t.after(()=>fs.rm(dir,{recursive:true,force:true}))
 // Synthetic only: protect the isolated fixture root before creating a binary.
 const setACL=`$p=[Console]::In.ReadLine();$sid=[Security.Principal.WindowsIdentity]::GetCurrent().User;$acl=New-Object Security.AccessControl.DirectorySecurity;$acl.SetOwner($sid);$acl.SetAccessRuleProtection($true,$false);foreach($s in @($sid,(New-Object Security.Principal.SecurityIdentifier('S-1-5-18')))){$r=New-Object Security.AccessControl.FileSystemAccessRule($s,[Security.AccessControl.FileSystemRights]::FullControl,[Security.AccessControl.InheritanceFlags]'ContainerInherit,ObjectInherit',[Security.AccessControl.PropagationFlags]::None,[Security.AccessControl.AccessControlType]::Allow);$acl.AddAccessRule($r)};[IO.Directory]::SetAccessControl($p,$acl)`
 const systemPS=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
 execFileSync(systemPS,['-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(setACL,'utf16le').toString('base64')],{input:dir+'\n',stdio:['pipe','ignore','ignore'],windowsHide:true,timeout:10000})
 const exe=path.join(dir,'tunnel-client.exe')
 const source=await fs.readFile(new URL('./fixture-tunnel.cs',import.meta.url),'utf8')
 const ps=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
 const script='Add-Type -TypeDefinition @\'\r\n'+source+'\r\n\'@ -OutputAssembly "'+exe+'" -OutputType ConsoleApplication -ErrorAction Stop'
 execFileSync(ps,['-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{stdio:'ignore',windowsHide:true,timeout:15000})
 await verifyWindowsProtectedRoot({root:dir,exe})
 const expectedSHA=createHash('sha256').update(await fs.readFile(exe)).digest('hex')
 const profile=path.join(dir,'run-'+randomUUID());await fs.mkdir(profile)
 const yaml=Buffer.from('synthetic fixture profile\n');await fs.writeFile(path.join(profile,'mogup-dot-private.yaml'),yaml)
 const profileSHA=createHash('sha256').update(yaml).digest('hex')
 const input={exe,expectedSHA,profileSHA,profileDir:profile,key:'sk-fixture-'+'z'.repeat(40),deviceToken:'fixture_'+'x'.repeat(40)}
 await assert.rejects(launchWindowsVerified({...input,expectedSHA:'0'.repeat(64),operation:'doctor'}))
 await assert.rejects(launchWindowsVerified({...input,profileSHA:'0'.repeat(64),operation:'doctor'}))
 const doctor=await launchWindowsVerified({...input,operation:'doctor'})
 assert.equal(await doctor.wait(15000),0);await doctor.stop()
 const run=await launchWindowsVerified({...input,operation:'run'})
 t.after(()=>run.stop().catch(()=>{}))
 const receipt=path.join(profile,'fixture-child.pid')
 let ids
 for(let i=0;i<50;i++){try{ids=(await fs.readFile(receipt,'utf8')).split(',').map(Number);if(ids.length===3&&ids.every(x=>Number.isSafeInteger(x)&&x>0))break}catch{}await sleep(100)}
 assert.ok(ids?.length===3&&ids.every(x=>Number.isSafeInteger(x)&&x>0))
 const [pid,descendant,port]=ids;process.kill(pid,0);process.kill(descendant,0)
 assert.equal(await run.ownsListener(port),true)
 const other=net.createServer();await new Promise(r=>other.listen(0,'127.0.0.1',r))
 try{assert.equal(await run.ownsListener(other.address().port),false)}finally{other.close()}

 let fd
 try{fd=await fs.open(exe,'r+')}catch{}
 if(fd){await fd.close();assert.fail('verified executable not locked against write')}
 await run.stop()
 for(let i=0;i<20;i++){const present=[pid,descendant].filter(id=>{try{process.kill(id,0);return true}catch{return false}});if(!present.length)return;await sleep(100)}
 assert.fail('owned Job child or descendant remained running')
})
