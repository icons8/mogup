// Signed one-time launcher; never opens Keychain or tunnel. Runtime owns old authorized decrypt.
// No arbitrary arguments, env pass-through or account secrets. Fixed filenames only.
import Foundation
import Darwin
import Security
import CryptoKit
@main struct Launcher{static func main(){
 do{
 guard CommandLine.arguments.count==2,CommandLine.arguments[1]=="--owner-approved-migrate-current-device",let pw=getpwuid(geteuid()),let rawHome=pw.pointee.pw_dir else{throw Denied.denied};let home=String(cString:rawHome)
 let p=try verifiedPolicy(home+"/.local/share/mogup-dot-private/allowance.json",root:BrokerRoot.publisherKey)
 guard p["version"]as?Int==2,let expires=p["expires"]as?Double,expires>Date().timeIntervalSince1970*1000,let device=p["expectedDeviceDigest"]as?String,isHex(device),let r=p["runtime"]as?[String:String],let path=r["bundle"],path.hasPrefix("/"),path.hasSuffix(".app"),let hash=r["asarSHA"],let pin=r["requirement"],pin.range(of:"^cdhash H\"[0-9a-f]{40}\"$",options:.regularExpression) != nil else{throw Denied.denied}
 let url=URL(fileURLWithPath:path);var code:SecStaticCode?,requirement:SecRequirement?
 guard SecRequirementCreateWithString(pin as CFString,SecCSFlags(),&requirement)==0,let requirement,SecStaticCodeCreateWithPath(url as CFURL,SecCSFlags(),&code)==0,let code,SecStaticCodeCheckValidity(code,SecCSFlags(rawValue:kSecCSStrictValidate),requirement)==0,let executable=Bundle(url:url)?.executableURL,digest(try Data(contentsOf:url.appendingPathComponent("Contents/Resources/app.asar"),options:.mappedIfSafe))==hash else{throw Denied.denied}
 let cfg=try verifiedPolicy(home+"/.local/share/mogup-dot-private/broker-issuers-v1.json",root:BrokerRoot.publisherKey)
 guard cfg["device"]as?String==device,let end=cfg["expires"]as?Double,end>Date().timeIntervalSince1970*1000,let list=cfg["launchers"]as?[[String:String]]else{throw Denied.denied}
 let me=UnsafeMutablePointer<CChar>.allocate(capacity:4096);defer{me.deallocate()};guard proc_pidpath(getpid(),me,4096)>0,let selfEntry=list.first(where:{$0["path"]==String(cString:me)}),let selfHash=selfEntry["sha"],let selfPin=selfEntry["requirement"]else{throw Denied.denied}
 try checkedProgram(String(cString:me),hash:selfHash,requirement:selfPin)
 let base=home+"/.local/share/mogup-tunnel-pilot";let stage=url.deletingLastPathComponent().path
 var held=[Int32]();defer{held.forEach{close($0)}}
 for lock in [base+"/keychain-launch.lock",stage+"/.v3.lock"]{
  let f=open(lock,O_NOFOLLOW|O_RDWR);var st=stat();guard f>=0,fstat(f,&st)==0,st.st_uid==geteuid(),st.st_mode&0o077==0,st.st_mode&S_IFMT==S_IFREG,flock(f,LOCK_EX|LOCK_NB)==0 else{throw Denied.denied};held.append(f)
 }
 var marker=stat();guard lstat(stage+"/.v3-starting",&marker) != 0,errno==ENOENT else{throw Denied.denied}
 let attempt=stage+"/.broker-v1-migration-attempted";let f=open(attempt,O_WRONLY|O_CREAT|O_EXCL|O_NOFOLLOW,0o600);guard f>=0 else{throw Denied.denied};_=write(f,"attempted\n",10);fsync(f);close(f)
 let proc=Process();proc.executableURL=executable;proc.arguments=["--mogup-dot-migrate-storage"];proc.environment=["HOME":home,"PATH":"/usr/bin:/bin","LANG":"en_US.UTF-8"];proc.standardInput=FileHandle.nullDevice;proc.standardOutput=FileHandle.nullDevice;proc.standardError=FileHandle.nullDevice
 try proc.run();let until=Date().addingTimeInterval(180)
 while proc.isRunning&&Date()<until{Thread.sleep(forTimeInterval:0.1)}
 if proc.isRunning{proc.terminate();let t=Date().addingTimeInterval(2);while proc.isRunning&&Date()<t{Thread.sleep(forTimeInterval:0.05)};if proc.isRunning{kill(proc.processIdentifier,SIGKILL)};throw Denied.locked}
 guard proc.terminationStatus==0 else{throw Denied.denied};print("BROKER_MIGRATION_COMPLETED")
 }catch{fputs("BROKER_MIGRATION_NOT_COMPLETED; no automatic retry\n",stderr);exit(1)}
}}
