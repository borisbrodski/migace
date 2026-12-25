package org.openbrod.migace.gradle

import java.io.File
import java.util.zip.ZipFile
import org.gradle.testkit.runner.BuildResult
import org.gradle.testkit.runner.GradleRunner

/**
 * A small Java project that uses the plugin: one class, and a copy of the bookshop as its project folder of MIG-Ace.
 * The tests build it with Gradle TestKit, with the npm package that was built in the same run.
 */
class Shop(
    folder: File,
    private val gradleVersion: String,
    migace: String = "",
    projectFolder: String = "src/main/migace",
    /** With true, the build takes the plugin by its id and version from the Maven repository to which this build published it. */
    private val published: Boolean = false,
    /** Maven repositories of the project, as folders. */
    repositories: List<File> = emptyList(),
) {

    companion object {
        /** The root of the repository of MIG-Ace. */
        val REPOSITORY = File(System.getProperty("migace.repository"))

        /** The npm package of this run, `dist/migace-<version>.tgz`. */
        val PACKAGE: File = File(System.getProperty("migace.package")).also {
            check(it.isFile) { "The npm package $it is not built. Run \"npm run package\" first; \"npm run test:gradle\" does both." }
        }

        /** The oldest and the newest supported Gradle. */
        val GRADLE_VERSIONS: List<String> = System.getProperty("migace.gradle.versions").split(',')

        /** One Gradle user home for all tests: it keeps the Gradle distributions between them. */
        val TEST_KIT_DIR = File(System.getProperty("migace.testkit"))

        /** The Maven repository to which the build of the plugin published it, and the version it has there. */
        val PLUGIN_REPOSITORY = File(System.getProperty("migace.plugin.repository"))
        val PLUGIN_VERSION: String = System.getProperty("migace.plugin.version")

        /** The Maven repository to which the build of the Java runner published it, with the download of a host. */
        val RUNNER_REPOSITORY = File(System.getProperty("migace.runner.repository"))

        val WINDOWS = System.getProperty("os.name").lowercase().startsWith("windows")

        fun String.forKotlin() = replace("\\", "\\\\")
    }

    /** The folder of the project, as Gradle names it in its messages: without a link and without a short name in it. */
    val dir: File = folder.canonicalFile

    val migrations = File(dir, "$projectFolder/migrations")

    init {
        val fromRepository = if (published) "pluginManagement { repositories { maven { url = uri(\"${PLUGIN_REPOSITORY.toURI()}\") } } }" else ""
        File(dir, "settings.gradle.kts").writeText("""
            $fromRepository
            rootProject.name = "shop"
            buildCache { local { directory = file("build-cache") } }
        """.trimIndent() + "\n")
        File(dir, "gradle.properties").writeText("org.gradle.jvmargs=-Xmx256m\norg.gradle.daemon.idletimeout=30000\n")
        File(dir, "build.gradle.kts").writeText("""
            plugins {
                java
                id("org.openbrod.migace")${if (published) " version \"$PLUGIN_VERSION\"" else ""}
            }
            migace {
                toolPackage.set("${PACKAGE.path.forKotlin()}")
                $migace
            }
            ${if (repositories.isEmpty()) "" else "repositories { ${repositories.joinToString(" ") { "maven { url = uri(\"${it.toURI()}\") }" }} }"}
        """.trimIndent() + "\n")
        File(dir, "src/main/java/shop").mkdirs()
        File(dir, "src/main/java/shop/Shop.java").writeText("package shop;\n\npublic class Shop {\n}\n")
        File(REPOSITORY, "examples/bookshop").copyRecursively(File(dir, projectFolder))
    }

    private fun runner(vararg arguments: String): GradleRunner = GradleRunner.create()
        .withProjectDir(dir).withGradleVersion(gradleVersion).withTestKitDir(TEST_KIT_DIR)
        .withArguments(arguments.toList() + "--stacktrace")
        .let { if (published) it else it.withPluginClasspath() }

    fun build(vararg arguments: String): BuildResult = runner(*arguments).build()

    fun fail(vararg arguments: String): BuildResult = runner(*arguments).buildAndFail()

    /** A build with another environment: the given variables, and what a Gradle needs to start at all. */
    fun withEnvironment(environment: Map<String, String>, vararg arguments: String): GradleRunner = runner(*arguments).withEnvironment(
        listOf("JAVA_HOME", "SYSTEMROOT", "SystemRoot", "COMSPEC", "PATHEXT", "TEMP", "TMP", "HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA")
            .mapNotNull { name -> System.getenv(name)?.let { name to it } }.toMap() + environment,
    )

    /** The text of a file in the JAR of the project, or nothing when the JAR does not have it. */
    fun inJar(name: String): String? = ZipFile(File(dir, "build/libs/shop.jar")).use { jar ->
        jar.getEntry(name)?.let { entry -> jar.getInputStream(entry).use { it.readBytes().toString(Charsets.UTF_8) } }
    }

    /** One snippet of the bookshop, by its name without the time stamp. */
    fun snippet(slug: String): File = migrations.listFiles()!!.single { Regex("""\d{8}-\d{4}-${Regex.escape(slug)}\.migql\.yaml""").matches(it.name) }
}
