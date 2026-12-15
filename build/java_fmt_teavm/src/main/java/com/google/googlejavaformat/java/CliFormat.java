package com.google.googlejavaformat.java;

import com.google.common.collect.ImmutableList;
import com.google.common.collect.Range;

/**
 * The call the google-java-format CLI makes for each file, reachable from the
 * wasm entry point.
 *
 * Since 2.0.0, FormatFileCallable formats a file through a package-private
 * Formatter.formatSource overload that runs the import fixes and string reflow
 * inside the same pass as the cleanups. Nothing public reaches it with each
 * step chosen separately - formatSourceAndFixImports turns all three on - so
 * this class sits in google-java-format's own package to make that one call
 * and nothing else. It is part of the wasm builds, not of google-java-format;
 * build/java_fmt (GraalVM) compiles this same file next to its own entry point.
 */
public final class CliFormat {
  /** Formats the whole of {@code source}, as FormatFileCallable does when no line or offset range is given. */
  public static String format(
      Formatter formatter,
      String source,
      boolean removeUnusedImports,
      boolean sortImports,
      boolean reflowLongStrings)
      throws FormatterException {
    return formatter.formatSource(
        source,
        ImmutableList.of(Range.closedOpen(0, source.length())),
        removeUnusedImports,
        sortImports,
        reflowLongStrings);
  }

  private CliFormat() {}
}
