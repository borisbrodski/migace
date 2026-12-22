package org.openbrod.migace.gradle

import java.io.ByteArrayOutputStream
import java.io.File
import java.io.OutputStream
import java.io.PrintStream
import org.gradle.api.GradleException
import org.gradle.api.Project
import org.gradle.testfixtures.ProjectBuilder
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir

/** In place of the tool: it records what a task asks for, and answers as the test says. */
abstract class PlayedTool : MigAceToolService() {

    companion object {
        val calls = mutableListOf<String>()
        var says = ""
        var complains = ""
        var code = 0
    }

    override fun run(command: String, arguments: List<String>, projectDir: File, output: OutputStream, errors: OutputStream): Int {
        calls += "mig $command ${arguments.joinToString(" ")} in $projectDir".replace("  ", " ")
        output.write(says.toByteArray())
        errors.write(complains.toByteArray())
        return code
    }
}

/** What each task does with the command: its arguments, its output and its end. No build and no Node. */
class TaskTest {

    @TempDir
    lateinit var temporary: File

    /** The folder of the test, as Gradle names it: without a link and without a short name in it. */
    private val folder: File by lazy { temporary.canonicalFile }

    private lateinit var project: Project
    private lateinit var migrations: File

    @BeforeEach
    fun project() {
        PlayedTool.calls.clear()
        PlayedTool.says = ""
        PlayedTool.complains = ""
        PlayedTool.code = 0
        project = ProjectBuilder.builder().withProjectDir(folder).build()
        project.pluginManager.apply("org.openbrod.migace")
        val played = project.gradle.sharedServices.registerIfAbsent("played", PlayedTool::class.java) { }
        project.tasks.withType(MigTask::class.java).configureEach { it.tool.set(played) }
        migrations = File(folder, "src/main/migace").apply { mkdirs() }
    }

    private inline fun <reified T : MigTask> task(name: String): T = project.tasks.named(name, T::class.java).get()

    /** What a task shows, on the output and on the errors of the build. */
    private fun shown(action: () -> Unit): Pair<String, String> {
        val output = ByteArrayOutputStream()
        val errors = ByteArrayOutputStream()
        val before = System.out to System.err
        System.setOut(PrintStream(output, true))
        System.setErr(PrintStream(errors, true))
        try {
            action()
        } finally {
            System.setOut(before.first)
            System.setErr(before.second)
        }
        return output.toString() to errors.toString()
    }

    /** M9.3-AC-02 */
    @Test
    fun `migCompile lets the script be written into the build folder, where nothing of an earlier run is left`() {
        val old = File(folder, "build/migace/script/old.sql").apply { parentFile.mkdirs(); writeText("old") }

        task<MigCompile>("migCompile").compile()

        assertEquals(listOf("mig compile --output ${File(folder, "build/migace/script/migration-script-pg.sql")} in $migrations"), PlayedTool.calls)
        assertFalse(old.exists())
    }

    /** M9.3-AC-01 */
    @Test
    fun `the arguments of --args follow those of the task`() {
        val compile = task<MigCompile>("migCompile")
        compile.args.set("--color never")

        compile.compile()

        assertEquals("mig compile --output ${File(folder, "build/migace/script/migration-script-pg.sql")} --color never in $migrations", PlayedTool.calls.single())
    }

    /** M9.3-AC-03, M9.3-AC-04 */
    @Test
    fun `migTest shows the report as it comes and keeps it, with the script it proved, in the build folder`() {
        val old = File(folder, "build/migace/test/dumps/old.sql").apply { parentFile.mkdirs(); writeText("old") }
        PlayedTool.says = "migrations/a.migql.yaml:3:5: warning: slow\nProven with 1 baseline.\n"
        PlayedTool.complains = "schema/book.sql:7:1: error: broken\n"

        val (output, errors) = shown { task<MigTest>("migTest").test() }

        val report = "${File(migrations, "migrations/a.migql.yaml")}:3:5: warning: slow\nProven with 1 baseline.\n"
        assertEquals(report, output)
        assertEquals("${File(migrations, "schema/book.sql")}:7:1: error: broken\n", errors)
        assertEquals(report, File(folder, "build/migace/test/report.txt").readText())
        assertEquals(listOf("mig test --output ${File(folder, "build/migace/test/migration-script-pg.sql")} in $migrations"), PlayedTool.calls)
        assertFalse(old.exists())
    }

    /** M9.3-AC-04 */
    @Test
    fun `a command that fails fails its task with the exit code, after its output was shown and kept`() {
        PlayedTool.says = "Not proven.\n"
        PlayedTool.code = 2

        var failure: GradleException? = null
        val (output) = shown { failure = assertThrows(GradleException::class.java) { task<MigTest>("migTest").test() } }

        assertEquals("mig test failed with exit code 2.", failure!!.message)
        assertEquals("Not proven.\n", output)
        assertEquals("Not proven.\n", File(folder, "build/migace/test/report.txt").readText())
    }

    /** M9.3-AC-04 */
    @Test
    fun `a last line without its end is shown too, on the output and on the errors`() {
        PlayedTool.says = "MIG-Ace proves on PostgreSQL"
        PlayedTool.complains = "schema/book.sql:7:1: error: broken"

        val (output, errors) = shown { task<MigCommand>("migConfig").runCommand() }

        assertEquals("MIG-Ace proves on PostgreSQL", output)
        assertEquals("${File(migrations, "schema/book.sql")}:7:1: error: broken", errors)
    }

    /** M9.3-AC-08 */
    @Test
    fun `a project folder that is not there is named, and no command runs`() {
        migrations.deleteRecursively()

        val failure = assertThrows(GradleException::class.java) { task<MigCommand>("migConfig").runCommand() }

        assertEquals("The project folder of MIG-Ace, $migrations, does not exist. Create it with a file migace.yaml, or name another folder with migace { projectDir = … }.", failure.message)
        assertEquals(emptyList<String>(), PlayedTool.calls)
    }

    /** M9.3-AC-01 */
    @Test
    fun `the other commands run as they are, with the arguments of --args, and show what they say`() {
        PlayedTool.says = "would write releases/1.3.0.yaml\n"
        val release = task<MigCommand>("migRelease")
        release.args.set("1.3.0 --dry-run")

        val (output) = shown { release.runCommand() }

        assertEquals(listOf("mig release 1.3.0 --dry-run in $migrations"), PlayedTool.calls)
        assertEquals("would write releases/1.3.0.yaml\n", output)
    }

    /** M9.3-AC-05 */
    @Test
    fun `migMake asks nothing in a build without a console, and asks in one that has a console`() {
        task<MigMake>("migMake").make()

        assertEquals(listOf("mig make --batch in $migrations"), PlayedTool.calls)
        assertEquals(listOf("--batch"), MigMake.argumentsFor(console = null))
        assertEquals(emptyList<String>(), MigMake.argumentsFor(console = Any()))
    }
}
