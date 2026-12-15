// The Swift half of @scalar/swift-fmt: SwiftFormat's stdin path, exposed to
// JavaScript as a WASI reactor export.
//
// Why a wrapper at all, when the reference tool is a CLI we could have compiled
// whole: `swiftformat` reads files, standard input and its configuration on
// Dispatch queues, and the WASI SDK ships no libdispatch, so the CLI cannot be
// built for wasm as it is. ../../swiftformat-wasi.patch gates that code out and
// adds `formatSourceLikeStdin`, which runs the steps `swiftformat stdin` runs
// for a source handed to it: parse the arguments, read any `--config` file,
// build the options and apply the rules. This file only moves the source, the
// arguments and the result across the preopened `/work` directory.
//
// The behaviour left out is configuration discovery: the tool looks for
// `.swiftformat` and `.swift-version` files above each file it formats, and on
// standard input it looks for none unless `--stdin-path` is given. There is no
// file system here to search, so the host passes the configuration in, as
// arguments or as the text of a `--config` file.
//
// A reactor rather than a command module: the module is instantiated once and
// `run` is called per format, rather than rebuilding the memory image every
// call.
//
// This lives here rather than in main.swift on purpose - see the note there.
// Under the reactor model main.swift's top-level code never runs, so anything
// declared at file scope in *that* file is never initialised.

import Foundation
import SwiftFormat

/// Paths in the preopened `/work` directory, which the host writes before each
/// call and reads after. They are fixed because a reactor export takes no
/// arguments, and passing pointers into linear memory would buy nothing here -
/// the shim's in-memory filesystem never touches disk either way.
private let workDirectory = "/work"
private let inputPath = "/work/input.swift"
private let outputPath = "/work/output.swift"
private let argumentsPath = "/work/arguments.json"

/// Status codes `run` returns. The host maps these to error messages, so the
/// distinctions exist to make a failure diagnosable rather than to be exhaustive.
private let statusOK: Int32 = 0
private let statusUnreadableInput: Int32 = 1
private let statusInvalidArguments: Int32 = 2
private let statusFormatFailed: Int32 = 3
private let statusUnwritableOutput: Int32 = 4

/// Writes a message where the host can read it, on the shim's captured stderr.
///
/// The trailing newline matters: the host reads stderr through a line-buffered
/// stream, so a message without one is held in the buffer and never arrives.
private func emit(_ message: String) {
  FileHandle.standardError.write(Data("\(message)\n".utf8))
}

/// Words an error the way the tool does when it prints one: its description,
/// ending in a full stop.
private func describe(_ error: Error) -> String {
  var message = error is FormatError ? "\(error)" : error.localizedDescription
  if !".?!".contains(message.last ?? " ") {
    message += "."
  }
  return message
}

/// Formats `/work/input.swift` into `/work/output.swift`, with the command-line
/// arguments in `/work/arguments.json`.
///
/// Exported to JavaScript. Every failure returns a status rather than trapping,
/// because a trap would poison the shared instance for every later call.
@_cdecl("run")
public func run() -> Int32 {
  // SwiftFormat reports warnings (an `--exclude` in a config file that matches
  // nothing, say) through this hook, and its default traps. The tool prints
  // them and carries on; a format call has nowhere to print them, so it carries
  // on without them. Errors still arrive as thrown errors below.
  CLI.print = { _, _ in }

  guard let sourceData = FileManager.default.contents(atPath: inputPath),
    let source = String(data: sourceData, encoding: .utf8)
  else {
    emit("unable to read the source that was handed to the module")
    return statusUnreadableInput
  }

  var arguments: [String] = []
  if let argumentsData = FileManager.default.contents(atPath: argumentsPath), !argumentsData.isEmpty {
    do {
      arguments = try JSONDecoder().decode([String].self, from: argumentsData)
    } catch {
      emit("invalid arguments: \(error)")
      return statusInvalidArguments
    }
  }

  let formatted: String
  do {
    formatted = try formatSourceLikeStdin(source, arguments: arguments, in: workDirectory)
  } catch {
    emit(describe(error))
    return statusFormatFailed
  }

  guard FileManager.default.createFile(atPath: outputPath, contents: Data(formatted.utf8)) else {
    emit("unable to write the formatted result")
    return statusUnwritableOutput
  }

  return statusOK
}
