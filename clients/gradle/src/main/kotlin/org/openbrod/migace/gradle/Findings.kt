package org.openbrod.migace.gradle

import java.io.ByteArrayOutputStream
import java.io.File
import java.io.OutputStream

/**
 * The findings in the output of a command. The command names a file relative to the project folder of MIG-Ace:
 * `migrations/x.migql.yaml:4:5: error: …`. A build shows it with the whole path, which an IDE opens.
 */
object Findings {

    /** What may stand before a finding, the file, and the place with the level, which stay as they are. */
    private val FINDING = Regex("""^(\s*(?:✗ )?)([^\s:][^:]*\.[A-Za-z]+)(:\d+(?::\d+)?: (?:error|warning): .*)$""", RegexOption.DOT_MATCHES_ALL)

    /** A line of output, with the whole path of the file if the line is a finding. */
    fun withPath(line: String, projectDir: File): String {
        val found = FINDING.matchEntire(line) ?: return line
        val (before, file, rest) = found.destructured
        return if (File(file).isAbsolute) line else before + File(projectDir, file).absolutePath + rest
    }

    /** A stream that passes every whole line on as it comes, with the paths of its findings. */
    fun stream(target: OutputStream, projectDir: File): OutputStream = object : OutputStream() {
        private val line = ByteArrayOutputStream()

        override fun write(byte: Int) {
            line.write(byte)
            if (byte == '\n'.code) {
                pass()
            }
        }

        override fun flush() = target.flush()

        override fun close() {
            pass()
            target.flush()
        }

        private fun pass() {
            val text = line.toString(Charsets.UTF_8.name())
            line.reset()
            val end = text.takeLastWhile { it == '\n' || it == '\r' }
            target.write((withPath(text.dropLast(end.length), projectDir) + end).toByteArray(Charsets.UTF_8))
            target.flush()
        }
    }
}
