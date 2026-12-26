// SYNTHETIC test program only. Never ship this CLI, because requirements are
// passed by test args. A production signed helper must pin its own trusted
// parent and allowed peer in build-time constants.
import Foundation
import Darwin
import Security
func fatal(_ code:Int32)->Never { exit(code) }
func verify(_ fd:Int32,_ requirement:String)->Bool {
    var uid:uid_t=0, gid:gid_t=0
    guard getpeereid(fd,&uid,&gid)==0, uid==geteuid() else { return false }
    var pid:pid_t=0
    var len=socklen_t(MemoryLayout<pid_t>.size)
    guard getsockopt(fd,SOL_LOCAL,LOCAL_PEERPID,&pid,&len)==0, pid>1 else { return false }
    var peer:SecCode?
    let attrs=[kSecGuestAttributePid as String:NSNumber(value:pid)] as CFDictionary
    guard SecCodeCopyGuestWithAttributes(nil,attrs,SecCSFlags(),&peer)==errSecSuccess, let peer=peer else {return false}
    var req:SecRequirement?
    guard SecRequirementCreateWithString(requirement as CFString,SecCSFlags(),&req)==errSecSuccess, let req=req else {return false}
    return SecCodeCheckValidity(peer,SecCSFlags(rawValue:kSecCSStrictValidate),req)==errSecSuccess
}
// Relay only after peer check. A half-close closes the whole local session;
// normal editor reconnects with a new socket, no old job replay.
func relay(_ peer:Int32)->Int32 {
    var pipes=[pollfd(fd:STDIN_FILENO,events:Int16(POLLIN),revents:0),pollfd(fd:peer,events:Int16(POLLIN),revents:0)]
    var buf=[UInt8](repeating:0,count:16384)
    func writeAll(_ dest:Int32,_ size:Int)->Bool {
        var offset=0
        while offset<size {
            let n=buf.withUnsafeBytes{raw in write(dest,raw.baseAddress!.advanced(by:offset),size-offset)}
            if n<0 && errno == EINTR {continue}
            if n<=0{return false};offset+=n
        }
        return true
    }
    while true {
        let n=poll(&pipes,2,30000)
        if n<0 && errno==EINTR{continue}
        if n<0{return 9}
        if n==0{continue}
        for i in 0..<2 where pipes[i].revents != 0 {
            if pipes[i].revents & Int16(POLLIN) == 0 {return 0}
            let capacity=buf.count;let got=buf.withUnsafeMutableBytes{read(pipes[i].fd,$0.baseAddress!,capacity)}
            if got<=0{return 0}
            guard writeAll(i==0 ? peer : STDOUT_FILENO,got) else{return 0}
        }
    }
}
signal(SIGPIPE,SIG_IGN)
guard CommandLine.arguments.count==4 else {fatal(2)}
let mode=CommandLine.arguments[1], path=CommandLine.arguments[2], req=CommandLine.arguments[3]
guard path.utf8.count<100, ["listen","connect"].contains(mode) else {fatal(2)}
let fd=socket(AF_UNIX,SOCK_STREAM,0)
guard fd>=0 else {fatal(3)}
defer{close(fd)}
var addr=sockaddr_un()
addr.sun_family=sa_family_t(AF_UNIX)
let capacity=MemoryLayout.size(ofValue:addr.sun_path)
let chars=Array(path.utf8CString)
withUnsafeMutablePointer(to:&addr.sun_path){ p in p.withMemoryRebound(to:CChar.self,capacity:capacity){ buf in for i in chars.indices{buf[i]=chars[i]} }}
let addrSize=socklen_t(MemoryLayout<sockaddr_un>.size)
func withAddr<T>(_ fn:(UnsafePointer<sockaddr>)->T)->T { withUnsafePointer(to:&addr){p in p.withMemoryRebound(to:sockaddr.self,capacity:1,fn)} }
if mode=="listen" {
    umask(0o077)
    guard withAddr({bind(fd,$0,addrSize)})==0,chmod(path,0o600)==0,listen(fd,1)==0 else{fatal(4)}
    fputs("READY\n",stderr);fflush(stderr)
    let accepted=accept(fd,nil,nil);guard accepted>=0 else{fatal(5)}
    defer {close(accepted);unlink(path)}
    guard verify(accepted,req) else{fputs("PEER_DENIED\n",stderr);fatal(6)}
    var token:UInt8=0
    guard read(accepted,&token,1)==1,token==77 else{fatal(7)}
    var reply:UInt8=88
    guard write(accepted,&reply,1)==1 else{fatal(8)}
    fputs("PEER_VERIFIED\n",stderr);fflush(stderr);let rc=relay(accepted);close(accepted);unlink(path);fatal(rc)
} else {
    guard withAddr({connect(fd,$0,addrSize)})==0 else{fatal(4)}
    guard verify(fd,req) else{fputs("PEER_DENIED\n",stderr);fatal(6)}
    var token:UInt8=77
    guard write(fd,&token,1)==1 else{fatal(8)}
    var reply:UInt8=0
    guard read(fd,&reply,1)==1,reply==88 else{fatal(7)}
    fputs("PEER_VERIFIED\n",stderr);fflush(stderr);fatal(relay(fd))
}
