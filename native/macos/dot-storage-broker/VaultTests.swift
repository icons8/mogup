import Foundation
import CryptoKit
final class RAM:VaultDriver{var d:Data?,reads=0;func read()throws->Data?{reads+=1;return d};func create(_ input:Data)throws{guard d==nil else{throw Denied.conflict};d=input};func put(_ input:Data,matching:String)throws{guard let old=d,digest(old)==matching else{throw Denied.conflict};d=input}}
@main struct Tests{static func main()throws{
 var n=0;func check(_ x:Bool){precondition(x);n+=1}
 func rejects(_ f:()throws->Void){do{try f();fatalError("expected denial")}catch{n+=1}}
 let device="fixture_device",binding=Binding(device:digest(Data(device.utf8))),owner="private-tunnel:"+String(repeating:"a",count:64)
 func record(_ consent:Bool=false,_ override:[String:Any]=[:])throws->String{var s:[String:Any]=["version":1,"deviceId":device,"ownerBinding":owner,"activeFrameConsent":consent,"subscription":NSNull()];override.forEach{s[$0.key]=$0.value};return try JSONSerialization.data(withJSONObject:s,options:.sortedKeys).base64EncodedString()}
 let db=RAM();var allowed=true
 func invoke(_ req:[String:Any])throws->[String:Any]{try operate(req,binding:binding,driver:db,authorized:{allowed})}
 allowed=false;rejects{_=try invoke(["op":"read"])};check(db.reads==0);allowed=true
 for req in [["op":"read","path":"anything"],["op":"export_key"],["op":"decrypt","ciphertext":"invalid"]]{rejects{_=try invoke(req)}}
 let tmp=try invoke(["op":"status"]);check(tmp["present"]as?Bool==false)
 let first=try invoke(["op":"import","record":record()]);let rev=first["revision"] as!String
 rejects{_=try invoke(["op":"import","record":record()])};let state=try invoke(["op":"read"]);check(state["revision"]as?String==rev);let status=try invoke(["op":"status"]);check(status["record"]==nil)
 rejects{_=try invoke(["op":"commit","revision":String(repeating:"a",count:64),"record":record(true)])}
 rejects{_=try invoke(["op":"commit","revision":rev,"record":record(false,["deviceId":"other_device"])])}
 rejects{_=try invoke(["op":"commit","revision":rev,"record":record(false,["ownerBinding":"private-tunnel:"+String(repeating:"b",count:64)])])}
 rejects{_=try invoke(["op":"commit","revision":rev,"record":record(false,["arbitraryField":"x"])])}
 rejects{_=try invoke(["op":"commit","revision":rev,"record":record(false,["subscription":["url":"file:///etc/hosts"]])])}
 let next=try invoke(["op":"commit","revision":rev,"record":record(true)]);check(next["revision"]as?String != rev);check(next["record"]==nil)
 var idx=0;rejects{_=try operate(["op":"read"],binding:binding,driver:db,authorized:{idx+=1;return idx==1})}
 print("STABLE_BROKER_RECORD_CHECKS \(n) PASS; in-memory only")
}}
