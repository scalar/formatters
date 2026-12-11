---
'@scalar/csharp-fmt': patch
---

The .NET runtime compiled into the artifact moves from 10.0.15 to 10.0.16, the December 2026 servicing release, which fixes 23 CVEs. Most are in ASP.NET Core, NuGet or Windows-only code that the artifact does not contain, but two (CVE-2026-128145 and CVE-2026-136570) are in System.Text.Json, which it ships. CSharpier is still 1.3.0, and `test/native-conformance.test.ts` still finds byte-identical output on every sample.
