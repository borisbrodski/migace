package org.openbrod.migace.gradle

import java.io.File
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Tag
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir

/**
 * The one test that downloads from nodejs.org: the Node that the plugin names, checked against the checksum that is
 * part of the plugin. It is no part of `check`; a job of the nightly run starts it on the three systems. M9.3-AC-15
 */
@Tag("functional")
@Tag("download")
class DownloadTest {

    @TempDir
    lateinit var folder: File

    @Test
    fun `the plugin downloads the Node that it names from the Node project, and proves the bookshop with it`() {
        val name = Node.archiveOf(Node.DEFAULT_VERSION, System.getProperty("os.name"), System.getProperty("os.arch")).removeSuffix(".tar.gz").removeSuffix(".zip")
        val home = File(Shop.TEST_KIT_DIR, "migace/node/$name")
        home.deleteRecursively()
        val shop = Shop(folder, Shop.GRADLE_VERSIONS.last(), migace = "downloadNode.set(true)")

        val built = shop.build("migTest")

        assertTrue(built.output.contains("Proven with 1 baseline."), built.output)
        assertTrue(File(home, if (Shop.WINDOWS) "node.exe" else "bin/node").isFile)
        assertTrue(File(shop.dir, "build/migace/tool/node_modules/migace/bin/mig.mjs").isFile)
    }
}
