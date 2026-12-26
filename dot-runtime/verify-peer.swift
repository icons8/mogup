// Native release gate prototype (macOS). Compile into the SIGNED app resources.
// Input is current parent pid and the fixed release-time designated requirement,
// never a caller-provided team, identifier, file path or secret.
// Signed parent must itself verify the launched editor before giving it IPC.
import Foundation
import Security
import Darwin
guard CommandLine.arguments.count == 3,
      let pid = Int32(CommandLine.arguments[1]), pid > 1,
      let reqText = CommandLine.arguments.last, reqText.count < 512
else { exit(2) }
var peer: SecCode?
let attributes = [kSecGuestAttributePid as String:NSNumber(value:pid)] as CFDictionary
guard SecCodeCopyGuestWithAttributes(nil,attributes,SecCSFlags(),&peer) == errSecSuccess,
      let peer = peer else { exit(3) }
var requirement: SecRequirement?
guard SecRequirementCreateWithString(reqText as CFString,SecCSFlags(),&requirement) == errSecSuccess,
      let requirement = requirement else { exit(4) }
let result = SecCodeCheckValidity(peer,SecCSFlags(rawValue:kSecCSStrictValidate),requirement)
exit(result == errSecSuccess ? 0 : 5)
