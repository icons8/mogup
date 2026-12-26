$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$job = [IntPtr]::Zero
$child = $null
$locked = $null
$profileLocked = $null
try {
 Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
public static class MogupJob {
 [StructLayout(LayoutKind.Sequential)] struct Basic {
  public long PerProcessUserTimeLimit, PerJobUserTimeLimit; public uint LimitFlags;
  public UIntPtr MinimumWorkingSetSize, MaximumWorkingSetSize; public uint ActiveProcessLimit;
  public UIntPtr Affinity; public uint PriorityClass, SchedulingClass;
 }
 [StructLayout(LayoutKind.Sequential)] struct IO {
  public ulong ReadOperationCount, WriteOperationCount, OtherOperationCount;
  public ulong ReadTransferCount, WriteTransferCount, OtherTransferCount;
 }
 [StructLayout(LayoutKind.Sequential)] struct Extended {
  public Basic BasicLimitInformation; public IO IoInfo; public UIntPtr ProcessMemoryLimit, JobMemoryLimit, PeakProcessMemoryUsed, PeakJobMemoryUsed;
 }
 [StructLayout(LayoutKind.Sequential)] struct SecurityAttributes { public uint nLength; public IntPtr lpSecurityDescriptor; [MarshalAs(UnmanagedType.Bool)] public bool bInheritHandle; }
 [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)] struct StartupInfo {
  public uint cb; public string lpReserved,lpDesktop,lpTitle; public uint dwX,dwY,dwXSize,dwYSize,dwXCountChars,dwYCountChars,dwFillAttribute,dwFlags;
  public ushort wShowWindow,cbReserved2; public IntPtr lpReserved2,hStdInput,hStdOutput,hStdError;
 }
 [StructLayout(LayoutKind.Sequential)] struct StartupEx {public StartupInfo StartupInfo; public IntPtr AttributeList;}
 [StructLayout(LayoutKind.Sequential)] public struct Child {public IntPtr hProcess,hThread;public uint pid,tid;}
 [DllImport("kernel32.dll", SetLastError=true, CharSet=CharSet.Unicode)]
 static extern IntPtr CreateJobObject(IntPtr attributes, string name);
 [DllImport("kernel32.dll", SetLastError=true)]
 static extern bool SetInformationJobObject(IntPtr job, int infoClass, IntPtr info, uint size);
 [DllImport("kernel32.dll", SetLastError=true)]
 public static extern bool CloseHandle(IntPtr handle);
 [DllImport("kernel32.dll",SetLastError=true)]
 static extern bool InitializeProcThreadAttributeList(IntPtr list,int count,int flags,ref UIntPtr size);
 [DllImport("kernel32.dll",SetLastError=true)]
 static extern bool UpdateProcThreadAttribute(IntPtr list,uint flags,IntPtr attribute,IntPtr value,UIntPtr size,IntPtr previous,IntPtr returned);
 [DllImport("kernel32.dll")] static extern void DeleteProcThreadAttributeList(IntPtr list);
 [DllImport("kernel32.dll",SetLastError=true,CharSet=CharSet.Unicode)]
 static extern IntPtr CreateFileW(string name,uint access,uint share,ref SecurityAttributes attributes,uint disposition,uint flags,IntPtr template);
 [DllImport("kernel32.dll",SetLastError=true,CharSet=CharSet.Unicode)]
 static extern bool CreateProcessW(string app,StringBuilder cmd,IntPtr processAttrs,IntPtr threadAttrs,bool inherit,uint flags,IntPtr env,string cwd,ref StartupEx startup,out Child child);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool IsProcessInJob(IntPtr process,IntPtr job,out bool result);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool TerminateProcess(IntPtr process,uint code);
 [DllImport("kernel32.dll",SetLastError=true)] public static extern uint WaitForSingleObject(IntPtr h,uint ms);
 [DllImport("kernel32.dll",SetLastError=true)] public static extern bool GetExitCodeProcess(IntPtr h,out uint code);
 [DllImport("iphlpapi.dll",SetLastError=true)]
 static extern uint GetExtendedTcpTable(IntPtr table,ref int size,bool order,uint family,uint tableClass,uint reserved);
 public static Task<string> BeginStopRead() { return Task.Run(() => Console.ReadLine()); }
 public static IntPtr Create() {
  IntPtr h=CreateJobObject(IntPtr.Zero,null);
  if(h==IntPtr.Zero) throw new InvalidOperationException();
  Extended e=new Extended(); e.BasicLimitInformation.LimitFlags=0x2000; // KILL_ON_JOB_CLOSE
  int size=Marshal.SizeOf(typeof(Extended)); IntPtr p=Marshal.AllocHGlobal(size);
  try { Marshal.StructureToPtr(e,p,false); if(!SetInformationJobObject(h,9,p,(uint)size)) throw new InvalidOperationException(); return h; }
  catch { CloseHandle(h); throw; } finally { Marshal.FreeHGlobal(p); }
 }
 public static Child Launch(IntPtr job,string exe,string command,string cwd,string env) {
  // Attribute list 0x2000D=JOB_LIST; 0x20002=HANDLE_LIST. The process is
  // assigned by the kernel before any user code runs, no attach-after-start.
  UIntPtr bytes=UIntPtr.Zero;InitializeProcThreadAttributeList(IntPtr.Zero,2,0,ref bytes);
  IntPtr list=Marshal.AllocHGlobal(checked((int)bytes.ToUInt64()));
  IntPtr jobs=Marshal.AllocHGlobal(IntPtr.Size),handles=Marshal.AllocHGlobal(IntPtr.Size),block=IntPtr.Zero,nul=IntPtr.Zero;
  bool initialized=false;
  try {
   if(!InitializeProcThreadAttributeList(list,2,0,ref bytes)) throw new InvalidOperationException();
   initialized=true;Marshal.WriteIntPtr(jobs,job);
   if(!UpdateProcThreadAttribute(list,0,new IntPtr(0x2000D),jobs,new UIntPtr((uint)IntPtr.Size),IntPtr.Zero,IntPtr.Zero)) throw new InvalidOperationException();
   SecurityAttributes sa=new SecurityAttributes();sa.nLength=(uint)Marshal.SizeOf(typeof(SecurityAttributes));sa.bInheritHandle=true;
   nul=CreateFileW("NUL",0xC0000000,3,ref sa,3,0,IntPtr.Zero);
   if(nul==new IntPtr(-1)) throw new InvalidOperationException();
   Marshal.WriteIntPtr(handles,nul);
   if(!UpdateProcThreadAttribute(list,0,new IntPtr(0x20002),handles,new UIntPtr((uint)IntPtr.Size),IntPtr.Zero,IntPtr.Zero)) throw new InvalidOperationException();
   StartupEx startup=new StartupEx();startup.StartupInfo.cb=(uint)Marshal.SizeOf(typeof(StartupEx));startup.AttributeList=list;
   startup.StartupInfo.dwFlags=0x100;startup.StartupInfo.hStdInput=nul;startup.StartupInfo.hStdOutput=nul;startup.StartupInfo.hStdError=nul;
   block=Marshal.StringToHGlobalUni(env);
   Child child;
   // EXTENDED_STARTUPINFO_PRESENT | CREATE_UNICODE_ENVIRONMENT | CREATE_NO_WINDOW.
   if(!CreateProcessW(exe,new StringBuilder(command),IntPtr.Zero,IntPtr.Zero,true,0x08080400,block,cwd,ref startup,out child))throw new InvalidOperationException();
   bool bound;if(!IsProcessInJob(child.hProcess,job,out bound)||!bound){
    TerminateProcess(child.hProcess,1);CloseHandle(child.hThread);CloseHandle(child.hProcess);throw new InvalidOperationException();
   }
   CloseHandle(child.hThread);child.hThread=IntPtr.Zero;return child;
  } finally {
   if(block!=IntPtr.Zero){for(int i=0;i<env.Length+1;i++)Marshal.WriteInt16(block,i*2,0);Marshal.FreeHGlobal(block);}
   if(initialized)DeleteProcThreadAttributeList(list);
   Marshal.FreeHGlobal(list);Marshal.FreeHGlobal(jobs);Marshal.FreeHGlobal(handles);
   if(nul!=IntPtr.Zero&&nul!=new IntPtr(-1))CloseHandle(nul);
  }
 }
 public static bool OwnsLoopbackListener(uint pid,int port){
  if(port<=0||port>65535)return false;
  int size=0;GetExtendedTcpTable(IntPtr.Zero,ref size,false,2,3,0);
  if(size<4||size>8*1024*1024)return false;
  IntPtr p=Marshal.AllocHGlobal(size);
  try{
   if(GetExtendedTcpTable(p,ref size,false,2,3,0)!=0)return false;
   int n=Marshal.ReadInt32(p);if(n<0||n>(size-4)/24)return false;
   for(int i=0;i<n;i++){int o=4+i*24;int addr=Marshal.ReadInt32(p,o+4);int raw=Marshal.ReadInt32(p,o+8);
    int localPort=((raw&255)<<8)|((raw>>8)&255);
    if(Marshal.ReadInt32(p,o)==2&&addr==0x0100007f&&localPort==port&&(uint)Marshal.ReadInt32(p,o+20)==pid)return true;
   }
   return false;
  } finally {Marshal.FreeHGlobal(p);}
 }
}
'@
 $line=[Console]::In.ReadLine()
 if(-not $line -or $line.Length -gt 8192){throw 'input'}
 $r=$line | ConvertFrom-Json
 $line=$null
 if(@($r.PSObject.Properties).Count -ne 7 -or $r.operation -notin @('doctor','run') -or $r.expectedSHA -notmatch '^[a-f0-9]{64}$' -or $r.profileSHA -notmatch '^[a-f0-9]{64}$' -or $r.key -notmatch '^sk-[A-Za-z0-9_-]{24,509}$' -or $r.deviceToken -notmatch '^[A-Za-z0-9_-]{32,128}$'){throw 'input'}
 $exe=[IO.Path]::GetFullPath([string]$r.exe)
 $profile=[IO.Path]::GetFullPath([string]$r.profileDir)
 if([IO.Path]::GetFileName($exe) -ne 'tunnel-client.exe' -or $profile -match '["\r\n]' -or $profile.EndsWith('\') -or [IO.Path]::GetFileName($profile) -notmatch '^run-[a-f0-9-]{36}$'){throw 'path'}
 if(([IO.File]::GetAttributes($exe) -band [IO.FileAttributes]::ReparsePoint) -ne 0 -or ([IO.File]::GetAttributes($profile) -band [IO.FileAttributes]::ReparsePoint) -ne 0){throw 'path'}
 $sid=[Security.Principal.WindowsIdentity]::GetCurrent().User
 $acl=New-Object Security.AccessControl.DirectorySecurity
 $acl.SetOwner($sid);$acl.SetAccessRuleProtection($true,$false)
 $inherit=[Security.AccessControl.InheritanceFlags]'ContainerInherit,ObjectInherit'
 $prop=[Security.AccessControl.PropagationFlags]::None
 foreach($principal in @($sid,(New-Object Security.Principal.SecurityIdentifier('S-1-5-18')))){
  $rule=New-Object Security.AccessControl.FileSystemAccessRule($principal,[Security.AccessControl.FileSystemRights]::FullControl,$inherit,$prop,[Security.AccessControl.AccessControlType]::Allow)
  $acl.AddAccessRule($rule)
 }
 [IO.Directory]::SetAccessControl($profile,$acl)
 $yaml=[IO.Path]::Combine($profile,'mogup-dot-private.yaml')
 if(([IO.File]::GetAttributes($yaml) -band [IO.FileAttributes]::ReparsePoint) -ne 0){throw 'profile'}
 $profileLocked=[IO.File]::Open($yaml,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
 if($profileLocked.Length -lt 1 -or $profileLocked.Length -gt 8192){throw 'profile'}
 $ph=[Security.Cryptography.SHA256]::Create()
 try{$profileDigest=([BitConverter]::ToString($ph.ComputeHash($profileLocked))).Replace('-','').ToLowerInvariant()}finally{$ph.Dispose()}
 if($profileDigest -ne $r.profileSHA){throw 'profile'}
 $locked=[IO.File]::Open($exe,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
 $hash=[Security.Cryptography.SHA256]::Create()
 try{$actual=([BitConverter]::ToString($hash.ComputeHash($locked))).Replace('-','').ToLowerInvariant()}finally{$hash.Dispose()}
 if($actual -ne $r.expectedSHA){throw 'hash'}
 $job=[MogupJob]::Create()
 $vars=@{}
 foreach($name in @('SystemRoot','WINDIR','TEMP','TMP','USERPROFILE','LOCALAPPDATA','APPDATA')){
  $v=[Environment]::GetEnvironmentVariable($name);if($v){$vars[$name]=$v}
 }
 $vars['PATH']=[Environment]::SystemDirectory
 $vars['CONTROL_PLANE_API_KEY']=[string]$r.key
 $vars['MOGUP_V3_DEVICE_TOKEN']=[string]$r.deviceToken
 $cmd='"'+$exe+'" '+$r.operation+' --profile-dir "'+$profile+'" --profile mogup-dot-private'
 $r=$null
 $envBlock=(($vars.Keys | Sort-Object | ForEach-Object {$_+'='+$vars[$_]}) -join [char]0)+[char]0+[char]0
 $vars.Clear()
 $child=[MogupJob]::Launch($job,$exe,$cmd,$profile,$envBlock)
 $envBlock=$null
 [Console]::WriteLine('GUARD_READY')
 $commandTask=[MogupJob]::BeginStopRead()
 while([MogupJob]::WaitForSingleObject($child.hProcess,100) -eq 258){
  if($commandTask.IsCompleted){
   $command=$commandTask.Result
   if(-not $command -or $command -eq 'STOP'){break}
   if($command -match '^CHECK_PORT ([0-9]{1,5})$'){
    $port=[int]$Matches[1]
    if([MogupJob]::OwnsLoopbackListener($child.pid,$port)){[Console]::WriteLine('PORT_OWNED '+$port)}
    else{[Console]::WriteLine('PORT_DENIED '+$port)}
   }else{break}
   $commandTask=[MogupJob]::BeginStopRead()
  }
 }
 if([MogupJob]::WaitForSingleObject($child.hProcess,0) -eq 258){
  [void][MogupJob]::CloseHandle($job);$job=[IntPtr]::Zero
  if([MogupJob]::WaitForSingleObject($child.hProcess,4000) -ne 0){throw 'stop'}
 }
 [uint32]$rc=0
 if(-not [MogupJob]::GetExitCodeProcess($child.hProcess,[ref]$rc)){throw 'exit'}
 [Console]::WriteLine('CHILD_EXIT '+$rc)
 exit 0
} catch {
 [Console]::WriteLine('GUARD_FAILED')
 exit 1
} finally {
 if($job -ne [IntPtr]::Zero){[void][MogupJob]::CloseHandle($job)}
 if($null -ne $child){[void][MogupJob]::CloseHandle($child.hProcess)}
 if($null -ne $locked){$locked.Dispose()}
 if($null -ne $profileLocked){$profileLocked.Dispose()}
}
