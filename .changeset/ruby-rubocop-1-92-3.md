---
'@scalar/ruby-fmt': minor
---

Output now matches RuboCop 1.92.3 (from 1.92.2). Upstream rbcop still targets 1.92.2, so the build applies `build/rbcop_fmt/rbcop-rubocop-1.92.3.patch`, which ports every Layout change between the two releases, checked against RuboCop 1.92.3's spec examples for each Layout cop. `test/rubocop-conformance.test.ts` now pins RuboCop 1.92.3.

Formatted output changes wherever RuboCop 1.92.3's Layout cops changed. The changes that reach this package's defaults include:

- `Layout/AccessModifierIndentation` measures from the `class`/`module` keyword rather than its `end`.
- `Layout/DefEndAlignment` aligns `end` with the outermost of several def modifiers (`private memoize def x`).
- `Layout/EndAlignment` and `Layout/ElseAlignment` handle `&.` calls and every call's last argument.
- `Layout/EmptyLineAfterGuardClause` leaves `break if a; b` alone inside `begin ... end` as well. 1.92.2 flagged it and, with the guard last before `end`, gave up on the file, and this package rejected that file too. It now formats it.
- `Layout/EmptyLinesAroundAccessModifier`, `Layout/EmptyLinesAroundExceptionHandlingKeywords` and the `EmptyLinesAround*Body` cops change around blocks, endless methods and modifier-form access modifiers.
- `Layout/Multiline*BraceLayout` and `Layout/BlockEndNewline` move closing brackets differently around comments, heredocs and `\` continuations.
- `Layout/IndentationStyle` treats backtick strings and command heredocs as strings, and `Layout/InitialIndentation`, `Layout/ExtraSpacing`, `Layout/MultilineMethodCallIndentation` and `Layout/SpaceInsideArrayLiteralBrackets` change in edge cases.

Cops that a `rubocopConfig` has to turn on change too: `Layout/ClassStructure`, `Layout/HeredocArgumentClosingParenthesis` and `Layout/EmptyLinesAfterModuleInclusion` (a pending cop), and `Layout/FirstHashElementIndentation` under `Layout/HashAlignment`'s `separator` style.
