package org.openbrod.migace.gradle

/** The arguments of a command as a build gives them: one text behind `--args`, as for the task `run`. */
object Arguments {

    /** Splits the text at spaces. Single and double quotes keep an argument with spaces together. */
    fun split(text: String?): List<String> {
        val arguments = mutableListOf<String>()
        val current = StringBuilder()
        var quote: Char? = null
        var started = false
        for (char in text.orEmpty()) {
            when {
                quote != null -> if (char == quote) quote = null else current.append(char)
                char == '"' || char == '\'' -> { quote = char; started = true }
                char.isWhitespace() -> if (started) { arguments += current.toString(); current.setLength(0); started = false }
                else -> { current.append(char); started = true }
            }
        }
        if (started) {
            arguments += current.toString()
        }
        return arguments
    }
}
