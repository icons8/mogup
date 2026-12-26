// .NET Framework 4.8 Windows lab only. Checks session/desktop visibility and
// targeted WinEvent registration. Does not open credential UI, inject, elevate,
// switch desktops, read titles/passwords, or infer absence of prompts.
using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;
class FixtureProbe {
 const uint limited=0x1000,readObjects=1;const int nameInfo=2;
 delegate void Hook(IntPtr h,uint e,IntPtr window,int obj,int child,uint thread,uint time);
 static readonly Hook callback=delegate(IntPtr h,uint e,IntPtr w,int o,int c,uint t,uint m){};
 [DllImport("kernel32.dll",SetLastError=true)] static extern IntPtr OpenProcess(uint d,bool inherit,int pid);
 [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool GetExitCodeProcess(IntPtr h,out uint result);
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern bool QueryFullProcessImageName(IntPtr h,uint flags,StringBuilder path,ref int chars);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool GetProcessTimes(IntPtr h,out long created,out long exited,out long kernel,out long user);
 [DllImport("kernel32.dll")] static extern bool ProcessIdToSessionId(int pid,out uint session);
 [DllImport("user32.dll")] static extern IntPtr GetProcessWindowStation();
 [DllImport("user32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern bool GetUserObjectInformation(IntPtr h,int info,StringBuilder value,int length,out int required);
 [DllImport("user32.dll",SetLastError=true)] static extern IntPtr OpenInputDesktop(uint flags,bool inherit,uint access);
 [DllImport("user32.dll")] static extern bool CloseDesktop(IntPtr h);
 [DllImport("user32.dll",SetLastError=true)] static extern IntPtr SetWinEventHook(uint min,uint max,IntPtr module,Hook callback,uint pid,uint tid,uint flags);
 [DllImport("user32.dll")] static extern bool UnhookWinEvent(IntPtr hook);
 static bool IsSystem(SecurityIdentifier id){return id.IsWellKnown(WellKnownSidType.LocalSystemSid)||id.IsWellKnown(WellKnownSidType.BuiltinAdministratorsSid);}
 static bool ImmutablePermit(string p,bool dir){
  if((File.GetAttributes(p)&FileAttributes.ReparsePoint)!=0)return false;
  FileSystemSecurity s=dir?(FileSystemSecurity)Directory.GetAccessControl(p):File.GetAccessControl(p);
  if(!IsSystem((SecurityIdentifier)s.GetOwner(typeof(SecurityIdentifier))))return false;
  const FileSystemRights writes=FileSystemRights.Write|FileSystemRights.Delete|FileSystemRights.DeleteSubdirectoriesAndFiles|FileSystemRights.ChangePermissions|FileSystemRights.TakeOwnership;
  foreach(FileSystemAccessRule a in s.GetAccessRules(true,true,typeof(SecurityIdentifier)))
   if(a.AccessControlType==AccessControlType.Allow&&(a.FileSystemRights&writes)!=0&&!IsSystem((SecurityIdentifier)a.IdentityReference))return false;
  return true;
 }
 static bool SafeFile(string p,string baseDir){
  string f=Path.GetFullPath(p);
  if(!f.StartsWith(baseDir+"\\",StringComparison.OrdinalIgnoreCase)||!String.Equals(Path.GetFileName(f),"Mogup Fixture.exe",StringComparison.OrdinalIgnoreCase))return false;
  for(string i=f; !String.Equals(i,baseDir,StringComparison.OrdinalIgnoreCase); i=Path.GetDirectoryName(i))
   if(String.IsNullOrEmpty(i)||(File.GetAttributes(i)&FileAttributes.ReparsePoint)!=0)return false;
  return (File.GetAttributes(baseDir)&FileAttributes.ReparsePoint)==0;
 }
 static string Name(IntPtr obj){var s=new StringBuilder(512);int n;return obj!=IntPtr.Zero&&GetUserObjectInformation(obj,nameInfo,s,1024,out n)?s.ToString():null;}
 static string B(bool b){return b?"true":"false";}
 static int Hold(){Console.WriteLine("{\"status\":\"HOLD\",\"attestable\":false}");return 2;}
 static int Main(string[] args){
 try{
  string root=@"C:\ProgramData\MogupProtectedQA";
  var user=new WindowsPrincipal(WindowsIdentity.GetCurrent());
  if(Environment.OSVersion.Platform!=PlatformID.Win32NT||!String.Equals(Environment.UserName,"mogup_fixture",StringComparison.OrdinalIgnoreCase)||user.IsInRole(WindowsBuiltInRole.Administrator)||!ImmutablePermit(root,true)||!ImmutablePermit(Path.Combine(root,"native-probe-permit"),false))return Hold();
  int pid;uint selfSession,targetSession;
  if(args.Length!=2||!Int32.TryParse(args[1],out pid)||pid<=0||!ProcessIdToSessionId(Process.GetCurrentProcess().Id,out selfSession)||!ProcessIdToSessionId(pid,out targetSession)||selfSession==0||selfSession!=targetSession)return Hold();
  var h=OpenProcess(limited,false,pid);if(h==IntPtr.Zero)return Hold();
  try{
   var path=new StringBuilder(4096);int n=path.Capacity;long created,exit,k,u;uint alive;
   if(!QueryFullProcessImageName(h,0,path,ref n)||!SafeFile(path.ToString(),Path.Combine(root,"Guests"))||!GetProcessTimes(h,out created,out exit,out k,out u)||created<=0||!GetExitCodeProcess(h,out alive)||alive!=259)return Hold();
   if(args[0]=="process"){
    string hex;
    using(var file=new FileStream(path.ToString(),FileMode.Open,FileAccess.Read,FileShare.Read)){
     if(file.Length<=0||file.Length>200000000)return Hold();
     using(var sha=SHA256.Create()) hex=BitConverter.ToString(sha.ComputeHash(file)).Replace("-","").ToLowerInvariant();
    }
    long finalStart;if(!GetProcessTimes(h,out finalStart,out exit,out k,out u)||finalStart!=created||!GetExitCodeProcess(h,out alive)||alive!=259)return Hold();
    Console.WriteLine("{\"pid\":"+pid+",\"birth\":\""+created+"\",\"executableSha256\":\""+hex+"\",\"attestable\":false}");return 0;
   }
   if(args[0]!="capabilities")return Hold();
   bool interactive=String.Equals(Name(GetProcessWindowStation()),"WinSta0",StringComparison.OrdinalIgnoreCase),input=false,sw=false,modal=false;
   if(interactive){var d=OpenInputDesktop(0,false,readObjects);if(d!=IntPtr.Zero){try{input=String.Equals(Name(d),"Default",StringComparison.OrdinalIgnoreCase);}finally{CloseDesktop(d);}}}
   if(input){var hs=SetWinEventHook(0x0020,0x0020,IntPtr.Zero,callback,0,0,0);if(hs!=IntPtr.Zero)sw=UnhookWinEvent(hs);
    var hm=SetWinEventHook(0x0010,0x0011,IntPtr.Zero,callback,(uint)pid,0,0);if(hm!=IntPtr.Zero)modal=UnhookWinEvent(hm);}
   Console.WriteLine("{\"interactive\":"+B(interactive)+",\"defaultInput\":"+B(input)+",\"desktopSwitchHook\":"+B(sw)+",\"modalHook\":"+B(modal)+",\"attestable\":false}");return interactive&&input&&sw&&modal?0:2;
  }finally{CloseHandle(h);}
 }catch{return Hold();}
 }
}
