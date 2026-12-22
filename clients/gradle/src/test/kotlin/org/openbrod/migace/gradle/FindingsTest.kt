package org.openbrod.migace.gradle

import java.io.ByteArrayOutputStream
import java.io.File
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

/** M9.3-AC-04: a finding has a path that an IDE opens. */
class FindingsTest {

    private val project = File("/work/shop/src/main/migace")
    private fun path(relative: String) = File(project, relative).absolutePath

    @Test
    fun `a finding of a snippet gets the whole path of its file`() {
        assertEquals("${path("migrations/20260302-0900-a.migql.yaml")}:4:5: error: a todo is left: Choose a value",
            Findings.withPath("migrations/20260302-0900-a.migql.yaml:4:5: error: a todo is left: Choose a value", project))
        assertEquals("${path("schema/20-views.sql")}:2:1: warning: the view v goes for a time",
            Findings.withPath("schema/20-views.sql:2:1: warning: the view v goes for a time", project))
    }

    @Test
    fun `a finding with a line and no column gets it too`() {
        assertEquals("${path("schema/20-views.sql")}:1: error: PostgreSQL refused this statement: column \"amount\" does not exist",
            Findings.withPath("schema/20-views.sql:1: error: PostgreSQL refused this statement: column \"amount\" does not exist", project))
    }

    @Test
    fun `a finding inside the report of the proof keeps what stands before it`() {
        assertEquals("  ✗ ${path("schema/140-broken.sql")}:1: error: PostgreSQL refused this statement",
            Findings.withPath("  ✗ schema/140-broken.sql:1: error: PostgreSQL refused this statement", project))
    }

    @Test
    fun `every other line stays as it is`() {
        for (line in listOf(
            "wrote build/migace/migration-script-pg.sql",
            "  10 snippets, 22 parts, 5 replaceable objects",
            "1.0.0      migrated: 10 snippets, 22 parts                  ok",
            "warning: production runs PostgreSQL 16; MIG-Ace proves on PostgreSQL 18.7 (PGlite 0.5.17)",
            "mig compile: migace.yaml:1: the folder db/migrations/ of the setting migrations does not exist.",
            // A finding of a project at a git revision names no file of the working tree.
            "1.2.0:migrations/20260518-1000-order-status.migql.yaml:32:5: error: a todo is left",
            "",
        )) {
            assertEquals(line, Findings.withPath(line, project))
        }
    }

    @Test
    fun `a path that is whole already stays as it is`() {
        val whole = "${path("migrations/a.migql.yaml")}:4:5: error: a todo is left"

        assertEquals(whole, Findings.withPath(whole, project))
    }

    @Test
    fun `the output of a command is passed on line by line as it comes, with the paths of its findings`() {
        val shown = ByteArrayOutputStream()
        val stream = Findings.stream(shown, project)

        stream.write("wrote build/x.sql\nmigrations/a.migql.yaml:4:5: err".toByteArray())
        assertEquals("wrote build/x.sql\n", shown.toString("UTF-8"))
        stream.write("or: a todo is left: Größe\r\nlast line without an end".toByteArray())
        stream.close()

        assertEquals("wrote build/x.sql\n${path("migrations/a.migql.yaml")}:4:5: error: a todo is left: Größe\r\nlast line without an end", shown.toString("UTF-8"))
    }

    @Test
    fun `a flush reaches the output behind, and a line that is not whole yet waits for its end`() {
        var flushed = 0
        val behind = object : java.io.ByteArrayOutputStream() {
            override fun flush() {
                flushed++
            }
        }
        val stream = Findings.stream(behind, File("/work/shop"))

        stream.write("migrations/a.migql.yaml:3:5: err".toByteArray())
        stream.flush()

        assertEquals(1, flushed)
        assertEquals("", behind.toString())
    }
}
