// Metadata-only macOS lab probe. Never prompt for AX, never inspect window text,
// Keychain, keystrokes, screenshots, other applications or login data.
import Foundation
import Darwin
import AppKit
import ApplicationServices
import CryptoKit
import Security

func out(_ value:[String:Any], _ ok:Bool) -> Never {
 if let data=try? JSONSerialization.data(withJSONObject:value,options:[.sortedKeys]){FileHandle.standardOutput.write(data);FileHandle.standardOutput.write(Data([10]))};exit(ok ? 0 : 2)
}
func stop() -> Never {out(["status":"HOLD","attestable":false],false)}
func securePath(_ p:String,_ type:mode_t)->Bool{
 var s=stat();guard lstat(p,&s)==0 else{return false}
 return s.st_uid==0 && (s.st_mode & S_IFMT)==type && (s.st_mode & 0o022)==0
}
let runroot="/var/run/mogup-fixture-guest"
// A personal login and root both fail before looking at any process, window
// server or AX state. Protected image provisioning creates the permit.
guard getuid() != 0, NSUserName()=="mogup_fixture",
 securePath(runroot,S_IFDIR),securePath(runroot+"/native-probe-permit",S_IFREG) else{stop()}
let args=CommandLine.arguments
func executable(_ pid:pid_t)->String?{
 var buffer=[CChar](repeating:0,count:4096)
 guard proc_pidpath(pid,&buffer,UInt32(buffer.count))>0 else{return nil}
 return String(cString:buffer)
}
func birth(_ pid:pid_t)->String?{
 var info=proc_bsdinfo()
 let len=Int32(MemoryLayout<proc_bsdinfo>.size)
 guard proc_pidinfo(pid,PROC_PIDTBSDINFO,0,&info,len)==len else{return nil}
 return String(UInt64(info.pbi_start_tvsec)*1000000+UInt64(info.pbi_start_tvusec))
}
func appPath(_ p:String)->Bool {
 let u=URL(fileURLWithPath:p)
 let guestPrefix=URL(fileURLWithPath:"/var/spool/mogup-protected-qa/guests").resolvingSymlinksInPath().path+"/"
 return p.hasPrefix(guestPrefix) && u.resolvingSymlinksInPath().path==p &&
 p.contains("/Mogup Fixture.app/Contents/MacOS/") && u.lastPathComponent=="Mogup Fixture"
}
func signedAppleAgent(_ pid:pid_t)->Bool{
 var code:SecCode?,req:SecRequirement?
 guard SecCodeCopyGuestWithAttributes(nil,[kSecGuestAttributePid:pid] as CFDictionary,[],&code)==errSecSuccess,let code=code,
 SecRequirementCreateWithString("anchor apple and identifier \"com.apple.SecurityAgent\"" as CFString,[],&req)==errSecSuccess,let req=req else{return false}
 return SecCodeCheckValidity(code,[],req)==errSecSuccess
}
func canRegister(_ pid:pid_t)->Bool{
 var observer:AXObserver?
 guard AXObserverCreate(pid,{_,_,_,_ in},&observer)==AXError.success,let observer=observer else{return false}
 let app=AXUIElementCreateApplication(pid)
 var seen=[CFString]();defer{for item in seen {_=AXObserverRemoveNotification(observer,app,item)}}
 for item in [kAXWindowCreatedNotification as CFString,kAXSheetCreatedNotification as CFString]{
  guard AXObserverAddNotification(observer,app,item,nil)==AXError.success else{return false}
  seen.append(item)
 }
 return true
}
guard args.count>=3,let pid=Int32(args[2]),pid>0,let p=executable(pid),appPath(p),let b=birth(pid) else{stop()}
if args[1]=="process" && args.count==3 {
 let u=URL(fileURLWithPath:p);let size=(try? u.resourceValues(forKeys:[.fileSizeKey]).fileSize) ?? 0
 guard size>0 && size<=200000000,let data=try? Data(contentsOf:u,options:.mappedIfSafe),executable(pid)==p,birth(pid)==b else{stop()}
 let sha=SHA256.hash(data:data).map{String(format:"%02x",$0)}.joined()
 out(["pid":pid,"birth":b,"executableSha256":sha,"attestable":false],true)
}
guard args[1]=="capabilities",args.count==4,let agent=Int32(args[3]),agent>0,agent != pid else{stop()}
let session=CGSessionCopyCurrentDictionary() as? [String:Any]
let gui=(session?[kCGSessionOnConsoleKey as String] as? Bool)==true && (session?[kCGSessionUserIDKey as String] as? NSNumber)?.uint32Value==getuid()
let trusted=gui && AXIsProcessTrusted() // Query only. Never AX prompt / permission change.
let a=trusted && canRegister(pid),s=trusted && signedAppleAgent(agent) && canRegister(agent)
out(["guiLogin":gui,"axTrustedWithoutPrompt":trusted,"appEvents":a,"securityAgentEvents":s,"attestable":false],a && s)
