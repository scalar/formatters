// swift-tools-version: 6.0
import PackageDescription

// Wraps the SwiftFormat library in a WASI reactor module. SwiftFormat itself
// is cloned next to this file by build.sh, at the tag pinned there, and
// referenced by path so the build never resolves a floating version.
//
// The CommandLineTool target is deliberately not built: its file walking runs
// on Dispatch queues, which the WASI SDK does not provide. See
// Sources/swift_fmt/format.swift.
let package = Package(
  name: "swift_fmt",
  products: [
    .executable(name: "swift_fmt", targets: ["swift_fmt"])
  ],
  dependencies: [
    .package(path: "SwiftFormat")
  ],
  targets: [
    .executableTarget(
      name: "swift_fmt",
      dependencies: [
        .product(name: "SwiftFormat", package: "SwiftFormat")
      ],
      // Swift 6 mode refuses the write to SwiftFormat's `CLI.print`, a mutable
      // static it exposes as its output hook. A WASI module has one thread, and
      // the write happens before any formatting starts.
      swiftSettings: [.swiftLanguageMode(.v5)]
    )
  ]
)
