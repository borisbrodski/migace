package org.openbrod.migace.gradle

import com.sun.net.httpserver.HttpServer
import java.io.File
import java.net.InetSocketAddress
import java.nio.file.Files
import java.security.MessageDigest
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream
import org.gradle.testkit.runner.TaskOutcome
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Tag
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.condition.DisabledOnOs
import org.junit.jupiter.api.condition.OS
import org.junit.jupiter.api.io.TempDir
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.MethodSource

/** Builds on computers that differ: without a Node, with an old one, with pnpm, and with a Node that the plugin downloads. */
@Tag("functional")
class ComputerTest {

    companion object {
        @JvmStatic
        fun gradleVersions(): List<String> = Shop.GRADLE_VERSIONS

        /** The Node that runs the tests of the plugin: its program, and the folder as the Node project unpacks it. */
        val NODE: File by lazy { File(answerOf(listOf(if (Shop.WINDOWS) "node.exe" else "node", "-p", "process.execPath")).trim()) }
        val NODE_HOME: File by lazy { if (Shop.WINDOWS) NODE.parentFile else NODE.parentFile.parentFile }

        private fun answerOf(command: List<String>, dir: File? = null): String {
            val process = ProcessBuilder(command).directory(dir).redirectErrorStream(true).start()
            val said = process.inputStream.readBytes().toString(Charsets.UTF_8)
            check(process.waitFor() == 0) { "${command.joinToString(" ")} failed:\n$said" }
            return said
        }

        /**
         * A PATH with the few programs of the system that a build starts, and nothing else: no Node, no npm, no pnpm,
         * whatever the folders of this computer hold.
         */
        val SYSTEM_PATH: String by lazy {
            val bare = File(Shop.TEST_KIT_DIR, "bare-path").apply { deleteRecursively(); mkdirs() }
            for (program in listOf("sh", "env", "tar", "gzip", "uname", "dirname", "basename", "sed", "cat", "ls", "mkdir", "rm", "id", "tr", "expr")) {
                listOf("/usr/bin/$program", "/bin/$program").map(::File).firstOrNull { it.exists() }?.let { Files.createSymbolicLink(File(bare, program).toPath(), it.toPath()) }
            }
            bare.path
        }

        /** A folder with a pnpm in it, as a computer has one: installed once, with npm. */
        val PNPM_BIN: File by lazy {
            val dir = File(Shop.TEST_KIT_DIR, "pnpm-of-the-computer").apply { deleteRecursively(); mkdirs() }
            // A project of its own: without a package.json, npm would install into the nearest folder above that has one.
            File(dir, "package.json").writeText("{ \"name\": \"pnpm-of-the-computer\", \"private\": true }\n")
            val npm = File(NODE_HOME, if (Shop.WINDOWS) "node_modules/npm/bin/npm-cli.js" else "lib/node_modules/npm/bin/npm-cli.js")
            answerOf(listOf(NODE.path, npm.path, "install", "--no-audit", "--no-fund", "pnpm@${Tool.PNPM_VERSION}"), dir)
            File(dir, "node_modules/.bin").also { check(File(it, if (Shop.WINDOWS) "pnpm.cmd" else "pnpm").isFile) }
        }

        private fun sha256(file: File) = MessageDigest.getInstance("SHA-256").digest(file.readBytes()).joinToString("") { "%02x".format(it) }
    }

    @TempDir
    lateinit var folder: File

    private val newest = Shop.GRADLE_VERSIONS.last()
    private var server: HttpServer? = null
    private val requests = mutableListOf<String>()

    @AfterEach
    fun stopTheServer() {
        server?.stop(0)
    }

    // M9.3-AC-07

    @Test
    @DisabledOnOs(OS.WINDOWS)
    fun `without a Node the task fails with one sentence that says what is missing and how to set it`() {
        val shop = Shop(File(folder, "shop").apply { mkdirs() }, newest)

        val failed = shop.withEnvironment(mapOf("PATH" to SYSTEM_PATH), "migConfig").buildAndFail()

        assertTrue(failed.output.contains("MIG-Ace needs Node 22 or newer, and the PATH of this build has none. Install Node, or name one with migace { nodeHome = … }, " +
            "or let the plugin download one with migace { downloadNode = true }."), failed.output)
        assertEquals(TaskOutcome.FAILED, failed.task(":migConfig")?.outcome)
    }

    @Test
    @DisabledOnOs(OS.WINDOWS)
    fun `with a Node older than 22 the task fails with the version it found`() {
        val old = File(folder, "old").apply { mkdirs() }
        File(old, "node").apply { writeText("#!/bin/sh\necho \"v20.11.1 $0\"\n"); setExecutable(true) }
        val shop = Shop(File(folder, "shop").apply { mkdirs() }, newest)

        val failed = shop.withEnvironment(mapOf("PATH" to old.path + File.pathSeparator + SYSTEM_PATH), "migConfig").buildAndFail()

        assertTrue(failed.output.contains("MIG-Ace needs Node 22 or newer. ${File(old, "node")} is Node 20.11.1. Install a newer Node, or name one with migace { nodeHome = … }"), failed.output)
    }

    @Test
    @DisabledOnOs(OS.WINDOWS)
    fun `nodeHome names the Node for a build whose PATH has none`() {
        val shop = Shop(File(folder, "shop").apply { mkdirs() }, newest, migace = "nodeHome.set(file(\"${NODE_HOME.path}\"))")

        val built = shop.withEnvironment(mapOf("PATH" to SYSTEM_PATH), "migConfig").build()

        assertTrue(built.output.contains("MIG-Ace proves on PostgreSQL"), built.output)
    }

    @Test
    fun `a package that cannot be installed fails the task with what is missing and the way to another registry`() {
        val shop = Shop(folder, newest, migace = "toolPackage.set(\"${File(folder, "no-such-package.tgz").path.replace("\\", "\\\\")}\")")

        val failed = shop.fail("migConfig")

        assertTrue(failed.output.contains("could not be installed into ${File(shop.dir, "build/migace/tool")}: npm ended with exit code"), failed.output)
        assertTrue(failed.output.contains("name another one with migace { registry = … }."), failed.output)
    }

    // M9.3-AC-16, M9.3-AC-17

    @ParameterizedTest(name = "Gradle {0}")
    @MethodSource("gradleVersions")
    fun `with pnpm, and a pnpm that the computer has, the build proves and packages as with npm`(gradle: String) {
        val shop = Shop(folder, gradle, migace = "packageManager.set(\"pnpm\")")
        val path = mapOf("PATH" to PNPM_BIN.path + File.pathSeparator + System.getenv("PATH"))

        Scenario.provesAndPackages(shop, build = { shop.withEnvironment(path, *it).build() }, fail = { shop.withEnvironment(path, *it).buildAndFail() })

        // The package was installed by pnpm, which keeps every package in a folder of its own store, and not by a pnpm of the plugin.
        assertTrue(File(shop.dir, "build/migace/tool/node_modules/.pnpm").isDirectory)
        assertFalse(File(shop.dir, "build/migace/tool/pnpm").exists())
    }

    @ParameterizedTest(name = "Gradle {0}")
    @MethodSource("gradleVersions")
    @DisabledOnOs(OS.WINDOWS)
    fun `with pnpm, and no pnpm on the computer, the plugin installs pnpm with npm and uses that`(gradle: String) {
        val shop = Shop(folder, gradle, migace = "packageManager.set(\"pnpm\")")
        val path = mapOf("PATH" to NODE.parentFile.path + File.pathSeparator + SYSTEM_PATH)

        Scenario.provesAndPackages(shop, build = { shop.withEnvironment(path, *it).build() }, fail = { shop.withEnvironment(path, *it).buildAndFail() })

        assertTrue(File(shop.dir, "build/migace/tool/pnpm/node_modules/pnpm/bin/pnpm.mjs").isFile)
        assertTrue(File(shop.dir, "build/migace/tool/node_modules/.pnpm").isDirectory)
    }

    // M9.3-AC-14, M9.3-AC-15

    /** The Node of this computer as an archive of the Node project for the given version: the program and its npm. */
    private fun archiveOf(version: String): File {
        val name = Node.archiveOf(version, System.getProperty("os.name"), System.getProperty("os.arch"))
        val top = name.removeSuffix(".tar.gz").removeSuffix(".zip")
        val archive = File(folder, name)
        if (Shop.WINDOWS) {
            ZipOutputStream(archive.outputStream().buffered()).use { zip ->
                (listOf(NODE) + File(NODE_HOME, "node_modules/npm").walkTopDown().filter { it.isFile }).forEach { file ->
                    zip.putNextEntry(ZipEntry("$top/${file.relativeTo(NODE_HOME).invariantSeparatorsPath}"))
                    file.inputStream().use { it.copyTo(zip) }
                    zip.closeEntry()
                }
            }
        } else {
            val staging = File(folder, "staging/$top").apply { mkdirs() }
            File(staging, "bin").mkdirs()
            NODE.copyTo(File(staging, "bin/node")).setExecutable(true)
            File(NODE_HOME, "lib/node_modules/npm").copyRecursively(File(staging, "lib/node_modules/npm"))
            answerOf(listOf("tar", "-czf", archive.path, "-C", staging.parentFile.path, top))
        }
        return archive
    }

    /** A small server that serves the files of the test under a path, as a mirror of the downloads of the Node project does. */
    private fun serving(files: Map<String, ByteArray>): String {
        val started = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        started.createContext("/") { exchange ->
            synchronized(requests) { requests += exchange.requestURI.path }
            val body = files[exchange.requestURI.path]
            if (body == null) {
                exchange.sendResponseHeaders(404, -1)
            } else {
                exchange.sendResponseHeaders(200, body.size.toLong())
                exchange.responseBody.use { it.write(body) }
            }
            exchange.close()
        }
        started.start()
        server = started
        return "http://127.0.0.1:${started.address.port}"
    }

    private fun downloadedNodes() = File(Shop.TEST_KIT_DIR, "migace/node")

    @Test
    fun `downloadNode fetches a Node from the address that the build names, checks it against the checksum that the build names, unpacks it once into the Gradle user home, and builds with it`() {
        val version = "22.99.1"
        val archive = archiveOf(version)
        val top = archive.name.removeSuffix(".tar.gz").removeSuffix(".zip")
        File(downloadedNodes(), top).deleteRecursively()
        // M7.9-AC-C2: the list of checksums of the mirror is not asked for; it names another checksum here.
        val address = serving(mapOf(
            "/mirror/node/v$version/${archive.name}" to archive.readBytes(),
            "/mirror/node/v$version/SHASUMS256.txt" to "${"0".repeat(64)}  ${archive.name}\n".toByteArray(),
        ))
        val shop = Shop(File(folder, "shop").apply { mkdirs() }, newest,
            migace = "downloadNode.set(true)\nnodeVersion.set(\"$version\")\nnodeDistUrl.set(\"$address/mirror/node/\")\nnodeChecksum.set(\"${sha256(archive)}\")")

        val first = shop.build("migConfig")
        val second = shop.build("migTest")

        assertTrue(first.output.contains("MIG-Ace proves on PostgreSQL"), first.output)
        assertTrue(second.output.contains("Proven with 1 baseline."), second.output)
        assertEquals(listOf("/mirror/node/v$version/${archive.name}"), requests)
        assertTrue(File(downloadedNodes(), "$top/${if (Shop.WINDOWS) "node.exe" else "bin/node"}").isFile)
        assertEquals(emptyList<String>(), File(downloadedNodes(), "downloads").list()!!.toList())
    }

    @Test
    fun `a Node whose checksum differs fails the build and leaves nothing unpacked`() {
        val version = "22.99.2"
        val archive = archiveOf(version)
        val top = archive.name.removeSuffix(".tar.gz").removeSuffix(".zip")
        File(downloadedNodes(), top).deleteRecursively()
        val expected = "0".repeat(64)
        val address = serving(mapOf("/v$version/${archive.name}" to archive.readBytes()))
        val shop = Shop(File(folder, "shop").apply { mkdirs() }, newest,
            migace = "downloadNode.set(true)\nnodeVersion.set(\"$version\")\nnodeDistUrl.set(\"$address\")\nnodeChecksum.set(\"$expected\")")

        val failed = shop.fail("migConfig")

        assertTrue(failed.output.contains("The archive $address/v$version/${archive.name} has the SHA-256 ${sha256(archive)}, but nodeChecksum names $expected. Nothing was unpacked."), failed.output)
        assertFalse(File(downloadedNodes(), top).exists())
        assertEquals(emptyList<String>(), File(downloadedNodes(), "downloads").list()!!.toList())
    }

    // M7.9-AC-C3
    @Test
    fun `a mirror with another Node than the one of the plugin stops the build before any download, until the build names the checksum`() {
        val version = "22.99.4"
        val archive = Node.archiveOf(version, System.getProperty("os.name"), System.getProperty("os.arch"))
        File(downloadedNodes(), archive.removeSuffix(".tar.gz").removeSuffix(".zip")).deleteRecursively()
        val address = serving(emptyMap())
        val shop = Shop(File(folder, "shop").apply { mkdirs() }, newest, migace = "downloadNode.set(true)\nnodeVersion.set(\"$version\")\nnodeDistUrl.set(\"$address\")")

        val failed = shop.fail("migConfig")

        assertTrue(failed.output.contains("nodeDistUrl names another place than the Node project, and nodeVersion names $version, of which the plugin has no checksum: " +
            "the list of checksums would come from the same place as the archive. Set migace { nodeChecksum = \"<the SHA-256 of $archive>\" }."), failed.output)
        assertEquals(emptyList<String>(), requests)
    }

    // M9.3-AC-18
    @Test
    fun `offline, a Node that is not downloaded yet is named and nothing is fetched`() {
        val version = "22.99.3"
        File(downloadedNodes(), Node.archiveOf(version, System.getProperty("os.name"), System.getProperty("os.arch")).removeSuffix(".tar.gz").removeSuffix(".zip")).deleteRecursively()
        val address = serving(emptyMap())
        val shop = Shop(File(folder, "shop").apply { mkdirs() }, newest, migace = "downloadNode.set(true)\nnodeVersion.set(\"$version\")\nnodeDistUrl.set(\"$address\")")

        val failed = shop.fail("migConfig", "--offline")

        assertTrue(failed.output.contains("Gradle is offline, and Node $version is not downloaded yet. Run the build once without --offline, or use a Node of the computer."), failed.output)
        assertEquals(emptyList<String>(), requests)
    }
}
