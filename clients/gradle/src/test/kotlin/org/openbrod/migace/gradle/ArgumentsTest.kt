package org.openbrod.migace.gradle

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

/** M9.3-AC-01: arguments are given with --args, as for the task run. */
class ArgumentsTest {

    @Test
    fun `the text of --args is split at spaces`() {
        assertEquals(listOf("--from", "1.0.0", "--dump", "out"), Arguments.split("--from 1.0.0   --dump out"))
        assertEquals(emptyList<String>(), Arguments.split(null))
        assertEquals(emptyList<String>(), Arguments.split("   "))
    }

    @Test
    fun `quotes keep an argument with spaces together, and are taken away`() {
        assertEquals(listOf("1.3.0", "--reason", "it must run first", "x"), Arguments.split("1.3.0 --reason \"it must run first\" x"))
        assertEquals(listOf("order status", "a'b"), Arguments.split("'order status' \"a'b\""))
        assertEquals(listOf("--name=order status"), Arguments.split("--name=\"order status\""))
        assertEquals(listOf(""), Arguments.split("\"\""))
    }
}
