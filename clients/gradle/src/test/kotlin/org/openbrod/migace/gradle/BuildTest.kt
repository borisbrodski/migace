package org.openbrod.migace.gradle

import java.io.File
import org.gradle.testkit.runner.TaskOutcome
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Tag
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.MethodSource

/** Builds of a small Java project with the plugin, on the oldest and the newest supported Gradle. M9.3-AC-09, M9.3-AC-10 */
@Tag("functional")
class BuildTest {

    companion object {
        @JvmStatic
        fun gradleVersions(): List<String> = Shop.GRADLE_VERSIONS
    }

    @TempDir
    lateinit var folder: File

    private val newest = Shop.GRADLE_VERSIONS.last()

    /** M9.3-AC-02, M9.3-AC-03, M9.3-AC-04, M9.3-AC-09 */
    @ParameterizedTest(name = "Gradle {0}")
    @MethodSource("gradleVersions")
    fun `a build proves the migrations and puts the script into the JAR, a second build is up to date, and a broken snippet fails at migTest with the report`(gradle: String) {
        Scenario.provesAndPackages(Shop(folder, gradle))
    }

    /** M9.3-AC-03 */
    @ParameterizedTest(name = "Gradle {0}")
    @MethodSource("gradleVersions")
    fun `the tasks work with the configuration cache and with the build cache`(gradle: String) {
        val shop = Shop(folder, gradle)

        val stored = shop.build("build", "--configuration-cache", "--build-cache")
        val reused = shop.build("build", "--configuration-cache", "--build-cache")

        assertTrue(stored.output.contains("Configuration cache entry stored."), stored.output)
        assertTrue(reused.output.contains("Configuration cache entry reused."), reused.output)
        assertEquals(TaskOutcome.UP_TO_DATE, reused.task(":migTest")?.outcome)

        shop.build("clean")
        val fromCache = shop.build("build", "--build-cache")

        assertEquals(TaskOutcome.FROM_CACHE, fromCache.task(":migCompile")?.outcome)
        assertEquals(TaskOutcome.FROM_CACHE, fromCache.task(":migTest")?.outcome)
        assertNotNull(shop.inJar("META-INF/migace/migration-script-pg.sql"))
    }

    /** M9.6-AC-13 */
    @Test
    fun `the download of the runner with the proven script of the project inside is one archive, as a zip and as a tar`() {
        check(Shop.RUNNER_REPOSITORY.isDirectory) { "The Java runner is not published to ${Shop.RUNNER_REPOSITORY}. \"npm run test:gradle\" does it before these tests." }
        val shop = Shop(folder, newest, repositories = listOf(Shop.RUNNER_REPOSITORY))

        val built = shop.build("migRunnerZip", "migRunnerTar")

        assertEquals(TaskOutcome.SUCCESS, built.task(":migTest")?.outcome)
        val zip = File(shop.dir, "build/distributions/shop-migace-runner.zip")
        val entries = java.util.zip.ZipFile(zip).use { file -> file.entries().asSequence().filter { !it.isDirectory }.map { it.name }.sorted().toList() }
        val root = entries.first().substringBefore('/')
        assertTrue(Regex("migace-runner-[0-9.]+(-SNAPSHOT)?").matches(root), root)
        // M7.21-AC-29: the script and its fingerprint file, and no third file.
        assertEquals(listOf("README.txt", "bin/migace-runner", "bin/migace-runner.bat", "lib/migace-runner.jar", "migration-script-pg.json", "migration-script-pg.sql"),
            entries.map { it.removePrefix("$root/") }.filter { !it.startsWith("lib/postgresql-") })
        assertEquals(1, entries.count { it.startsWith("$root/lib/postgresql-") })
        // The script of the archive is the one that the proof of this build ran.
        val inZip = java.util.zip.ZipFile(zip).use { file -> file.getInputStream(file.getEntry("$root/migration-script-pg.sql")).readBytes().toString(Charsets.UTF_8) }
        assertEquals(File(shop.dir, "build/migace/test/migration-script-pg.sql").readText(), inZip)

        // The tar holds the same files, and its start script may be run where a system knows such a right.
        val unpacked = File(folder, "unpacked").apply { mkdirs() }
        File(shop.dir, "build/distributions/shop-migace-runner.tar.gz").copyTo(File(unpacked, "download.tar.gz"))
        val tar = ProcessBuilder("tar", "-xzf", "download.tar.gz").directory(unpacked).inheritIO().start()
        assertEquals(0, tar.waitFor())
        assertEquals(entries, File(unpacked, root).walkTopDown().filter { it.isFile }.map { "$root/" + it.relativeTo(File(unpacked, root)).invariantSeparatorsPath }.sorted().toList())
        if (!Shop.WINDOWS) {
            assertTrue(File(unpacked, "$root/bin/migace-runner").canExecute())
            assertFalse(File(unpacked, "$root/lib/migace-runner.jar").canExecute())
        }
    }

    /** M9.3-AC-04 */
    @Test
    fun `a finding is shown with a path that an IDE opens, and the failed command fails its task with the exit code`() {
        val shop = Shop(folder, newest)
        val email = shop.snippet("customer-email")
        email.writeText(email.readText().replace("  - rename-mail:", "  - broken:\n      todo: Decide\n      do: update customer set mail = ?\n  - rename-mail:"))

        val failed = shop.fail("migCompile")

        assertEquals(TaskOutcome.FAILED, failed.task(":migCompile")?.outcome)
        assertTrue(Regex("""^${Regex.escape(email.absolutePath)}:\d+:\d+: error: a todo is left: Decide$""", RegexOption.MULTILINE).containsMatchIn(failed.output), failed.output)
        assertTrue(failed.output.contains("mig compile failed with exit code 1."), failed.output)
    }

    /** M9.3-AC-01, M9.3-AC-05 */
    @Test
    fun `the other commands run every time they are asked for, with their arguments behind --args, and mig make asks nothing`() {
        val shop = Shop(folder, newest)

        val config = shop.build("migConfig")
        val again = shop.build("migConfig")
        val release = shop.build("migRelease", "--args=1.3.0 --dry-run")
        val make = shop.build("migMake")
        val tasks = shop.build("tasks", "--group", "migace")

        assertTrue(config.output.contains("MIG-Ace proves on PostgreSQL"), config.output)
        assertEquals(TaskOutcome.SUCCESS, again.task(":migConfig")?.outcome)
        assertTrue(release.output.contains("would write releases/1.3.0.yaml"), release.output)
        assertFalse(File(shop.dir, "src/main/migace/releases/1.3.0.yaml").exists())
        assertTrue(make.output.contains("Nothing to generate: the snippets reach schema/."), make.output)
        for (task in listOf("migBaseline", "migCompile", "migConfig", "migMake", "migRelease", "migTest")) {
            assertTrue(Regex("""^$task - \S""", RegexOption.MULTILINE).containsMatchIn(tasks.output), "$task in:\n${tasks.output}")
        }
    }

    /** M9.3-AC-08 */
    @Test
    fun `projectDir names another project folder, and a folder that is not there is named`() {
        val shop = Shop(folder, newest, migace = "projectDir.set(layout.projectDirectory.dir(\"database\"))", projectFolder = "database")

        assertTrue(shop.build("migTest").output.contains("Proven with 1 baseline."))

        File(shop.dir, "database").renameTo(File(shop.dir, "moved"))
        val missing = shop.fail("migConfig")
        assertTrue(missing.output.contains("The project folder of MIG-Ace, ${File(shop.dir, "database")}, does not exist. Create it with a file migace.yaml, or name another folder with migace { projectDir = … }."), missing.output)
    }

    /** M9.3-AC-06, M9.3-AC-18 */
    @Test
    fun `offline, a build with the package installed works, and one without it says what is missing`() {
        val shop = Shop(folder, newest)

        val missing = shop.fail("migConfig", "--offline")
        assertTrue(missing.output.contains("Gradle is offline, and the npm package ${Shop.PACKAGE.path} is not installed in ${File(shop.dir, "build/migace/tool")} yet. Run the build once without --offline."), missing.output)

        shop.build("migConfig")
        assertEquals(TaskOutcome.SUCCESS, shop.build("migTest", "--offline").task(":migTest")?.outcome)
    }
}
