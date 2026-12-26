import Foundation
import Darwin
import Security
func fail(_ n:Int32)->Never{exit(n)}
@main struct Parent{static func main(){
 let a=CommandLine.arguments;guard a.count==4 else{fail(8)}
 let helper=a[1],pin=a[2],mode=a[3];var sv=[Int32](repeating:0,count:2);guard socketpair(AF_UNIX,SOCK_STREAM,0,&sv)==0 else{fail(9)}
 var actions:posix_spawn_file_actions_t?;posix_spawn_file_actions_init(&actions);posix_spawn_file_actions_addclose(&actions,sv[0]);posix_spawn_file_actions_adddup2(&actions,sv[1],3);if sv[1] != 3{posix_spawn_file_actions_addclose(&actions,sv[1])};var pid:pid_t=0;let arg=strdup(helper);var argv:[UnsafeMutablePointer<CChar>?]=[arg,nil];var env:[UnsafeMutablePointer<CChar>?]=[nil];guard posix_spawn(&pid,arg!,&actions,nil,&argv,&env)==0 else{fail(10)};close(sv[1]);let sock=sv[0];var req:SecRequirement?,guest:SecCode?
 guard SecRequirementCreateWithString(pin as CFString,SecCSFlags(),&req)==0,let req,SecCodeCopyGuestWithAttributes(nil,[kSecGuestAttributePid as String:NSNumber(value:pid)] as CFDictionary,SecCSFlags(),&guest)==0,let guest,SecCodeCheckValidity(guest,SecCSFlags(rawValue:kSecCSStrictValidate),req)==0 else{close(sock);kill(pid,SIGTERM);fail(11)}
 var message:[String:Any]=["op":"status"]
 let obj:[String:Any]=["version":1,"ownerBinding":"private-tunnel:"+String(repeating:"a",count:64),"deviceId":"fixture_peer_device","subscription":NSNull(),"activeFrameConsent":true]
 if mode=="import"{message=["op":"import","record":(try! JSONSerialization.data(withJSONObject:obj,options:.sortedKeys)).base64EncodedString()]}
 if mode=="read"{message=["op":"read"]}
 let b=try! JSONSerialization.data(withJSONObject:message);var n=UInt32(b.count).bigEndian;let d=withUnsafeBytes(of:&n){Data($0)}+b
 signal(SIGPIPE,SIG_IGN);var tm=timeval(tv_sec:10,tv_usec:0);setsockopt(sock,SOL_SOCKET,SO_RCVTIMEO,&tm,socklen_t(MemoryLayout.size(ofValue:tm)))
 _=d.withUnsafeBytes{Darwin.write(sock,$0.baseAddress!,d.count)};var raw=Data(),buf=[UInt8](repeating:0,count:24576)
 while true{let n=read(sock,&buf,buf.count);if n<=0{break};raw.append(contentsOf:buf.prefix(n));if raw.count>24004{fail(19)}}
 close(sock);var st:Int32=0;waitpid(pid,&st,0)
 guard raw.count>4,raw.prefix(4).reduce(0,{$0<<8|Int($1)})==raw.count-4,let reply=try? JSONSerialization.jsonObject(with:raw.dropFirst(4))as?[String:Any] else{fail(12)}
 if mode=="denied"{guard reply["ok"]as?Bool==false else{fail(13)};print("OS_PEER_DENIAL_OK");return}
 guard reply["ok"]as?Bool==true else{fail(14)}
 if mode=="read"{guard let r=reply["record"]as?String,let bytes=Data(base64Encoded:r),let o=try? JSONSerialization.jsonObject(with:bytes)as?[String:Any],o["deviceId"]as?String=="fixture_peer_device",o["activeFrameConsent"]as?Bool==true else{fail(15)}}
 #if SECOND_PARENT
 print("SIGNED_PARENT_B_OK")
 #else
 print("SIGNED_PARENT_A_OK")
 #endif
}}
