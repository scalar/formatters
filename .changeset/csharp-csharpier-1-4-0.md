---
'@scalar/csharp-fmt': minor
---

The bundled CSharpier moves from 1.3.0 to 1.4.0. **This can change output**, so a consumer comparing against a native `csharpier` in CI should move to 1.4.0 too. `test/native-conformance.test.ts` asserts byte-identical output against a native `csharpier` 1.4.0 and passes. Over CSharpier 1.4.0's own test files and source, 588 files come out byte-identical or differ only by a UTF-8 BOM, with no real divergence.
