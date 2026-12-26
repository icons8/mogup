import Foundation
import CryptoKit
import Security
enum Denied: Error {case invalid,denied,locked,conflict,missing}
func digest(_ d:Data)->String {SHA256.hash(data:d).map{String(format:"%02x",$0)}.joined()}
func isHex(_ s:String)->Bool{s.range(of:"^[0-9a-f]{64}$",options:.regularExpression) != nil}
func id(_ s:String)->Bool{s.range(of:"^[A-Za-z0-9_-]{1,128}$",options:.regularExpression) != nil}
struct Binding {let device:String}
struct Envelope {
 let data:Data,owner:String,rev:String
 init(_ input:Data,_ binding:Binding)throws{
  guard isHex(binding.device),!input.isEmpty,input.count<=16384,
   let j=try JSONSerialization.jsonObject(with:input) as? [String:Any],
   Set(j.keys)==Set(["version","ownerBinding","deviceId","activeFrameConsent","subscription"]),
   let ver=j["version"] as? NSNumber,CFGetTypeID(ver) != CFBooleanGetTypeID(),ver==1,
   let consent=j["activeFrameConsent"]as? NSNumber,CFGetTypeID(consent)==CFBooleanGetTypeID(),
   let device=j["deviceId"]as?String,id(device),digest(Data(device.utf8))==binding.device,
   let owner=j["ownerBinding"]as?String,owner.hasPrefix("private-tunnel:"),isHex(String(owner.dropFirst(15)))
  else{throw Denied.invalid}
  if !(j["subscription"] is NSNull){
   guard let s=j["subscription"]as?[String:Any],
    Set(s.keys)==Set(["id","url","signingKey","pairingHash","expires","verifiedAt","previousSigningKey","previousUntil"]),
    let name=s["id"]as?String,id(name),let url=s["url"]as?String,url.utf8.count<=2048,let u=URLComponents(string:url),u.scheme=="https",u.host != nil,u.user==nil,u.password==nil,u.fragment==nil,
    let k=s["signingKey"]as?String,Self.key(k),let h=s["pairingHash"]as?String,isHex(h),
    let exp=Self.number(s["expires"]),Self.number(s["verifiedAt"]) != nil else{throw Denied.invalid}
   if !(s["previousSigningKey"]is NSNull && s["previousUntil"]is NSNull){guard let k=s["previousSigningKey"]as?String,Self.key(k),let until=Self.number(s["previousUntil"]),until<=exp else{throw Denied.invalid}}
  }
  self.data=input;self.owner=owner;self.rev=digest(input)
 }
 static func key(_ s:String)->Bool{guard let k=Data(base64Encoded:s)else{return false};return (24...64).contains(k.count)&&k.base64EncodedString()==s}
 static func number(_ a:Any?)->Int64?{guard let n=a as?NSNumber,CFGetTypeID(n) != CFBooleanGetTypeID(),n.int64Value>0,n.doubleValue==Double(n.int64Value),n.int64Value<=9007199254740991 else{return nil};return n.int64Value}
}
protocol VaultDriver {func read()throws->Data?;func create(_ d:Data)throws;func put(_ d:Data,matching:String)throws}
/// No arbitrary service/account/path arguments: one per-device, local, non-sync legacy login item.
/// On creation give decrypt permission to only this fixed, signed native helper.
struct MacItem:VaultDriver {
 let device:String
 private func query(_ add:Bool=false)throws->[String:Any] {
  var q:[String:Any]=[kSecClass as String:kSecClassGenericPassword,kSecAttrService as String:"Mogup Dot Bridge · Connection v1",kSecAttrAccount as String:device,kSecAttrSynchronizable as String:false]
  #if BROKER_OS_FIXTURE
  // Test builds never have a query branch that can reach login/default Keychain.
  var kc:SecKeychain?;try checked(SecKeychainOpen(BrokerRoot.testKeychain,&kc));guard let kc else{throw Denied.denied}
  let synthetic=Array("password".utf8);try checked(synthetic.withUnsafeBytes{SecKeychainUnlock(kc,UInt32(synthetic.count),$0.baseAddress,true)})
  if add{q[kSecUseKeychain as String]=kc}else{q[kSecMatchSearchList as String]=[kc]}
  #endif
  return q
 }
 func checked(_ s:OSStatus)throws{
 #if BROKER_OS_FIXTURE
 if s != errSecSuccess {fputs("FIXTURE_STATUS_\(s)\n",stderr)}
 #endif
 switch s{case errSecSuccess:return;case errSecInteractionNotAllowed,errSecAuthFailed,errSecUserCanceled:throw Denied.locked;case errSecDuplicateItem,errSecItemNotFound:throw Denied.conflict;default:throw Denied.denied}}
 func read()throws->Data?{var q=try query();q[kSecReturnData as String]=true;q[kSecMatchLimit as String]=kSecMatchLimitOne;var out:CFTypeRef?;let rc=SecItemCopyMatching(q as CFDictionary,&out);if rc==errSecItemNotFound{return nil};try checked(rc);guard let d=out as?Data,d.count<=16384 else{throw Denied.invalid};return d}
 func create(_ d:Data)throws{var me:SecTrustedApplication?;try checked(SecTrustedApplicationCreateFromPath(nil,&me));guard let me else{throw Denied.denied};var acl:SecAccess?;try checked(SecAccessCreate("Mogup Dot Bridge · Connection v1" as CFString,[me]as CFArray,&acl));guard let acl else{throw Denied.denied};var q=try query(true);q[kSecAttrAccess as String]=acl;q[kSecValueData as String]=d;q[kSecAttrGeneric as String]=Data(digest(d).utf8);try checked(SecItemAdd(q as CFDictionary,nil))}
 func put(_ d:Data,matching:String)throws{var q=try query();q[kSecAttrGeneric as String]=Data(matching.utf8);try checked(SecItemUpdate(q as CFDictionary,[kSecValueData as String:d,kSecAttrGeneric as String:Data(digest(d).utf8)]as CFDictionary))}
}
/// Caller identity evaluated before any store access. Only fixed application record; no master key exists in IPC.
func operate(_ request:[String:Any],binding:Binding,driver:VaultDriver,authorized:()->Bool)throws->[String:Any]{
 guard authorized(),isHex(binding.device),let op=request["op"]as?String else{throw Denied.denied}
 switch op {
 case "status","read":guard Set(request.keys)==Set(["op"])else{throw Denied.invalid}
  guard let b=try driver.read()else{return ["ok":true,"present":false]}
  let e=try Envelope(b,binding);guard authorized()else{throw Denied.denied}
  if op=="status"{return ["ok":true,"present":true]}
  return ["ok":true,"present":true,"revision":e.rev,"record":e.data.base64EncodedString()]
 case "import","commit":
  let fields=op=="import" ? ["op","record"]:["op","record","revision"]
  guard Set(request.keys)==Set(fields),let r=request["record"]as?String,r.utf8.count<=21848,let b=Data(base64Encoded:r),b.base64EncodedString()==r else{throw Denied.invalid}
  let e=try Envelope(b,binding)
  if op=="import"{guard try driver.read()==nil,authorized()else{throw Denied.conflict};try driver.create(b)}
  else{guard let old=try driver.read(),let revision=request["revision"]as?String,isHex(revision)else{throw Denied.conflict};let prior=try Envelope(old,binding);guard prior.rev==revision,prior.owner==e.owner,authorized()else{throw Denied.conflict};try driver.put(b,matching:revision)}
  return ["ok":true,"revision":e.rev]
 default:throw Denied.invalid
 }
}
