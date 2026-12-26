import Foundation
import Security
import CryptoKit
import Darwin
func verifiedPolicy(_ file:String,root:Data)throws->[String:Any]{
 let raw=try allowDoc(file)
 guard let w=try JSONSerialization.jsonObject(with:raw)as?[String:String],Set(w.keys)==Set(["payload","signature"]),let p=w["payload"],let s=w["signature"],let b=Data(base64Encoded:p),b.base64EncodedString()==p,b.count<=10000,let sign=Data(base64Encoded:s),sign.count==64,try Curve25519.Signing.PublicKey(rawRepresentation:root).isValidSignature(sign,for:b),let j=try JSONSerialization.jsonObject(with:b)as?[String:Any]else{throw Denied.denied}
 return j
}
func checkedProgram(_ path:String,hash:String,requirement:String)throws{
 guard path.hasPrefix("/"),path.utf8.count<1024,isHex(hash),requirement.range(of:"^cdhash H\"[a-f0-9]{40}\"$",options:.regularExpression) != nil,let canonical=realpath(path,nil)else{throw Denied.denied};defer{free(canonical)}
 var st=stat()
 guard String(cString:canonical)==path,lstat(path,&st)==0,st.st_mode&S_IFMT==S_IFREG,st.st_nlink==1,(st.st_uid==geteuid()||st.st_uid==0),st.st_mode&0o022==0,st.st_size>0,st.st_size<=4_000_000,let d=try?Data(contentsOf:URL(fileURLWithPath:path),options:.mappedIfSafe),digest(d)==hash else{throw Denied.denied}
 var req:SecRequirement?,code:SecStaticCode?;guard SecRequirementCreateWithString(requirement as CFString,SecCSFlags(),&req)==0,let req,SecStaticCodeCreateWithPath(URL(fileURLWithPath:path) as CFURL,SecCSFlags(),&code)==0,let code,SecStaticCodeCheckValidity(code,SecCSFlags(rawValue:kSecCSStrictValidate),req)==0 else{throw Denied.denied}
}
func verifyAncestor(runtimePID:pid_t,expectedDevice:String,home:String,root:Data)throws{
 #if BROKER_OS_FIXTURE
 let j=try verifiedPolicy(BrokerRoot.testIssuers,root:root)
 #else
 let j=try verifiedPolicy(home+"/.local/share/mogup-dot-private/broker-issuers-v1.json",root:root)
 #endif
 guard Set(j.keys)==Set(["version","device","expires","launchers"]),j["version"]as?Int==1,j["device"]as?String==expectedDevice,let expires=j["expires"]as?Double,expires>Date().timeIntervalSince1970*1000,let issuers=j["launchers"]as?[[String:String]],issuers.count==2 else{throw Denied.denied}
 var info=proc_bsdinfo();guard proc_pidinfo(runtimePID,PROC_PIDTBSDINFO,0,&info,Int32(MemoryLayout.size(ofValue:info)))==MemoryLayout.size(ofValue:info),info.pbi_ppid>1 else{throw Denied.denied}
 let pid=pid_t(info.pbi_ppid),buffer=UnsafeMutablePointer<CChar>.allocate(capacity:4096);defer{buffer.deallocate()};guard proc_pidpath(pid,buffer,4096)>0 else{throw Denied.denied}
 let path=String(cString:buffer)
 guard let allowed=issuers.first(where:{$0["path"]==path}),Set(allowed.keys)==Set(["path","sha","requirement"]),let hash=allowed["sha"],let pin=allowed["requirement"] else{throw Denied.denied}
 try checkedProgram(path,hash:hash,requirement:pin)
 var code:SecCode?,req:SecRequirement?;guard SecCodeCopyGuestWithAttributes(nil,[kSecGuestAttributePid as String:NSNumber(value:pid)]as CFDictionary,SecCSFlags(),&code)==0,let code,SecRequirementCreateWithString(pin as CFString,SecCSFlags(),&req)==0,let req,SecCodeCheckValidity(code,SecCSFlags(rawValue:kSecCSStrictValidate),req)==0 else{throw Denied.denied}
}
