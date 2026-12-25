package org.openbrod.migace.gradle

import java.io.File
import org.gradle.api.Project
import org.gradle.api.tasks.TaskProvider
import org.gradle.testfixtures.ProjectBuilder
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir

/** What the plugin adds to a project, without running a build. */
class PluginTest {

    @TempDir
    lateinit var temporary: File

    /** The folder of the test, as Gradle names it: without a link and without a short name in it. */
    private val folder: File by lazy { temporary.canonicalFile }

    private fun project(vararg plugins: String): Project = ProjectBuilder.builder().withProjectDir(folder).build().also { project ->
        plugins.forEach { project.pluginManager.apply(it) }
        project.pluginManager.apply("org.openbrod.migace")
    }

    private fun Project.mig(name: String) = tasks.named(name, MigTask::class.java).get()

    /** M9.3-AC-01 */
    @Test
    fun `the plugin adds one task for every command, in the group migace, each with what it does`() {
        val project = project()

        val tasks = project.tasks.withType(MigTask::class.java).associate { it.name to it.command.get() }

        assertEquals(mapOf("migCompile" to "compile", "migTest" to "test", "migMake" to "make", "migBaseline" to "baseline", "migRelease" to "release", "migConfig" to "config"), tasks)
        assertTrue(project.tasks.withType(MigTask::class.java).toList().all { it.group == "migace" && it.description!!.isNotEmpty() })
    }

    /** M9.6-AC-13 */
    @Test
    fun `the plugin adds two tasks that pack the runner with the script of the project, as a zip and as a tar in build-distributions`() {
        val project = project()
        val maven = MigAcePlugin.VERSION.replace("-dev", "-SNAPSHOT")

        val zip = project.tasks.named("migRunnerZip", org.gradle.api.tasks.bundling.Zip::class.java).get()
        val tar = project.tasks.named("migRunnerTar", org.gradle.api.tasks.bundling.Tar::class.java).get()

        assertEquals(File(folder, "build/distributions/${project.name}-migace-runner.zip"), zip.archiveFile.get().asFile)
        assertEquals(File(folder, "build/distributions/${project.name}-migace-runner.tar.gz"), tar.archiveFile.get().asFile)
        assertEquals(org.gradle.api.tasks.bundling.Compression.GZIP, tar.compression)
        assertTrue(listOf(zip, tar).all { it.group == "migace" && it.description!!.contains("for a host") && !it.isPreserveFileTimestamps && it.isReproducibleFileOrder })
        // The script is the proven one: the archive waits for the proof.
        assertTrue(zip.taskDependencies.getDependencies(zip).any { it.name == "migTest" })
        // The download comes by the coordinates of the runner, in the version of the plugin, and brings nothing with it.
        val download = project.configurations.getByName("migaceRunnerDownload")
        val dependency = download.incoming.dependencies.single() as org.gradle.api.artifacts.ModuleDependency
        assertEquals("org.openbrod.migace:migace-runner:$maven", "${dependency.group}:${dependency.name}:${dependency.version}")
        assertEquals(listOf("download" to "zip"), dependency.artifacts.map { it.classifier to it.extension })
        assertFalse(download.isTransitive || download.isCanBeConsumed)
    }

    /** M9.6-AC-13 */
    @Test
    fun `only the start script of the download may be run, whatever unpacked the download on the way`() {
        assertEquals("rwxr-xr-x", MigAcePlugin.rightsOf("migace-runner-0.1.0/bin/migace-runner"))
        assertEquals("rw-r--r--", MigAcePlugin.rightsOf("migace-runner-0.1.0/bin/migace-runner.bat"))
        assertEquals("rw-r--r--", MigAcePlugin.rightsOf("migace-runner-0.1.0/lib/migace-runner.jar"))
        assertEquals("rw-r--r--", MigAcePlugin.rightsOf("migace-runner-0.1.0/migration-script-pg.sql"))
    }

    /** M9.3-AC-03, choice 3 */
    @Test
    fun `the project folder of MIG-Ace is src-main-migace, and a build can name another one`() {
        val project = project()
        val extension = project.extensions.getByType(MigAceExtension::class.java)

        assertEquals(File(folder, "src/main/migace"), extension.projectDir.get().asFile)
        assertEquals(File(folder, "src/main/migace"), project.mig("migTest").projectDir.get().asFile)

        extension.projectDir.set(File(folder, "database"))
        assertEquals(File(folder, "database"), project.mig("migCompile").projectDir.get().asFile)
    }

    @Test
    fun `the settings of the tool have their defaults - the Node of the computer, npm, and the package of the version of the plugin`() {
        val extension = project().extensions.getByType(MigAceExtension::class.java)

        assertFalse(extension.downloadNode.get())
        assertEquals("npm", extension.packageManager.get())
        assertFalse(extension.nodeHome.isPresent || extension.registry.isPresent || extension.toolPackage.isPresent || extension.nodeVersion.isPresent)
        assertTrue(Regex("""\d+\.\d+\.\d+(-dev)?""").matches(MigAcePlugin.VERSION), MigAcePlugin.VERSION)
    }

    /** M9.3-AC-06, M9.3-AC-14, M9.3-AC-16, M9.3-AC-18 */
    @Test
    fun `the tool of the build gets the settings of the build - its folder in the root project, and what migace names`() {
        val project = project()
        val service = { project.gradle.sharedServices.registrations.getByName("migaceTool").service.get() as MigAceToolService }
        val extension = project.extensions.getByType(MigAceExtension::class.java)

        extension.nodeHome.set(File(folder, "node"))
        extension.downloadNode.set(true)
        extension.nodeVersion.set("22.3.0")
        extension.nodeDistUrl.set("https://mirror.example/node")
        extension.nodeChecksum.set("ab".repeat(32))
        extension.registry.set("https://registry.example/")
        extension.packageManager.set("pnpm")
        extension.pnpmVersion.set("11.0.0")
        extension.toolPackage.set("migace@next")

        assertEquals(ToolSettings(
            toolDir = File(folder, "build/migace/tool"), version = MigAcePlugin.VERSION, toolPackage = "migace@next", registry = "https://registry.example/",
            nodeHome = File(folder, "node"), downloadNode = true, nodeVersion = "22.3.0", nodeDistUrl = "https://mirror.example/node", nodeChecksum = "ab".repeat(32),
            packageManager = "pnpm", pnpmVersion = "11.0.0", offline = false, gradleUserHome = project.gradle.gradleUserHomeDir,
            path = System.getenv("PATH") ?: System.getenv("Path") ?: "", osName = System.getProperty("os.name"), osArch = System.getProperty("os.arch"),
        ), service().settings())
    }

    /** M9.3-AC-06 */
    @Test
    fun `in a build of several projects the tool is installed once, into the build folder of the root project`() {
        val root = ProjectBuilder.builder().withProjectDir(folder).build()
        val shop = ProjectBuilder.builder().withParent(root).withName("shop").withProjectDir(File(folder, "shop").apply { mkdirs() }).build()
        val stock = ProjectBuilder.builder().withParent(root).withName("stock").withProjectDir(File(folder, "stock").apply { mkdirs() }).build()
        shop.pluginManager.apply("org.openbrod.migace")
        stock.pluginManager.apply("org.openbrod.migace")

        val tools = listOf(shop, stock).map { it.tasks.named("migTest", MigTask::class.java).get().tool.get() }

        assertTrue(tools[0] === tools[1])
        assertEquals(File(folder, "build/migace/tool"), tools[0].settings().toolDir)
        assertEquals(File(folder, "shop/src/main/migace"), shop.tasks.named("migTest", MigTask::class.java).get().projectDir.get().asFile)
    }

    /** M9.3-AC-18 */
    @Test
    fun `the offline mode of Gradle reaches the tool`() {
        val project = ProjectBuilder.builder().withProjectDir(folder).build()
        project.gradle.startParameter.isOffline = true
        project.pluginManager.apply("org.openbrod.migace")

        assertTrue((project.gradle.sharedServices.registrations.getByName("migaceTool").service.get() as MigAceToolService).settings().offline)
    }

    @Test
    fun `without a word of the build the tool has no Node named, npm, and nothing to download`() {
        val project = project()

        val settings = (project.gradle.sharedServices.registrations.getByName("migaceTool").service.get() as MigAceToolService).settings()

        assertEquals(listOf(null, null, null, null, null, null, null),
            listOf(settings.toolPackage, settings.registry, settings.nodeHome, settings.nodeVersion, settings.nodeDistUrl, settings.nodeChecksum, settings.pnpmVersion))
        assertEquals("npm" to false, settings.packageManager to settings.downloadNode)
    }

    /** M9.3-AC-06 */
    @Test
    fun `every task uses the one tool of the build`() {
        val project = project()
        val tool = project.gradle.sharedServices.registrations.getByName("migaceTool").service.get()

        for (task in project.tasks.withType(MigTask::class.java)) {
            assertTrue(task.tool.get() === tool, task.name)
        }
    }

    /** M9.3-AC-03 */
    @Test
    fun `what decides the result of migCompile and migTest is the project folder without what a build writes there, and the version of MIG-Ace`() {
        val project = project()
        for (name in listOf("migace.yaml", "migrations/a.migql.yaml", "schema/book.sql", "build/migace/migration-script-pg.sql")) {
            File(folder, "src/main/migace/$name").apply { parentFile.mkdirs(); writeText("") }
        }

        for (name in listOf("migCompile", "migTest")) {
            val task = project.tasks.named(name, MigProvingTask::class.java).get()
            assertEquals(listOf("migace.yaml", "migrations/a.migql.yaml", "schema/book.sql"),
                task.sources.files.map { it.relativeTo(File(folder, "src/main/migace")).invariantSeparatorsPath }.sorted(), name)
            assertEquals(MigAcePlugin.VERSION, task.toolVersion.get(), name)
        }
        assertEquals(File(folder, "build/migace/script"), project.tasks.named("migCompile", MigCompile::class.java).get().outputDir.get().asFile)
        assertEquals(File(folder, "build/migace/test"), project.tasks.named("migTest", MigTest::class.java).get().outputDir.get().asFile)

        project.extensions.getByType(MigAceExtension::class.java).toolPackage.set("migace@next")
        assertEquals("migace@next", project.tasks.named("migTest", MigProvingTask::class.java).get().toolVersion.get())
    }

    /** M9.3-AC-05 */
    @Test
    fun `the tasks that write into the project folder or only show something are never up to date`() {
        val project = project()

        for (name in listOf("migMake", "migBaseline", "migRelease", "migConfig")) {
            val task = project.mig(name) as org.gradle.api.internal.TaskInternal
            assertFalse(task.outputs.upToDateSpec.isSatisfiedBy(task), name)
        }
    }

    /** M9.3-AC-02 */
    @Test
    fun `check depends on migTest, also when the plugin that brings check is applied later`() {
        val first = project("base")
        assertTrue(dependencies(first.tasks.named("check")).contains("migTest"))

        val later = ProjectBuilder.builder().withProjectDir(File(folder, "later").apply { mkdirs() }).build()
        later.pluginManager.apply("org.openbrod.migace")
        later.pluginManager.apply("java")
        assertTrue(dependencies(later.tasks.named("check")).contains("migTest"))
    }

    /** M9.3-AC-02 */
    @Test
    fun `processResources takes the script from migCompile`() {
        val project = project("java")

        assertTrue(dependencies(project.tasks.named("processResources")).contains("migCompile"))
    }

    /** M9.3-AC-05 */
    @Test
    fun `no lifecycle task depends on the tasks that write into the project folder or only show something`() {
        val project = project("java")

        for (lifecycle in listOf("build", "check", "assemble")) {
            val needed = closure(project, project.tasks.named(lifecycle))
            assertEquals(emptyList<String>(), needed.filter { it in listOf("migMake", "migBaseline", "migRelease", "migConfig") }, lifecycle)
        }
    }

    private fun dependencies(task: TaskProvider<*>): Set<String> = task.get().taskDependencies.getDependencies(task.get()).map { it.name }.toSet()

    private fun closure(project: Project, task: TaskProvider<*>): Set<String> {
        val seen = mutableSetOf<String>()
        fun visit(name: String) {
            if (seen.add(name)) {
                project.tasks.getByName(name).let { each -> each.taskDependencies.getDependencies(each).forEach { visit(it.name) } }
            }
        }
        visit(task.name)
        return seen
    }
}
