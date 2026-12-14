package javafmt;

import com.google.googlejavaformat.java.CliFormat;
import com.google.googlejavaformat.java.Formatter;
import com.google.googlejavaformat.java.JavaFormatterOptions;
import org.teavm.jso.JSExport;

/**
 * The wasm module's entry point: exports one function that formats a source
 * string with google-java-format.
 *
 * Unlike the GraalVM Web Image build, TeaVM implements {@code @JSExport}, so the
 * function is a real module export rather than something parked on globalThis by
 * a bootstrap.
 *
 * Results are prefixed with a status character rather than thrown. A Java
 * exception crossing the boundary reaches JavaScript as a proxy object, not an
 * Error - it has no message property - so the JavaScript side could not report
 * what went wrong.
 */
public final class JavaFmt {
  private static final char OK = 'O';
  private static final char ERROR = 'E';

  /**
   * Formats one file the way the google-java-format CLI does.
   *
   * {@code options} is "style|sortImports|removeUnusedImports|reflowLongStrings"
   * - a delimited string rather than an object because reading typed fields back
   * out of one costs more code on this side than parsing four values.
   *
   * This is the call FormatFileCallable makes, because the reference this
   * package claims to be is the tool, not the Formatter class. Since 2.0.0 the
   * import fixes and string reflow run inside that one formatSource, behind the
   * cleanups the CLI enables by default, so chaining them by hand would not be
   * the same pipeline. The options are the builder's defaults, which are the
   * CLI's when no flag is given: Javadoc formatting, modifier reordering and
   * cleanups all on.
   */
  @JSExport
  public static String format(String source, String options) {
    try {
      String[] parts = options.split("\\|", -1);
      JavaFormatterOptions.Style style =
          parts[0].equals("aosp")
              ? JavaFormatterOptions.Style.AOSP
              : JavaFormatterOptions.Style.GOOGLE;

      Formatter formatter = new Formatter(JavaFormatterOptions.builder().style(style).build());
      String output =
          CliFormat.format(
              formatter, source, parts[2].equals("1"), parts[1].equals("1"), parts[3].equals("1"));
      return OK + output;
    } catch (Throwable t) {
      String message = t.getMessage();
      return ERROR + (message == null ? t.toString() : message);
    }
  }

  public static void main(String[] args) {
  }

  private JavaFmt() {
  }
}
