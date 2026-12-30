package org.openbrod.migace.gradle

import java.io.File
import org.gradle.testkit.runner.BuildResult
import org.gradle.testkit.runner.TaskOutcome
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue

/** The scenario of M9.3-AC-09, which runs with every Gradle and every package manager. */
object Scenario {

    /**
     * A build that passes and puts the script into the JAR, a second build that is up to date, and a build with a
     * broken snippet that fails at migTest with the report. `build` runs one build of the shop and `fail` one that must fail.
     */
    fun provesAndPackages(shop: Shop, build: (Array<String>) -> BuildResult = { shop.build(*it) }, fail: (Array<String>) -> BuildResult = { shop.fail(*it) }) {

        val first = build(arrayOf("build"))

        assertEquals(TaskOutcome.SUCCESS, first.task(":migCompile")?.outcome)
        assertEquals(TaskOutcome.SUCCESS, first.task(":migTest")?.outcome)
        assertTrue(first.output.contains("Proven with 1 baseline."), first.output)
        // The script of the JAR is the one that the repository expects for the bookshop, with its fingerprint file.
        // Without the lines in which the script says when and from what it was built: the fingerprint leaves them out too.
        val described = Regex("^-- @migace (release|revision|built|migace|releases) ")
        assertEquals(File(Shop.REPOSITORY, "tests/acceptance/expected/bookshop-migration-script-pg.sql").readText(),
            shop.inJar("META-INF/migace/migration-script-pg.sql")!!.split("\n").filterNot { described.containsMatchIn(it) }.joinToString("\n"))
        val fingerprint = Regex("""^-- @migace fingerprint (\S+)$""", RegexOption.MULTILINE).find(shop.inJar("META-INF/migace/migration-script-pg.sql")!!)!!.groupValues[1]
        // The fingerprint file names the time of the build too, and the revision where the project is in a git repository.
        assertTrue(Regex("\\{\n  \"fingerprint\": \"${Regex.escape(fingerprint)}\",\n  \"script\": \"migration-script-pg.sql\",\n  \"ledger-prefix\": \"mig_\",\n(  \"revision\": \"[^\"]+\",\n)?  \"built\": \"\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\dZ\",\n  \"format\": 3\n}\n")
            .matches(shop.inJar("META-INF/migace/migration-script-pg.json")!!), shop.inJar("META-INF/migace/migration-script-pg.json"))
        // M7.21-AC-29: the build writes the script and its fingerprint file, and the application carries these two and nothing else of MIG-Ace.
        assertEquals(listOf("migration-script-pg.json", "migration-script-pg.sql"), File(shop.dir, "build/migace/script").list()!!.sorted())
        // The commands write into the build folder of Gradle: the project folder stays as it is.
        assertEquals(emptyList<String>(), File(shop.dir, "src/main/migace/build").walkTopDown().filter { it.isFile }.map { it.relativeTo(shop.dir).invariantSeparatorsPath }.toList())
        // Each command ran once.
        assertEquals(1, Regex("Proven with 1 baseline").findAll(first.output).count())
        assertEquals(1, Regex("""^wrote .*migration-script-pg\.sql$""", RegexOption.MULTILINE).findAll(first.output).count())
        assertTrue(File(shop.dir, "build/migace/tool/node_modules/migace/bin/mig.mjs").isFile)
        assertTrue(File(shop.dir, "build/migace/test/report.txt").readText().contains("Proven with 1 baseline."))
        assertTrue(File(shop.dir, "build/migace/test/migration-script-pg.sql").isFile)

        val second = build(arrayOf("build"))

        assertEquals(TaskOutcome.UP_TO_DATE, second.task(":migCompile")?.outcome)
        assertEquals(TaskOutcome.UP_TO_DATE, second.task(":migTest")?.outcome)
        assertFalse(second.output.contains("Proven with"))

        // The one snippet that is not released yet renames the column to another name than the schema has: the proof finds the difference.
        // The rename says what its new column has, so the name stands in two places.
        val email = shop.snippet("customer-email")
        email.writeText(email.readText().replace("to: email }", "to: e_mail }").replace("add column email ", "add column e_mail "))
        assertTrue(email.readText().contains("add column e_mail varchar(255)"), email.readText())

        val broken = fail(arrayOf("build"))

        assertEquals(TaskOutcome.FAILED, broken.task(":migTest")?.outcome)
        assertTrue(broken.output.contains("Not proven"), broken.output)
        assertTrue(broken.output.contains("mig test failed with exit code 1."), broken.output)
        // As with the tests of the application, the JAR is another matter: only check, and so build, needs the proof.
        assertTrue(broken.output.contains("BUILD FAILED"), broken.output)
    }
}
