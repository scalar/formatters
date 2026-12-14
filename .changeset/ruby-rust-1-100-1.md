---
'@scalar/ruby-fmt': patch
---

Rebuilt on Rust 1.100.1 (from 1.99.1), linked against wasi-sdk 34's libc (from 25), which is the one Rust 1.100 builds its standard library against. With the old libc the module hung on its first format. rbcop and RuboCop 1.92.2 are unchanged, and `test/rubocop-conformance.test.ts` still finds byte-identical output against a native RuboCop 1.92.2.
