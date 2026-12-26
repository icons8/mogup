import Foundation
import CoreGraphics
import ImageIO

let args = CommandLine.arguments
guard args.count == 3,
      let source = CGImageSourceCreateWithURL(URL(fileURLWithPath: args[1]) as CFURL, nil),
      let art = CGImageSourceCreateImageAtIndex(source, 0, nil),
      art.width == art.height, art.width >= 1024, let space = art.colorSpace else {
    fatalError("Expected macOS Default PNG (1024 px or larger) and output .iconset directory")
}
let dir = URL(fileURLWithPath: args[2])
try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
for n in [128, 256, 512, 1024] {
    let ctx = CGContext(data: nil, width: n, height: n, bitsPerComponent: 8, bytesPerRow: 0,
                        space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    let rect = CGRect(x: 0, y: 0, width: n, height: n)
    ctx.interpolationQuality = .high
    // Cover the seam under the system mask without moving the original highlights.
    let bleed = max(2, Double(n) * 0.006)
    ctx.draw(art, in: rect.insetBy(dx: -bleed, dy: -bleed))
    ctx.draw(art, in: rect)
    let frame = ctx.makeImage()!
    func save(_ name: String) {
        let file = dir.appendingPathComponent(name)
        let out = CGImageDestinationCreateWithURL(file as CFURL, "public.png" as CFString, 1, nil)!
        CGImageDestinationAddImage(out, frame, nil)
        precondition(CGImageDestinationFinalize(out))
    }
    if n < 1024 { save("icon_\(n)x\(n).png") }
    if n > 128 { save("icon_\(n/2)x\(n/2)@2x.png") }
}
