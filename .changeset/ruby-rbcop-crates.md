---
'@scalar/ruby-fmt': patch
---

The artifact is rebuilt with serde_json 1.0.157 and url 2.5.9 (from 1.0.151 and 2.5.8), which fix RUSTSEC-2026-0649, RUSTSEC-2026-0650, RUSTSEC-2026-0659 and RUSTSEC-2026-0592. rbcop is unchanged, and `test/rubocop-conformance.test.ts` still finds byte-identical output to RuboCop 1.92.2 at every print width.
