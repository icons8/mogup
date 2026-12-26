import Foundation
import Darwin
import Security
@main struct Broker{static func main(){
 // Single bounded request on inherited authenticated socket; never stdout, argv, env or arbitrary socket path.
 guard CommandLine.arguments.count==1 else{exit(2)};signal(SIGPIPE,SIG_IGN)
 let fd:Int32=3
 var tm=timeval(tv_sec:5,tv_usec:0)
 guard setsockopt(fd,SOL_SOCKET,SO_RCVTIMEO,&tm,socklen_t(MemoryLayout.size(ofValue:tm)))==0,setsockopt(fd,SOL_SOCKET,SO_SNDTIMEO,&tm,socklen_t(MemoryLayout.size(ofValue:tm)))==0 else{exit(3)}
 func take(_ size:Int)throws->Data{var d=Data(count:size);var i=0;while i<size{let n=d.withUnsafeMutableBytes{Darwin.read(fd,$0.baseAddress!.advanced(by:i),size-i)};if n<0 && errno==EINTR{continue};guard n>0 else{throw Denied.denied};i+=n};return d}
 func send(_ obj:[String:Any])throws{let d=try JSONSerialization.data(withJSONObject:obj);guard d.count<=24000 else{throw Denied.invalid};var n=UInt32(d.count).bigEndian;let out=withUnsafeBytes(of:&n){Data($0)}+d;var i=0;while i<out.count{let n=out.withUnsafeBytes{Darwin.write(fd,$0.baseAddress!.advanced(by:i),out.count-i)};if n<0 && errno==EINTR{continue};guard n>0 else{throw Denied.denied};i+=n}}
 do{
  let peer=try authorizedPeer(fd:fd,pub:BrokerRoot.publisherKey)
  let len=try take(4).reduce(0){($0<<8)|Int($1)};guard (1...23000).contains(len) else{throw Denied.invalid}
  let raw=try take(len);guard var j=try JSONSerialization.jsonObject(with:raw)as?[String:Any] else{throw Denied.invalid}
  let opt=j["op"]as?String=="authorize"
  // Only a foreground owner consent request may cause an OS dialog. Normal startup is noninteractive.
  let rc=SecKeychainSetUserInteractionAllowed(opt);guard rc==errSecSuccess else{throw Denied.denied}
  if opt{guard j.count==1 else{throw Denied.invalid};j=["op":"status"]}
  let result=try operate(j,binding:Binding(device:peer.device),driver:MacItem(device:peer.device),authorized:peer.current)
  guard peer.current()else{throw Denied.denied};try send(result)
 }catch Denied.locked{try? send(["ok":false,"code":"AUTHORIZATION_REQUIRED"])}
 catch{try? send(["ok":false,"code":"DENIED"])}
}}
