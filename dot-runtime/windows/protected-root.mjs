// Trusted provisioner / runtime preflight before YAML, key read or child launch.
// Windows only. Refuse reparse ancestors, non-user protected root or broad ACL.
import {execFileSync} from 'node:child_process'
import path from 'node:path'
import {verifiedSystemPowerShell} from './native-launch.mjs'
const script=String.raw`
$ErrorActionPreference='Stop'
try {
 $r=[Console]::In.ReadLine() | ConvertFrom-Json
 $root=[IO.Path]::GetFullPath([string]$r.root)
 $exe=[IO.Path]::GetFullPath([string]$r.exe)
 $extra=@();foreach($name in $r.files){if($name -notin @('device-provisioning.json','tunnel-manifest.json','credential.enc','device-binding.json','enrollment.dpapi')){throw 'file'};$extra+=[IO.Path]::Combine($root,$name)}
 if([IO.Path]::GetDirectoryName($exe) -ine $root -or [IO.Path]::GetFileName($exe) -ine 'tunnel-client.exe'){throw 'path'}
 foreach($start in (@($root,$exe)+$extra)){
  $p=$start
  while($p){
   if(([IO.File]::GetAttributes($p) -band [IO.FileAttributes]::ReparsePoint) -ne 0){throw 'reparse'}
   $parent=[IO.Path]::GetDirectoryName($p)
   if(-not $parent -or $parent -ieq $p){break}
   $p=$parent
  }
 }
 $sid=[Security.Principal.WindowsIdentity]::GetCurrent().User
 $system=New-Object Security.Principal.SecurityIdentifier('S-1-5-18')
 foreach($item in (@($root,$exe)+$extra)){
  $acl=Get-Acl -LiteralPath $item
  $owner=$acl.GetOwner([Security.Principal.SecurityIdentifier])
  if($owner.Value -ne $sid.Value -and $owner.Value -ne $system.Value){throw 'owner'}
  if($item -ieq $root -and -not $acl.AreAccessRulesProtected){throw 'acl'}
  $userFull=$false
  foreach($rule in $acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])){
   if($rule.AccessControlType -ne [Security.AccessControl.AccessControlType]::Allow){throw 'deny'}
   if($rule.IdentityReference.Value -ne $sid.Value -and $rule.IdentityReference.Value -ne $system.Value){throw 'acl'}
   if($rule.IdentityReference.Value -eq $sid.Value -and ($rule.FileSystemRights -band [Security.AccessControl.FileSystemRights]::FullControl) -eq [Security.AccessControl.FileSystemRights]::FullControl){$userFull=$true}
  }
  if(-not $userFull){throw 'user'}
 }
 [Console]::WriteLine('PROTECTED_ROOT_OK')
 exit 0
}catch{exit 1}
`
export async function verifyWindowsProtectedRoot({root,exe,files=[]}){
 if(process.platform!=='win32'||!path.isAbsolute(root)||!path.isAbsolute(exe))throw Error('DOT_WINDOWS_PROTECTED_ROOT_REQUIRED')
 const ps=await verifiedSystemPowerShell()
 try{
  const answer=execFileSync(ps,['-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{
   input:JSON.stringify({root,exe,files})+'\n',encoding:'utf8',timeout:10000,windowsHide:true,stdio:['pipe','pipe','ignore'],cwd:'C:\\Windows\\System32',
   env:{SystemRoot:'C:\\Windows',WINDIR:'C:\\Windows',PATH:'C:\\Windows\\System32',PSModulePath:'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\Modules'}})
  if(answer.trim()!=='PROTECTED_ROOT_OK')throw Error('DOT_WINDOWS_PROTECTED_ROOT_REQUIRED')
 }catch{throw Error('DOT_WINDOWS_PROTECTED_ROOT_REQUIRED')}
}
