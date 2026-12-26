// Publisher-only HTTPS transport: stdin/stdout protocol never echoes request
// headers or URL. URLSession uses the current OS proxy, without changing it.
import Foundation
let maxBody=24_000_000
struct Input:Decodable {let url:String;let method:String;let channel:String;let release:String?;let body:String?}
final class Collector:NSObject,URLSessionDataDelegate,@unchecked Sendable {
    let done=DispatchSemaphore(value:0)
    var status=0, data=Data()
    var failed=false
    func urlSession(_ session:URLSession,task:URLSessionTask,willPerformHTTPRedirection response:HTTPURLResponse,newRequest request:URLRequest,completionHandler:@escaping (URLRequest?)->Void) {failed=true;completionHandler(nil)}
    func urlSession(_ session:URLSession,dataTask:URLSessionDataTask,didReceive response:URLResponse,completionHandler:@escaping (URLSession.ResponseDisposition)->Void) {
      guard let response=response as? HTTPURLResponse,response.expectedContentLength<=Int64(maxBody),!(300..<400).contains(response.statusCode) else {failed=true;completionHandler(.cancel);return}
      status=response.statusCode;completionHandler(.allow)
    }
    func urlSession(_ session:URLSession,dataTask:URLSessionDataTask,didReceive incoming:Data) {
      guard data.count<=maxBody-incoming.count else {failed=true;dataTask.cancel();return}
      data.append(incoming)
    }
    func urlSession(_ session:URLSession,task:URLSessionTask,didCompleteWithError error:Error?) {if error != nil {failed=true};done.signal()}
}
func reject()->Never{exit(1)}
let bytes=FileHandle.standardInput.readDataToEndOfFile()
guard bytes.count<=33_000_000,let input=try? JSONDecoder().decode(Input.self,from:bytes),
 let url=URL(string:input.url),url.scheme=="https",url.host != nil,url.user==nil,url.password==nil,url.query==nil,url.fragment==nil,
 input.channel.count>0,input.channel.count<4096,!input.channel.contains("\r"),!input.channel.contains("\n"),
 ["GET","POST"].contains(input.method) else {reject()}
var request=URLRequest(url:url,cachePolicy:.reloadIgnoringLocalCacheData,timeoutInterval:120)
request.httpMethod=input.method;request.setValue(input.channel,forHTTPHeaderField:"x-mogup-channel")
if input.method=="POST" {
 guard let release=input.release,release.utf8.count<4096,!release.contains("\r"),!release.contains("\n"),
 let b=input.body,let data=Data(base64Encoded:b),data.count<=maxBody else {reject()}
 request.setValue(release,forHTTPHeaderField:"x-mogup-release");request.httpBody=data
}else if input.release != nil || input.body != nil {reject()}
let conf=URLSessionConfiguration.ephemeral
conf.timeoutIntervalForRequest=120;conf.timeoutIntervalForResource=125
conf.httpShouldSetCookies=false;conf.httpCookieStorage=nil;conf.urlCredentialStorage=nil;conf.urlCache=nil
let collector=Collector(),session=URLSession(configuration:conf,delegate:collector,delegateQueue:nil)
let task=session.dataTask(with:request);task.resume()
guard collector.done.wait(timeout:.now()+130) == .success,!collector.failed,(100...599).contains(collector.status) else {task.cancel();reject()}
let result:[String:Any]=["status":collector.status,"body":collector.data.base64EncodedString()]
guard let output=try? JSONSerialization.data(withJSONObject:result) else {reject()}
FileHandle.standardOutput.write(output);session.finishTasksAndInvalidate()
