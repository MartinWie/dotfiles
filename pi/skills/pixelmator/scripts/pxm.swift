#!/usr/bin/swift
import Foundation
import ImageIO

let usage = """
pxm inspect INPUT
pxm edit INPUT -o NEW_FILE [options]
  --crop X,Y,W,H     pixels from top left
  --denoise 0...100  --enhance  --remove-background  --super-resolution
  --exposure ±400    --contrast ±200   --temperature ±200
  --saturation ±100  --highlights ±100 --shadows ±100  --vibrance ±200
  --resize WxH or Wx (preserve aspect ratio with width only)
Inputs: PNG, JPEG, TIFF, HEIC, WebP. Outputs: PNG, JPEG, WebP.
"""
struct Failure: LocalizedError {
    let message: String
    init(_ message: String) { self.message = message }
    var errorDescription: String? { message }
}
let formats = ["png":"PNG", "jpg":"JPEG", "jpeg":"JPEG", "webp":"WebP"]
let limits = ["exposure":400, "contrast":200, "temperature":200, "saturation":100,
              "highlights":100, "shadows":100, "vibrance":200]
let fm = FileManager.default

func inspect(_ url: URL) throws -> [String:Any] {
    guard (try url.resourceValues(forKeys: [.isRegularFileKey])).isRegularFile == true,
          let src = CGImageSourceCreateWithURL(url as CFURL, nil),
          let kind = CGImageSourceGetType(src) as String?,
          ["public.png", "public.jpeg", "public.tiff", "public.heic", "org.webmproject.webp"].contains(kind),
          CGImageSourceGetCount(src) == 1,
          let info = CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [String:Any],
          let w = info["PixelWidth"] as? Int, let h = info["PixelHeight"] as? Int
    else { throw Failure("Expected a supported single image: \(url.path)") }
    return ["path":url.path, "type":kind, "width":w, "height":h, "orientation":info["Orientation"] ?? 1]
}

func edit(_ input: URL, _ options: ArraySlice<String>) throws -> [String:Any] {
    var args = options.makeIterator()
    var output: URL?
    var seen = Set<String>()
    var steps = [String:String]()
    func value() throws -> String {
        guard let v = args.next(), !v.isEmpty else { throw Failure("Missing option value") }
        return v
    }
    func number(_ s: String, _ range: ClosedRange<Int>) throws -> Int {
        guard let n = Int(s), range.contains(n) else { throw Failure("Expected \(range), got \(s)") }
        return n
    }
    while let flag = args.next() {
        guard seen.insert(flag).inserted else { throw Failure("Repeated option: \(flag)") }
        switch flag {
        case "-o": output = URL(fileURLWithPath: try value())
        case "--crop":
            let fields = try value().components(separatedBy: ",")
            guard fields.count == 4 else { throw Failure("Expected X,Y,W,H") }
            let bounds = try fields.enumerated().map { try number($1, ($0 < 2 ? 0 : 1)...32000) }
            steps[flag] = "crop docRef bounds {\(bounds.map(String.init).joined(separator: ","))} with delete mode"
        case "--resize":
            let fields = try value().components(separatedBy: "x")
            guard fields.count == 2 else { throw Failure("Expected WxH or Wx") }
            var resize = "resize image docRef width \(try number(fields[0], 1...32000))"
            if !fields[1].isEmpty { resize += " height \(try number(fields[1], 1...32000))" }
            steps[flag] = resize
        case "--denoise": steps[flag] = "denoise docRef intensity \(try number(value(), 0...100))"
        case "--enhance": steps[flag] = "enhance docRef"
        case "--remove-background": steps[flag] = "remove background docRef"
        case "--super-resolution": steps[flag] = "super resolution docRef"
        default:
            let key = String(flag.dropFirst(2))
            guard flag.hasPrefix("--"), let max = limits[key] else { throw Failure("Unknown option: \(flag)") }
            steps[flag] = "set \(key) of color adjustments of current layer of docRef to \(try number(value(), -max...max))"
        }
    }
    guard let output, let format = formats[output.pathExtension.lowercased()] else { throw Failure("Specify -o NEW.png, NEW.jpg or NEW.webp") }
    guard !fm.fileExists(atPath: output.path) else { throw Failure("Output already exists: \(output.path)") }
    guard format != "JPEG" || steps["--remove-background"] == nil else { throw Failure("Use PNG or WebP for transparency") }
    let ext = input.pathExtension.lowercased()
    guard formats[ext] != nil || ["heic","tif","tiff"].contains(ext) else { throw Failure("Unsupported input extension") }
    let token = UUID().uuidString
    let dir = output.deletingLastPathComponent().appendingPathComponent(".pxm-" + token)
    try fm.createDirectory(at: dir, withIntermediateDirectories: false, attributes: [.posixPermissions: 0o700])
    defer {
        do { try fm.removeItem(at: dir) }
        catch { FileHandle.standardError.write(Data("pxm: could not remove \(dir.path): \(error)\n".utf8)) }
    }
    let copy = dir.appendingPathComponent(token + "." + ext)
    let result = dir.appendingPathComponent("export." + output.pathExtension.lowercased())
    // Copy bytes, not a symlink. Never open the original in Pixelmator.
    _ = try inspect(input)
    try Data(contentsOf: input).write(to: copy, options: .withoutOverwriting)
    let order = ["--crop","--denoise","--enhance"] + limits.keys.sorted().map { "--" + $0 } + ["--remove-background","--super-resolution","--resize"]
    let commands = order.compactMap { steps[$0] }.joined(separator: "\n")
    // Only validated numbers and fixed vocabulary enter the script. Paths travel as argv.
    let script = """
    on run argv
        set srcFile to POSIX file (item 1 of argv)
        set targetFile to POSIX file (item 2 of argv)
        with timeout of 180 seconds
            tell application id "com.pixelmatorteam.pixelmator.x"
                set docRef to open srcFile
                try
                    \(commands)
                    export docRef to targetFile as \(format)
                on error msg number n
                    try
                        close docRef saving no
                    on error closeMsg
                        error (msg & "; could not close scratch document: " & closeMsg) number n
                    end try
                    error msg number n
                end try
                close docRef saving no
            end tell
        end timeout
    end run
    """
    let task = Process()
    task.executableURL = URL(fileURLWithPath: "/usr/bin/osascript")
    task.arguments = ["-e", script, copy.path, result.path]
    task.standardOutput = FileHandle.nullDevice
    try task.run()
    task.waitUntilExit()
    guard task.terminationStatus == 0 else { throw Failure("Pixelmator Pro failed; check Automation and app dialogs. If a temporary document remains open, its name starts with \(token)") }
    var info = try inspect(result)
    // Same-volume, atomic no-clobber publication, including dangling symlinks.
    guard link(result.path, output.path) == 0 else { throw POSIXError(POSIXErrorCode(rawValue: errno) ?? .EIO) }
    info["path"] = output.path
    return info
}

let args = Array(CommandLine.arguments.dropFirst())
if args.isEmpty || args == ["--help"] { print(usage); exit(0) }
do {
    guard args.count >= 2 else { throw Failure(usage) }
    let input = URL(fileURLWithPath: args[1])
    let info: [String:Any]
    switch args[0] {
    case "inspect" where args.count == 2: info = try inspect(input)
    case "edit": info = try edit(input, args.dropFirst(2))
    default: throw Failure(usage)
    }
    print(String(decoding: try JSONSerialization.data(withJSONObject: info, options: [.sortedKeys, .withoutEscapingSlashes]), as: UTF8.self))
} catch {
    FileHandle.standardError.write(Data("pxm: \(error.localizedDescription)\n".utf8))
    exit(1)
}
