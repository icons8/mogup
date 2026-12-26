import Foundation
import Darwin
import Security
import CryptoKit
struct BrokerPeer { let device:String,expires:Double,requirement:SecRequirement,pid:pid_t,process:SecCode,path:String
 func current()->Bool{
  guard Date().timeIntervalSince1970*1000<expires,getppid()==pid else{return false}
  let buf=UnsafeMutablePointer<CChar>.allocate(capacity:4096);defer{buf.deallocate()}
  guard proc_pidpath(pid,buf,4096)>0,String(cString:buf)==path else{return false}
  return SecCodeCheckValidity(process,SecCSFlags(rawValue:kSecCSStrictValidate),requirement)==errSecSuccess
 }
}
func allowDoc(_ file:String)throws->Data{
 let dir=(file as NSString).deletingLastPathComponent
 var ds=stat();guard lstat(dir,&ds)==0,(ds.st_mode&S_IFMT)==S_IFDIR,(ds.st_mode&0o777)==0o700,ds.st_uid==geteuid(),let actual=realpath(dir,nil)else{throw Denied.denied}
 defer{free(actual)};guard String(cString:actual)==dir else{throw Denied.denied}
 let fd=open(file,O_RDONLY|O_NOFOLLOW|O_CLOEXEC);guard fd>=0 else{throw Denied.denied};defer{close(fd)}
 var st=stat();guard fstat(fd,&st)==0,(st.st_mode&S_IFMT)==S_IFREG,st.st_mode&0o077==0,st.st_uid==geteuid(),st.st_nlink==1,st.st_size>0,st.st_size<=16000 else{throw Denied.denied}
 var b=[UInt8](repeating:0,count:Int(st.st_size));let n=b.withUnsafeMutableBytes{Darwin.read(fd,$0.baseAddress!,Int(st.st_size))};guard n==Int(st.st_size)else{throw Denied.denied};return Data(b)
}
func authorizedPeer(fd:Int32,pub:Data)throws->BrokerPeer{
 var uid:uid_t=0,gid:gid_t=0,pid:pid_t=0
 var token=[UInt32](repeating:0,count:8),n=socklen_t(32),pn=socklen_t(MemoryLayout<pid_t>.size)
 guard getpeereid(fd,&uid,&gid)==0,uid==geteuid(),getsockopt(fd,SOL_LOCAL,LOCAL_PEERPID,&pid,&pn)==0,pid==getppid(),pid>1,token.withUnsafeMutableBytes({getsockopt(fd,SOL_LOCAL,LOCAL_PEERTOKEN,$0.baseAddress!,&n)})==0,n==32 else{throw Denied.denied}
 let audit=token.withUnsafeBytes{Data($0)};var code:SecCode?
 guard SecCodeCopyGuestWithAttributes(nil,[kSecGuestAttributeAudit as String:audit]as CFDictionary,SecCSFlags(),&code)==errSecSuccess,let code else{throw Denied.denied}
 // Do not trust HOME supplied by the caller.
 guard let pw=getpwuid(geteuid()),let h=pw.pointee.pw_dir else{throw Denied.denied};let home=String(cString:h)
 #if BROKER_OS_FIXTURE
 let bytes=try allowDoc(BrokerRoot.testPolicy)
 #else
 let bytes=try allowDoc(home+"/.local/share/mogup-dot-private/allowance.json")
 #endif
 guard let wrap=try JSONSerialization.jsonObject(with:bytes)as?[String:String],Set(wrap.keys)==Set(["payload","signature"]),let ps=wrap["payload"],let data=Data(base64Encoded:ps),data.base64EncodedString()==ps,data.count<=10000,let sig=Data(base64Encoded:wrap["signature"]!),sig.count==64 else{throw Denied.denied}
 guard try Curve25519.Signing.PublicKey(rawRepresentation:pub).isValidSignature(sig,for:data),let j=try JSONSerialization.jsonObject(with:data)as?[String:Any],(j["version"]as?Int)==2,let expires=j["expires"]as?Double,expires>Date().timeIntervalSince1970*1000,let device=j["expectedDeviceDigest"]as?String,isHex(device),let role=j["runtime"]as?[String:String],let bundle=role["bundle"],bundle.hasPrefix("/"),bundle.hasSuffix(".app"),let pin=role["requirement"],pin.range(of:"^cdhash H\"[a-f0-9]{40}\"$",options:.regularExpression) != nil,let expected=role["asarSHA"],isHex(expected)else{throw Denied.denied}
 guard let exec=Bundle(url:URL(fileURLWithPath:bundle))?.executablePath,let canon=realpath(exec,nil)else{throw Denied.denied};defer{free(canon)}
 var req:SecRequirement?;guard SecRequirementCreateWithString(pin as CFString,SecCSFlags(),&req)==errSecSuccess,let req else{throw Denied.denied}
 #if !BROKER_OS_FIXTURE || BROKER_AUTH_FIXTURE
 try verifyAncestor(runtimePID:pid,expectedDevice:device,home:home,root:pub)
 #endif
 let p=BrokerPeer(device:device,expires:expires,requirement:req,pid:pid,process:code,path:String(cString:canon));guard p.current()else{throw Denied.denied}
 let fp=bundle+"/Contents/Resources/app.asar";var st=stat();guard lstat(fp,&st)==0,(st.st_mode&S_IFMT)==S_IFREG,st.st_size>0,st.st_size<=24000000,st.st_mode&0o022==0,let b=try? Data(contentsOf:URL(fileURLWithPath:fp),options:.mappedIfSafe),digest(b)==expected else{throw Denied.denied}
 return p
}
