package org.openbrod.migace.gradle

import java.io.File
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Tag
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir

/** The plugin as a build gets it: by its id and its version, from a Maven repository. M9.3-AC-11 */
@Tag("functional")
class PublishedTest {

    @TempDir
    lateinit var folder: File

    @Test
    fun `the published plugin has the version of version txt, and its marker artifact lets a build name it by its id`() {
        val version = File(Shop.REPOSITORY, "version.txt").readText().trim().replace("-dev", "-SNAPSHOT")
        assertEquals(version, Shop.PLUGIN_VERSION)
        assertTrue(File(Shop.PLUGIN_REPOSITORY, "org/openbrod/migace/org.openbrod.migace.gradle.plugin/$version").isDirectory)
        assertTrue(File(Shop.PLUGIN_REPOSITORY, "org/openbrod/migace/migace-gradle-plugin/$version").isDirectory)

        for (gradle in Shop.GRADLE_VERSIONS) {
            val shop = Shop(File(folder, gradle).apply { mkdirs() }, gradle, published = true)

            val built = shop.build("migCompile", "migConfig")

            assertTrue(built.output.contains("MIG-Ace proves on PostgreSQL"), built.output)
            assertTrue(File(shop.dir, "build/migace/script/migration-script-pg.sql").isFile)
            // The plugin installs the npm package of its own version, when the build names no other.
            assertTrue(File(shop.dir, "build/migace/tool/node_modules/migace/package.json").readText().contains("\"version\": \"${File(Shop.REPOSITORY, "version.txt").readText().trim()}\""))
        }
    }
}
