package org.openbrod.migace.gradle

import java.util.Properties
import org.gradle.api.Plugin
import org.gradle.api.Project
import org.gradle.api.plugins.JavaPlugin
import org.gradle.api.tasks.TaskProvider
import org.gradle.language.base.plugins.LifecycleBasePlugin
import org.gradle.language.jvm.tasks.ProcessResources

/**
 * The plugin `org.openbrod.migace`: the commands of mig as tasks of a build. `check` proves the migrations, and the
 * resources of the application carry the migration script and its fingerprint file in `META-INF/migace/`.
 */
class MigAcePlugin : Plugin<Project> {

    companion object {
        /** The version of MIG-Ace, which is the version of this plugin and of the npm package that it installs. */
        val VERSION: String by lazy {
            Properties().apply { MigAcePlugin::class.java.getResourceAsStream("plugin.properties")!!.use { load(it) } }.getProperty("version")
        }

        const val GROUP = "migace"

        /** Where the application expects the script and its fingerprint file. */
        const val RESOURCES = "META-INF/migace"
    }

    override fun apply(project: Project) {
        val extension = project.extensions.create("migace", MigAceExtension::class.java)
        extension.projectDir.convention(project.layout.projectDirectory.dir("src/main/migace"))
        extension.downloadNode.convention(false)
        extension.packageManager.convention("npm")

        val tool = project.gradle.sharedServices.registerIfAbsent("migaceTool", MigAceToolService::class.java) { spec ->
            spec.parameters.apply {
                toolDir.set(project.rootProject.layout.buildDirectory.dir("migace/tool"))
                version.set(VERSION)
                toolPackage.set(extension.toolPackage)
                registry.set(extension.registry)
                nodeHome.set(extension.nodeHome)
                downloadNode.set(extension.downloadNode)
                nodeVersion.set(extension.nodeVersion)
                nodeDistUrl.set(extension.nodeDistUrl)
                nodeChecksum.set(extension.nodeChecksum)
                packageManager.set(extension.packageManager)
                pnpmVersion.set(extension.pnpmVersion)
                offline.set(project.gradle.startParameter.isOffline)
                gradleUserHome.set(project.gradle.gradleUserHomeDir)
                path.set(project.providers.environmentVariable("PATH").orElse(project.providers.environmentVariable("Path")))
            }
        }

        fun <T : MigTask> register(name: String, command: String, type: Class<T>, description: String, configure: (T) -> Unit = {}): TaskProvider<T> =
            project.tasks.register(name, type) { task ->
                task.group = GROUP
                task.description = description
                task.command.set(command)
                task.projectDir.set(extension.projectDir)
                task.tool.set(tool)
                task.usesService(tool)
                configure(task)
            }

        fun proving(task: MigProvingTask) {
            // The files of the project folder, without what a command or a build writes there.
            task.sources.from(extension.projectDir.map { it.asFileTree.matching { files -> files.exclude("build/**") } })
            task.toolVersion.set(extension.toolPackage.orElse(VERSION))
        }

        val compile = register("migCompile", "compile", MigCompile::class.java, "Writes the migration script and its fingerprint file.") { task ->
            proving(task)
            task.outputDir.set(project.layout.buildDirectory.dir("migace/script"))
        }
        val test = register("migTest", "test", MigTest::class.java, "Proves the migrations: a baseline with data is migrated and compared with the expected schema.") { task ->
            proving(task)
            task.outputDir.set(project.layout.buildDirectory.dir("migace/test"))
        }
        // These write into the project folder, or only show something: they run when they are asked for, every time.
        register("migMake", "make", MigMake::class.java, "Writes the snippets for the difference to the expected schema.") { it.outputs.upToDateWhen { false } }
        register("migBaseline", "baseline", MigCommand::class.java, "Makes a baseline, or moves it to a later release. Give the name with --args.") { it.outputs.upToDateWhen { false } }
        register("migRelease", "release", MigCommand::class.java, "Writes the file of a release. Give the version with --args.") { it.outputs.upToDateWhen { false } }
        register("migConfig", "config", MigCommand::class.java, "Shows the settings of the project and where each comes from.") { it.outputs.upToDateWhen { false } }

        project.plugins.withType(LifecycleBasePlugin::class.java) {
            project.tasks.named(LifecycleBasePlugin.CHECK_TASK_NAME) { it.dependsOn(test) }
        }
        project.plugins.withType(JavaPlugin::class.java) {
            project.tasks.named(JavaPlugin.PROCESS_RESOURCES_TASK_NAME, ProcessResources::class.java) { resources ->
                // The script and its fingerprint file. The status query next to them is for the runner of a host: no application reads it.
                resources.from(compile.flatMap { it.outputDir }) {
                    it.into(RESOURCES)
                    it.exclude("*.status.sql")
                }
            }
        }
    }
}
