---
'@scalar/java-fmt': minor
---

The bundled google-java-format moves from 1.36.1 to 2.0.0, and `googleJavaFormatVersion` now reads `'2.0.0'`. **This changes output.** 2.0.0 adds cleanup passes that its CLI runs by default, such as removing redundant semicolons, and `format()` makes the CLI's own call, so it runs them too. A consumer comparing against the native jar in CI should move to 2.0.0 and run it on JDK 21. google-java-format formats with the JDK's own javac, and from JDK 23 javac reads `///` comments as Markdown doc comments, which changes their output. `test/native-conformance.test.ts` asserts byte-identical output against the stock 2.0.0 jar in both styles and passes. So does the 669-file corpus of Guava 33.6.0's and google-java-format's own sources: all 1338 comparisons are byte-identical.

The build also needed a new TeaVM patch. `TreeMap` views lost their upper bound after an iterator `remove()`, so `subMap(a, b).clear()` emptied the rest of the map. That made 2.0.0's semicolon cleanup delete the semicolons in every enum with a body.
