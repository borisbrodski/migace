package org.openbrod.migace.gradle

import java.io.File
import java.io.OutputStream
import org.gradle.api.DefaultTask
import org.gradle.api.GradleException
import org.gradle.api.file.ConfigurableFileCollection
import org.gradle.api.file.DirectoryProperty
import org.gradle.api.provider.Property
import org.gradle.api.tasks.CacheableTask
import org.gradle.api.tasks.IgnoreEmptyDirectories
import org.gradle.api.tasks.Input
import org.gradle.api.tasks.InputFiles
import org.gradle.api.tasks.Internal
import org.gradle.api.tasks.Optional
import org.gradle.api.tasks.OutputDirectory
import org.gradle.api.tasks.PathSensitive
import org.gradle.api.tasks.PathSensitivity
import org.gradle.api.tasks.TaskAction
import org.gradle.api.tasks.options.Option
import org.gradle.work.DisableCachingByDefault

/** The base of the tasks that run one command of mig in the project folder of MIG-Ace. Each kind of task has its own action. */
@DisableCachingByDefault(because = "The command reads and writes the project folder, and its result is not a file of the build.")
abstract class MigTask : DefaultTask() {

    @get:Internal
    abstract val tool: Property<MigAceToolService>

    @get:Internal
    abstract val projectDir: DirectoryProperty

    /** The command of mig, such as `test`. */
    @get:Input
    abstract val command: Property<String>

    /** The arguments of the command in one text, as for the task `run`: `--args="1.3.0 --dry-run"`. */
    @get:Input
    @get:Optional
    @get:Option(option = "args", description = "The arguments of the command, in one text.")
    abstract val args: Property<String>

    /** Runs the command with its arguments. Its output is shown as it comes, with the whole paths of its findings. */
    protected fun run(more: List<String>, shown: OutputStream) {
        val folder = projectDir.get().asFile
        if (!folder.isDirectory) {
            throw GradleException("The project folder of MIG-Ace, $folder, does not exist. Create it with a file migace.yaml, or name another folder with migace { projectDir = … }.")
        }
        val output = Findings.stream(shown, folder)
        val errors = Findings.stream(System.err, folder)
        val code = try {
            tool.get().run(command.get(), more + Arguments.split(args.orNull), folder, output, errors)
        } finally {
            output.close()
            errors.close()
        }
        if (code != 0) {
            throw GradleException("mig ${command.get()} failed with exit code $code.")
        }
    }
}

/** A command that is run as it is, every time it is asked for: `mig baseline`, `mig release`, `mig config`. */
@DisableCachingByDefault(because = "The command writes into the project folder, or only shows something.")
abstract class MigCommand : MigTask() {

    @TaskAction
    fun runCommand() {
        run(emptyList(), System.out)
    }
}

/** What decides the result of a command that only reads the project folder: its files, without what a build writes, and the tool. */
@DisableCachingByDefault(because = "A base of the tasks that can be cached.")
abstract class MigProvingTask : MigTask() {

    @get:InputFiles
    @get:PathSensitive(PathSensitivity.RELATIVE)
    @get:IgnoreEmptyDirectories
    abstract val sources: ConfigurableFileCollection

    /** The version of MIG-Ace, and what is installed in place of it. */
    @get:Input
    abstract val toolVersion: Property<String>
}

/** `mig compile`: writes the migration script and its fingerprint file into the build folder. */
@CacheableTask
abstract class MigCompile : MigProvingTask() {

    @get:OutputDirectory
    abstract val outputDir: DirectoryProperty

    @TaskAction
    fun compile() {
        val folder = outputDir.get().asFile
        // What an earlier run wrote is no part of this result.
        folder.listFiles()?.forEach { it.deleteRecursively() }
        run(listOf("--output", File(folder, SCRIPT).path), System.out)
    }

    companion object {
        const val SCRIPT = "migration-script-pg.sql"
    }
}

/**
 * `mig test`: the proof. Its report and the script that it proved are kept in the build folder, so that a build
 * without a change does not prove again.
 */
@CacheableTask
abstract class MigTest : MigProvingTask() {

    @get:OutputDirectory
    abstract val outputDir: DirectoryProperty

    @TaskAction
    fun test() {
        val folder = outputDir.get().asFile
        folder.listFiles()?.forEach { it.deleteRecursively() }
        folder.mkdirs()
        File(folder, REPORT).outputStream().use { kept ->
            run(listOf("--output", File(folder, MigCompile.SCRIPT).path), object : OutputStream() {
                override fun write(byte: Int) {
                    System.out.write(byte)
                    kept.write(byte)
                }

                override fun flush() = System.out.flush()
            })
        }
    }

    companion object {
        const val REPORT = "report.txt"
    }
}

/** `mig make`: writes snippets into the project folder. A build cannot answer its questions, so it runs with `--batch` unless a console is there. */
@DisableCachingByDefault(because = "The command writes into the project folder.")
abstract class MigMake : MigTask() {

    @TaskAction
    fun make() {
        run(argumentsFor(System.console()), System.out)
    }

    companion object {
        /** Without a console nobody can answer: the command then writes a `todo` in place of each question. */
        fun argumentsFor(console: Any?): List<String> = if (console == null) listOf("--batch") else emptyList()
    }
}
