// Private local transport helper, never accepts a trust requirement from argv,
// env, config writable by an arbitrary same-user process, or renderer.
// Trust.swift must come from the signed release/local approved build and embeds
// role-specific native parent requirements. Two identical helpers mutually verify
// their own immutable ad-hoc CDHash (private one-build candidate).
// Stable signed public release needs a separately reviewed TeamID requirement.
import Foundation
import Darwin
import Security
func fatal(_ code:Int32)->Never { exit(code) }
func verifyPID(_ pid:pid_t,_ requirement:String)->Bool {
    guard pid>1 else{return false}
    var peer:SecCode?
    let attrs=[kSecGuestAttributePid as String:NSNumber(value:pid)] as CFDictionary
    guard SecCodeCopyGuestWithAttributes(nil,attrs,SecCSFlags(),&peer)==errSecSuccess, let peer=peer else {return false}
    var req:SecRequirement?
    guard SecRequirementCreateWithString(requirement as CFString,SecCSFlags(),&req)==errSecSuccess,let req=req else{return false}
    return SecCodeCheckValidity(peer,SecCSFlags(rawValue:kSecCSStrictValidate),req)==errSecSuccess
}
func ownRequirement()->String? {
    var own:SecCode?
    var staticCode:SecStaticCode?
    var info:CFDictionary?
    guard SecCodeCopySelf(SecCSFlags(),&own)==errSecSuccess,let own=own,
        SecCodeCopyStaticCode(own,SecCSFlags(),&staticCode)==errSecSuccess,let staticCode=staticCode,
        SecCodeCopySigningInformation(staticCode,SecCSFlags(rawValue:kSecCSSigningInformation),&info)==errSecSuccess,
        let info=info as? [String:Any],let bytes=info[kSecCodeInfoUnique as String] as? Data,
        bytes.count==20 else{return nil}
    return "cdhash H\""+bytes.map{String(format:"%02x",$0)}.joined()+"\""
}
func verify(_ fd:Int32,_ requirement:String)->Bool {
    var uid:uid_t=0, gid:gid_t=0
    guard getpeereid(fd,&uid,&gid)==0, uid==geteuid() else { return false }
    var pid:pid_t=0
    var len=socklen_t(MemoryLayout<pid_t>.size)
    guard getsockopt(fd,SOL_LOCAL,LOCAL_PEERPID,&pid,&len)==0, pid>1 else { return false }
    return verifyPID(pid,requirement)
}
// Relay only after peer check. A half-close closes the whole local session;
// normal editor reconnects with a new socket, no old job replay.
func relay(_ peer:Int32)->Int32 {
    let parentPID=getppid()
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
        if getppid() != parentPID {return 0}
        let n=poll(&pipes,2,1000)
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
// Scope cleanup to the original private directory and the exact bound entry.
// A replaced directory or path is left alone. No blind cleanup of stale names.
func directoryMatches(_ dirfd:Int32,_ path:String,_ expected:stat)->Bool {
    var openStat=stat(),pathStat=stat()
    return fstat(dirfd,&openStat)==0 && lstat(path,&pathStat)==0 &&
      openStat.st_dev==expected.st_dev && openStat.st_ino==expected.st_ino &&
      pathStat.st_dev==expected.st_dev && pathStat.st_ino==expected.st_ino &&
      pathStat.st_uid==geteuid() && (pathStat.st_mode&S_IFMT)==S_IFDIR && (pathStat.st_mode&0o777)==0o700
}
func unlinkOwned(_ dirfd:Int32,_ parent:String,_ dirStat:stat,_ name:String,_ owned:stat) {
    var now=stat()
    guard directoryMatches(dirfd,parent,dirStat),
          fstatat(dirfd,name,&now,AT_SYMLINK_NOFOLLOW)==0,
          now.st_dev==owned.st_dev,now.st_ino==owned.st_ino,now.st_uid==geteuid(),
          (now.st_mode&S_IFMT)==S_IFSOCK else {return}
    _=unlinkat(dirfd,name,0)
}
@main struct Relay { static func main() {
signal(SIGPIPE,SIG_IGN)
guard CommandLine.arguments.count==3 else {fatal(2)}
let mode=CommandLine.arguments[1],path=CommandLine.arguments[2]
guard ["listen","connect","recover"].contains(mode),let req=ownRequirement(),
      verifyPID(getppid(),mode != "connect" ? PinnedTrust.runtimeParent : PinnedTrust.editorParent)
else{fputs("PARENT_DENIED\n",stderr);fatal(11)}
// Only a Unix socket in an existing private directory owned by the current uid.
// No relative paths, directory traversal or symlink substitutions.
guard path.hasPrefix("/"),let slash=path.lastIndex(of:"/"),slash != path.startIndex,
      !path.hasSuffix("/"),!path.contains("//"),!path.split(separator:"/").contains(".."),!path.split(separator:"/").contains(".")
else{fputs("SOCKET_PATH_DENIED\n",stderr);fatal(12)}
let parent=String(path[..<slash])
var st=stat()
guard lstat(parent,&st)==0,(st.st_mode&S_IFMT)==S_IFDIR,st.st_uid==geteuid(),(st.st_mode&0o777)==0o700
else{fputs("SOCKET_DIRECTORY_DENIED\n",stderr);fatal(12)}
guard let canonical=realpath(parent,nil) else{fatal(12)}
let canonicalParent=String(cString:canonical);free(canonical)
guard canonicalParent==parent else{fputs("SOCKET_PARENT_ALIAS_DENIED\n",stderr);fatal(12)}
var socketState=stat()
if mode=="listen" {
    guard lstat(path,&socketState) != 0, errno == ENOENT else { fputs("SOCKET_EXISTS\n",stderr);fatal(12) }
} else {
    guard lstat(path,&socketState)==0,(socketState.st_mode&S_IFMT)==S_IFSOCK,
          socketState.st_uid==geteuid(),(socketState.st_mode&0o777)==0o600 else {fputs("SOCKET_MODE_DENIED\n",stderr);fatal(12)}
}
guard path.utf8.count<100 else {fatal(2)}
if mode=="recover" {
    // Only the authenticated runtime parent may pass a previously recorded lease
    // over stdin. No paths, keys, or trust rules in the receipt. If the listener
    // pid could still exist (including PID reuse), refuse; never guess.
    var lease=[UInt8](repeating:0,count:257)
    let cap=lease.count
    let n=lease.withUnsafeMutableBytes{read(STDIN_FILENO,$0.baseAddress!,cap)}
    guard n>0,n<257,let raw=String(bytes:lease.prefix(n),encoding:.utf8) else{fatal(13)}
    let fields=raw.trimmingCharacters(in:.whitespacesAndNewlines).split(separator:" ")
    guard fields.count==5,let pid=Int32(fields[0]),pid>1,
          let ddev=Int64(fields[1]),let dino=UInt64(fields[2]),
          let sdev=Int64(fields[3]),let sino=UInt64(fields[4]),
          Int64(st.st_dev)==ddev,UInt64(st.st_ino)==dino,
          Int64(socketState.st_dev)==sdev,UInt64(socketState.st_ino)==sino,
          kill(pid,0)==(-1),errno==ESRCH else{fputs("STALE_LEASE_DENIED\n",stderr);fatal(13)}
    let dirfd=open(parent,O_RDONLY|O_DIRECTORY|O_NOFOLLOW)
    guard dirfd>=0 else{fatal(13)}
    let name=String(path[path.index(after:slash)...])
    unlinkOwned(dirfd,parent,st,name,socketState)
    close(dirfd)
    var current=stat()
    guard lstat(path,&current) != 0,errno==ENOENT else{fatal(13)}
    fputs("STALE_LEASE_CLEANED\n",stderr);fatal(0)
}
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
    let name=String(path[path.index(after:slash)...])
    let dirfd=open(parent,O_RDONLY|O_DIRECTORY|O_NOFOLLOW)
    guard dirfd>=0 else{fatal(12)}
    func serve()->Int32 {
      defer {close(dirfd)}
      guard directoryMatches(dirfd,parent,st) else{return 12}
      // 0777 socket mode minus 0177 yields 0600 at creation; avoid chmod race.
      umask(0o177)
      guard withAddr({bind(fd,$0,addrSize)})==0 else{return 4}
      var owned=stat()
      guard directoryMatches(dirfd,parent,st),
            fstatat(dirfd,name,&owned,AT_SYMLINK_NOFOLLOW)==0,
            owned.st_uid==geteuid(),(owned.st_mode&S_IFMT)==S_IFSOCK,
            (owned.st_mode&0o777)==0o600 else{return 12}
      defer {unlinkOwned(dirfd,parent,st,name,owned)}
      guard listen(fd,1)==0 else{return 4}
      fputs("LEASE_BOUND \(getpid()) \(st.st_dev) \(st.st_ino) \(owned.st_dev) \(owned.st_ino)\n",stderr)
      fputs("READY\n",stderr);fflush(stderr)
      var ready=pollfd(fd:fd,events:Int16(POLLIN),revents:0)
      let parentPID=getppid()
      while getppid()==parentPID {
        let n=poll(&ready,1,1000)
        if n<0 && errno==EINTR{continue}
        if n<0{return 5}
        if n>0{break}
      }
      guard getppid()==parentPID,ready.revents&Int16(POLLIN) != 0 else{return 5}
      let accepted=accept(fd,nil,nil);guard accepted>=0 else{return 5}
      defer {close(accepted)}
      var deadline=timeval(tv_sec:5,tv_usec:0);setsockopt(accepted,SOL_SOCKET,SO_RCVTIMEO,&deadline,socklen_t(MemoryLayout<timeval>.size))
      guard verify(accepted,req) else{fputs("PEER_DENIED\n",stderr);return 6}
      var token:UInt8=0
      guard read(accepted,&token,1)==1,token==77 else{return 7}
      var reply:UInt8=88
      guard write(accepted,&reply,1)==1 else{return 8}
      fputs("PEER_VERIFIED\n",stderr);fflush(stderr)
      return relay(accepted)
    }
    let result=serve() // defers ran, including exact owned cleanup
    close(fd)
    fatal(result)
} else {
    guard withAddr({connect(fd,$0,addrSize)})==0 else{fatal(4)}
    var deadline=timeval(tv_sec:5,tv_usec:0);setsockopt(fd,SOL_SOCKET,SO_RCVTIMEO,&deadline,socklen_t(MemoryLayout<timeval>.size))
    guard verify(fd,req) else{fputs("PEER_DENIED\n",stderr);fatal(6)}
    var token:UInt8=77
    guard write(fd,&token,1)==1 else{fatal(8)}
    var reply:UInt8=0
    guard read(fd,&reply,1)==1,reply==88 else{fatal(7)}
    fputs("PEER_VERIFIED\n",stderr);fflush(stderr);fatal(relay(fd))
}

}}
