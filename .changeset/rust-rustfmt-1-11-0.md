---
'@scalar/rust-fmt': minor
---

The bundled rustfmt moves from 1.10.0, which ships with stable Rust 1.99.1, to 1.11.0 (`20ddd0171`), which ships with stable Rust 1.100.1. **This can change output**, so a consumer comparing against a native `rustfmt` in CI should move to stable 1.100.1. `test/native-conformance.test.ts` asserts byte-identical output against `rustfmt 1.11.0-stable (20ddd01716 2026-11-25)` and passes. So does every one of the 376 files under rustfmt's own `tests/source`: 367 byte-identical, and 9 refused by both.
