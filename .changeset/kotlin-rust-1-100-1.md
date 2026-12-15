---
'@scalar/kotlin-fmt': patch
---

Rebuilt on Rust 1.100.1 (from 1.99.1), the toolchain the repo's Rust artifacts now share. ktrs and ktfmt 0.65 are unchanged, and `test/native-conformance.test.ts` still asserts byte-identical output against ktfmt 0.65.
