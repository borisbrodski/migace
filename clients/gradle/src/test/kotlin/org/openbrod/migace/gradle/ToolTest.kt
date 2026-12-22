package org.openbrod.migace.gradle

import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.io.OutputStream
import java.nio.file.Files
import java.security.MessageDigest
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir

/** The tool of the plugin with programs and downloads that the test plays: what it starts, in which order, and what it says when something is missing. */
class ToolTest {

    @TempDir
    lateinit var folder: File

    /** The programs of a computer, played: every call is recorded with its folder, and answered by the test. */
    private inner class Played : Programs {
        val calls = mutableListOf<String>()
        var answer: (List<String>, File) -> Pair<Int, String> = { command, dir -> defaultAnswer(command, dir) }

        override fun run(command: List<String>, workingDir: File, output: OutputStream, errors: OutputStream): Int {
            calls += command.joinToString(" ") { it.replace(folder.absolutePath, "<folder>").replace(File.separatorChar, '/') } + "  in " +
                workingDir.absolutePath.replace(folder.absolutePath, "<folder>").replace(File.separatorChar, '/')
            val (code, text) = answer(command, workingDir)
            output.write(text.toByteArray())
            return code
        }
    }

    private val played = Played()
    private val fetched = mutableListOf<String>()
    private var served = mutableMapOf<String, ByteArray>()
    private val downloads = object : Downloads {
        override fun fetch(url: String, target: File) {
            fetched += url
            target.writeBytes(served[url] ?: throw IOException("404 Not Found"))
        }
    }
    private val log = mutableListOf<String>()

    /** A Node 22 that answers as a real one, and an npm and a pnpm that install what they are asked for by creating its files. */
    private fun defaultAnswer(command: List<String>, dir: File): Pair<Int, String> {
        val line = command.joinToString(" ")
        return when {
            "process.version" in line -> 0 to "v22.22.2 ${command[0]}\n"
            "npm-cli.js install" in line && "pnpm@" in line -> { file(dir, "node_modules/pnpm/bin/pnpm.cjs"); 0 to "added 1 package\n" }
            "npm-cli.js install" in line || " add " in line || line.endsWith("pnpm install") || "pnpm.cjs install" in line -> { installed(dir); 0 to "added 5 packages\n" }
            else -> 0 to ""
        }
    }

    private fun installed(dir: File, typesVersion: String = "18.0.0") {
        file(dir, "node_modules/migace/bin/mig.mjs")
        file(dir, "node_modules/migace/npm-shrinkwrap.json", """{ "packages": { "": { "name": "migace" },
            "node_modules/@electric-sql/pglite": { "version": "0.5.17" }, "node_modules/@pgsql/types": { "version": "18.0.0" }, "node_modules/libpg-query": { "version": "18.2.4" } } }""")
        stored(dir, "@electric-sql+pglite@0.5.17", "@electric-sql/pglite", "0.5.17")
        stored(dir, "@pgsql+types@$typesVersion", "@pgsql/types", typesVersion)
        stored(dir, "libpg-query@18.2.4", "libpg-query", "18.2.4")
    }

    /** A package as pnpm keeps it: in a folder of its own in `node_modules/.pnpm`, with its `package.json` inside. */
    private fun stored(dir: File, folderOfPnpm: String, name: String, version: String) =
        file(dir, "node_modules/.pnpm/$folderOfPnpm/node_modules/$name/package.json", "{\n  \"name\": \"$name\",\n  \"version\": \"$version\"\n}\n")

    private fun file(dir: File, name: String, text: String = ""): File = File(dir, name).apply {
        parentFile.mkdirs()
        writeText(text)
        setExecutable(true)
    }

    /** A folder as the Node project unpacks one on this kind of system: node, and npm next to it. */
    private fun nodeHome(name: String, windows: Boolean = false, withNpm: Boolean = true): File = File(folder, name).also { home ->
        file(home, if (windows) "node.exe" else "bin/node")
        if (withNpm) {
            file(home, if (windows) "node_modules/npm/bin/npm-cli.js" else "lib/node_modules/npm/bin/npm-cli.js")
        }
    }

    private fun settings(
        nodeHome: File? = null, path: List<File> = emptyList(), offline: Boolean = false, registry: String? = null, toolPackage: String? = null,
        packageManager: String = "npm", pnpmVersion: String? = null, downloadNode: Boolean = false, nodeVersion: String? = null, nodeDistUrl: String? = null,
        osName: String = "Linux", osArch: String = "amd64", nodeChecksum: String? = null,
    ) = ToolSettings(
        toolDir = File(folder, "build/migace/tool"), version = "0.1.0", toolPackage = toolPackage, registry = registry, nodeHome = nodeHome,
        downloadNode = downloadNode, nodeVersion = nodeVersion, nodeDistUrl = nodeDistUrl, nodeChecksum = nodeChecksum, packageManager = packageManager, pnpmVersion = pnpmVersion,
        offline = offline, gradleUserHome = File(folder, "gradle-home"), path = path.joinToString(File.pathSeparator) { it.absolutePath }, osName = osName, osArch = osArch,
    )

    private fun tool(settings: ToolSettings) = Tool(settings, played, downloads) { log += it }

    private fun failure(action: () -> Unit): String = assertThrows(MigAceException::class.java) { action() }.message!!.replace(folder.absolutePath, "<folder>").replace(File.separatorChar, '/')

    // M9.3-AC-07

    @Test
    fun `the Node of the computer is the first on the PATH, asked for its version once`() {
        val first = nodeHome("first")
        val tool = tool(settings(path = listOf(File(folder, "empty"), File(first, "bin"), File(nodeHome("second"), "bin"))))

        assertEquals(File(first, "bin/node"), tool.node())
        assertEquals(File(first, "bin/node"), tool.node())
        assertEquals(listOf("<folder>/first/bin/node -p process.version + ' ' + process.execPath  in <folder>/build/migace/tool"), played.calls)
    }

    @Test
    fun `a Node on the PATH that only starts another one is taken as the one it starts, so that its npm is found`() {
        val real = nodeHome("real")
        val shim = file(File(folder, "shims"), "node")
        played.answer = { command, dir -> if ("process.version" in command.joinToString(" ")) 0 to "v22.22.2 ${File(real, "bin/node").absolutePath}\n" else defaultAnswer(command, dir) }
        val tool = tool(settings(path = listOf(shim.parentFile)))

        tool.mig()

        assertEquals("<folder>/real/bin/node <folder>/real/lib/node_modules/npm/bin/npm-cli.js install --no-audit --no-fund --ignore-scripts --save-exact migace@0.1.0  in <folder>/build/migace/tool", played.calls[1])
    }

    @Test
    fun `without a Node the build is told what is missing and the three ways to set it`() {
        assertEquals("MIG-Ace needs Node 22 or newer, and the PATH of this build has none. Install Node, or name one with migace { nodeHome = … }, " +
            "or let the plugin download one with migace { downloadNode = true }.", failure { tool(settings(path = listOf(File(folder, "empty")))).node() })
    }

    @Test
    fun `a Node that is too old is named with its version and the same ways out`() {
        played.answer = { command, _ -> 0 to "v20.11.1 ${command[0]}\n" }

        assertEquals("MIG-Ace needs Node 22 or newer. <folder>/old/bin/node is Node 20.11.1. Install a newer Node, or name one with migace { nodeHome = … }, " +
            "or let the plugin download one with migace { downloadNode = true }.", failure { tool(settings(path = listOf(File(nodeHome("old"), "bin")))).node() })
    }

    @Test
    fun `a Node that cannot be started is named with what it said`() {
        played.answer = { _, _ -> 126 to "cannot execute binary file\n" }

        assertEquals("<folder>/broken/bin/node could not be asked for its version (exit code 126): cannot execute binary file",
            failure { tool(settings(path = listOf(File(nodeHome("broken"), "bin")))).node() })
    }

    @Test
    fun `nodeHome names the Node, before the PATH, in the layout of the system`() {
        val unix = nodeHome("chosen")
        val windows = nodeHome("chosen-windows", windows = true)

        assertEquals(File(unix, "bin/node"), tool(settings(nodeHome = unix, path = listOf(File(nodeHome("other"), "bin")))).node())
        assertEquals(File(windows, "node.exe"), tool(settings(nodeHome = windows, osName = "Windows 11")).node())
    }

    @Test
    fun `a nodeHome without a Node is named`() {
        File(folder, "nothing").mkdirs()

        assertEquals("migace { nodeHome } names <folder>/nothing, which has no bin/node.", failure { tool(settings(nodeHome = File(folder, "nothing"))).node() })
        assertEquals("migace { nodeHome } names <folder>/nothing, which has no node.exe.", failure { tool(settings(nodeHome = File(folder, "nothing"), osName = "Windows 11")).node() })
    }

    // M9.3-AC-06

    @Test
    fun `the package is installed once with npm, in the version of the plugin, into the folder of the tool, without a script`() {
        val home = nodeHome("node")
        val tool = tool(settings(nodeHome = home))

        val mig = tool.mig()
        tool.mig()
        tool(settings(nodeHome = home)).mig()

        assertEquals(listOf(File(home, "bin/node").absolutePath, File(folder, "build/migace/tool/node_modules/migace/bin/mig.mjs").absolutePath), mig)
        assertEquals(listOf(
            "<folder>/node/bin/node -p process.version + ' ' + process.execPath  in <folder>/build/migace/tool",
            "<folder>/node/bin/node <folder>/node/lib/node_modules/npm/bin/npm-cli.js install --no-audit --no-fund --ignore-scripts --save-exact migace@0.1.0  in <folder>/build/migace/tool",
            // The second tool is another build: it asks the Node again, and finds the package installed.
            "<folder>/node/bin/node -p process.version + ' ' + process.execPath  in <folder>/build/migace/tool",
        ), played.calls)
        assertEquals("{\n  \"name\": \"migace-tool\",\n  \"private\": true\n}\n", File(folder, "build/migace/tool/package.json").readText())
        assertEquals(listOf("Installing the npm package migace@0.1.0 into <folder>/build/migace/tool"), log.map { it.replace(folder.absolutePath, "<folder>").replace(File.separatorChar, '/') })
    }

    @Test
    fun `a registry and another source of the package are given to npm as they are`() {
        tool(settings(nodeHome = nodeHome("node"), registry = "https://npm.example.org/", toolPackage = "/staging/npm/migace-0.1.0.tgz")).mig()

        assertTrue(played.calls[1].contains("npm-cli.js install --no-audit --no-fund --ignore-scripts --save-exact --registry https://npm.example.org/ /staging/npm/migace-0.1.0.tgz  in "), played.calls[1])
    }

    @Test
    fun `another version or another source installs again`() {
        val home = nodeHome("node")
        tool(settings(nodeHome = home)).mig()
        tool(settings(nodeHome = home, toolPackage = "migace@0.2.0")).mig()
        tool(settings(nodeHome = home, toolPackage = "migace@0.2.0", packageManager = "pnpm", path = listOf(file(File(folder, "pnpm-bin"), "pnpm").parentFile))).mig()

        assertEquals(3, played.calls.count { " install " in it || " add " in it })
    }

    @Test
    fun `on Windows npm is started through the Node, from the place where the Node project puts it there`() {
        val home = nodeHome("node", windows = true)

        tool(settings(nodeHome = home, osName = "Windows Server 2025")).mig()

        assertTrue(played.calls[1].startsWith("<folder>/node/node.exe <folder>/node/node_modules/npm/bin/npm-cli.js install "), played.calls[1])
    }

    @Test
    fun `on Windows the Node of the PATH is node-exe, and an npm of the PATH is a script that the command processor starts`() {
        val bin = File(folder, "bin")
        file(bin, "node.exe")
        file(bin, "node")
        file(bin, "npm.cmd")
        file(bin, "npm")

        tool(settings(path = listOf(bin), osName = "Windows 11")).mig()

        assertEquals("<folder>/bin/node.exe -p process.version + ' ' + process.execPath  in <folder>/build/migace/tool", played.calls[0])
        assertTrue(played.calls[1].startsWith("cmd /c <folder>/bin/npm.cmd install --no-audit "), played.calls[1])
    }

    @Test
    fun `on Windows a pnpm of the PATH is a script for the command processor, or a program that is started as it is`() {
        val scripts = File(folder, "scripts")
        file(scripts, "pnpm.cmd")
        file(scripts, "pnpm")
        val programs = File(folder, "programs")
        file(programs, "pnpm.exe")

        tool(settings(nodeHome = nodeHome("node", windows = true), packageManager = "pnpm", path = listOf(scripts), osName = "Windows 11")).mig()
        File(folder, "build").deleteRecursively()
        tool(settings(nodeHome = nodeHome("node", windows = true), packageManager = "pnpm", path = listOf(programs), osName = "Windows 11")).mig()

        assertEquals(listOf(
            "cmd /c <folder>/scripts/pnpm.cmd add --save-exact --ignore-scripts migace@0.1.0  in <folder>/build/migace/tool",
            "<folder>/programs/pnpm.exe add --save-exact --ignore-scripts migace@0.1.0  in <folder>/build/migace/tool",
        ), played.calls.filter { "process.version" !in it })
    }

    @Test
    fun `on another system a file with the name of a script of Windows is no program of the PATH`() {
        val bin = File(folder, "bin")
        file(bin, "node.exe")
        file(bin, "pnpm.cmd")

        assertTrue(failure { tool(settings(path = listOf(bin))).node() }.startsWith("MIG-Ace needs Node 22 or newer, and the PATH of this build has none."))
        tool(settings(nodeHome = nodeHome("node"), packageManager = "pnpm", path = listOf(bin))).mig()
        assertTrue(played.calls.any { "npm-cli.js install" in it && "pnpm@" in it }, played.calls.joinToString("\n"))
    }

    @Test
    fun `a Node without its npm uses the npm of the PATH, and without any npm says so`() {
        val home = nodeHome("node", withNpm = false)
        val npm = file(File(folder, "npm-bin"), "npm")

        tool(settings(nodeHome = home, path = listOf(npm.parentFile))).mig()
        assertTrue(played.calls[1].startsWith("<folder>/npm-bin/npm install "), played.calls[1])

        File(folder, "build").deleteRecursively()
        assertEquals("The Node at <folder>/node/bin/node has no npm, and the PATH of this build has none. MIG-Ace installs its package with npm.",
            failure { tool(settings(nodeHome = home)).mig() })
    }

    @Test
    fun `an install that fails is told with the exit code of npm and the way to another registry, and the next build tries again`() {
        val home = nodeHome("node")
        played.answer = { command, dir -> if ("install" in command) 1 to "npm error 404 Not Found\n" else defaultAnswer(command, dir) }

        assertEquals("The npm package migace@0.1.0 could not be installed into <folder>/build/migace/tool: npm ended with exit code 1. " +
            "If this build cannot reach the registry of npm, name another one with migace { registry = … }.\nnpm error 404 Not Found",
            failure { tool(settings(nodeHome = home)).mig() })

        played.answer = { command, dir -> defaultAnswer(command, dir) }
        tool(settings(nodeHome = home)).mig()
        assertEquals(2, played.calls.count { " install " in it })
    }

    // M9.3-AC-18

    @Test
    fun `an install of another source that fails leaves no mark of the install before, so that going back installs again`() {
        val home = nodeHome("node")
        tool(settings(nodeHome = home)).mig()
        played.answer = { command, dir -> if ("npm-cli.js install" in command.joinToString(" ")) 1 to "npm error\n" else defaultAnswer(command, dir) }
        failure { tool(settings(nodeHome = home, toolPackage = "migace@next")).mig() }
        played.answer = { command, dir -> defaultAnswer(command, dir) }
        played.calls.clear()

        tool(settings(nodeHome = home)).mig()

        assertEquals(1, played.calls.count { "npm-cli.js install" in it }, played.calls.joinToString("\n"))
    }

    @Test
    fun `offline, a package that is installed is used, and one that is missing is named`() {
        val home = nodeHome("node")
        tool(settings(nodeHome = home)).mig()

        assertEquals(2, tool(settings(nodeHome = home, offline = true)).mig().size)

        File(folder, "build").deleteRecursively()
        assertEquals("Gradle is offline, and the npm package migace@0.1.0 is not installed in <folder>/build/migace/tool yet. Run the build once without --offline.",
            failure { tool(settings(nodeHome = home, offline = true)).mig() })
        assertEquals(1, played.calls.count { " install " in it })
    }

    // M9.3-AC-16

    @Test
    fun `with pnpm the package is added by the pnpm of the PATH`() {
        val pnpm = file(File(folder, "pnpm-bin"), "pnpm")

        tool(settings(nodeHome = nodeHome("node"), packageManager = "pnpm", path = listOf(pnpm.parentFile), registry = "https://npm.example.org/")).mig()

        assertEquals(listOf(
            "<folder>/node/bin/node -p process.version + ' ' + process.execPath  in <folder>/build/migace/tool",
            "<folder>/pnpm-bin/pnpm add --save-exact --ignore-scripts --registry https://npm.example.org/ migace@0.1.0  in <folder>/build/migace/tool",
        ), played.calls)
    }

    @Test
    fun `without a pnpm on the PATH the plugin installs pnpm with npm into the folder of the tool, in the version it names, and uses that`() {
        tool(settings(nodeHome = nodeHome("node"), packageManager = "pnpm")).mig()
        // The folder of pnpm is a project of its own: without a package.json, npm would install into the nearest folder above that has one.
        assertEquals("{\n  \"name\": \"migace-pnpm\",\n  \"private\": true\n}\n", File(folder, "build/migace/tool/pnpm/package.json").readText())
        File(folder, "build/migace/tool/installed.txt").delete()
        tool(settings(nodeHome = nodeHome("node"), packageManager = "pnpm", pnpmVersion = "9.1.0")).mig()

        assertEquals(listOf(
            "<folder>/node/bin/node <folder>/node/lib/node_modules/npm/bin/npm-cli.js install --no-audit --no-fund --ignore-scripts --save-exact pnpm@${Tool.PNPM_VERSION}  in <folder>/build/migace/tool/pnpm",
            "<folder>/node/bin/node <folder>/build/migace/tool/pnpm/node_modules/pnpm/bin/pnpm.cjs add --save-exact --ignore-scripts migace@0.1.0  in <folder>/build/migace/tool",
            // The pnpm of the first build is there: it is used, whatever version the second build names.
            "<folder>/node/bin/node <folder>/build/migace/tool/pnpm/node_modules/pnpm/bin/pnpm.cjs add --save-exact --ignore-scripts migace@0.1.0  in <folder>/build/migace/tool",
        ), played.calls.filter { "process.version" !in it })
    }

    @Test
    fun `the version of pnpm that the build names, and its registry, go to the npm that installs pnpm`() {
        tool(settings(nodeHome = nodeHome("node"), packageManager = "pnpm", pnpmVersion = "9.1.0", registry = "https://npm.example.org/")).mig()

        assertEquals(listOf(
            "<folder>/node/bin/node <folder>/node/lib/node_modules/npm/bin/npm-cli.js install --no-audit --no-fund --ignore-scripts --save-exact --registry https://npm.example.org/ pnpm@9.1.0  in <folder>/build/migace/tool/pnpm",
            "<folder>/node/bin/node <folder>/build/migace/tool/pnpm/node_modules/pnpm/bin/pnpm.cjs add --save-exact --ignore-scripts --registry https://npm.example.org/ migace@0.1.0  in <folder>/build/migace/tool",
        ), played.calls.filter { "process.version" !in it })
    }

    @Test
    fun `a pnpm that cannot be installed is named as what is missing`() {
        played.answer = { command, dir -> if ("pnpm@" in command.joinToString(" ")) 1 to "npm error 404\n" else defaultAnswer(command, dir) }

        assertEquals("The npm package pnpm@${Tool.PNPM_VERSION} could not be installed into <folder>/build/migace/tool/pnpm: npm ended with exit code 1. " +
            "If this build cannot reach the registry of npm, name another one with migace { registry = … }.\nnpm error 404",
            failure { tool(settings(nodeHome = nodeHome("node"), packageManager = "pnpm")).mig() })
    }

    @Test
    fun `a second install of pnpm that fails names the package of MIG-Ace`() {
        played.answer = { command, dir ->
            val line = command.joinToString(" ")
            when {
                " add " in line -> { installed(dir, typesVersion = "18.1.0"); 0 to "" }
                line.endsWith("pnpm.cjs install") -> 1 to "ERR_PNPM\n"
                else -> defaultAnswer(command, dir)
            }
        }

        assertEquals("The npm package migace@0.1.0 could not be installed into <folder>/build/migace/tool: pnpm ended with exit code 1. " +
            "If this build cannot reach the registry of npm, name another one with migace { registry = … }.\nERR_PNPM",
            failure { tool(settings(nodeHome = nodeHome("node"), packageManager = "pnpm")).mig() })
    }

    @Test
    fun `a package without a lock is installed by pnpm as it comes`() {
        played.answer = { command, dir ->
            if (" add " in command.joinToString(" ")) { file(dir, "node_modules/migace/bin/mig.mjs"); 0 to "" } else defaultAnswer(command, dir)
        }

        tool(settings(nodeHome = nodeHome("node"), packageManager = "pnpm")).mig()

        assertEquals(1, played.calls.count { " add " in it })
        assertEquals(0, played.calls.count { it.contains("pnpm.cjs install") })
    }

    @Test
    fun `a pnpm from version 11 on has another entry, which the plugin finds as well`() {
        played.answer = { command, dir ->
            if ("pnpm@" in command.joinToString(" ")) { file(dir, "node_modules/pnpm/bin/pnpm.mjs"); 0 to "" } else defaultAnswer(command, dir)
        }

        tool(settings(nodeHome = nodeHome("node"), packageManager = "pnpm")).mig()

        assertEquals("<folder>/node/bin/node <folder>/build/migace/tool/pnpm/node_modules/pnpm/bin/pnpm.mjs add --save-exact --ignore-scripts migace@0.1.0  in <folder>/build/migace/tool", played.calls.last())
    }

    @Test
    fun `a pnpm that npm installed without an entry that the plugin knows is named`() {
        played.answer = { command, dir -> if ("pnpm@" in command.joinToString(" ")) 0 to "" else defaultAnswer(command, dir) }

        assertEquals("npm installed pnpm@${Tool.PNPM_VERSION} into <folder>/build/migace/tool/pnpm, but it has neither bin/pnpm.mjs nor bin/pnpm.cjs. Name another version with migace { pnpmVersion = … }.",
            failure { tool(settings(nodeHome = nodeHome("node"), packageManager = "pnpm")).mig() })
    }

    @Test
    fun `the lock of the package is respected by pnpm too - a dependency in another version is pinned, and the install runs again`() {
        val pnpm = file(File(folder, "pnpm-bin"), "pnpm")
        played.answer = { command, dir ->
            when {
                " add " in command.joinToString(" ") -> { installed(dir, typesVersion = "18.1.0"); 0 to "" }
                command.last() == "install" -> { File(dir, "node_modules/.pnpm/@pgsql+types@18.1.0").deleteRecursively(); installed(dir); 0 to "" }
                else -> defaultAnswer(command, dir)
            }
        }

        tool(settings(nodeHome = nodeHome("node"), packageManager = "pnpm", path = listOf(pnpm.parentFile))).mig()

        assertEquals("<folder>/pnpm-bin/pnpm install  in <folder>/build/migace/tool", played.calls.last())
        val manifest = File(folder, "build/migace/tool/package.json").readText()
        assertTrue(manifest.contains("\"overrides\": {\n      \"@electric-sql/pglite\": \"0.5.17\",\n      \"@pgsql/types\": \"18.0.0\",\n      \"libpg-query\": \"18.2.4\"\n    }"), manifest)
    }

    @Test
    fun `a folder of pnpm that names behind the version what the package was installed with has the version of the lock`() {
        played.answer = { command, dir ->
            if (" add " in command.joinToString(" ")) {
                installed(dir)
                File(dir, "node_modules/.pnpm/libpg-query@18.2.4").renameTo(File(dir, "node_modules/.pnpm/libpg-query@18.2.4_@pgsql+types@18.0.0"))
                0 to ""
            } else defaultAnswer(command, dir)
        }

        tool(settings(nodeHome = nodeHome("node"), packageManager = "pnpm")).mig()

        assertEquals(0, played.calls.count { it.contains("pnpm.cjs install") }, played.calls.joinToString("\n"))
        assertFalse(File(folder, "build/migace/tool/package.json").readText().contains("overrides"))
    }

    @Test
    fun `the version of a package is the one of its package-json - on Windows pnpm shortens the names of its folders`() {
        played.answer = { command, dir ->
            if (" add " in command.joinToString(" ")) {
                installed(dir)
                // pnpm cuts a long name and puts a digest behind it: the version in the name is no longer whole.
                File(dir, "node_modules/.pnpm/@pgsql+types@18.0.0").renameTo(File(dir, "node_modules/.pnpm/@pgsql+types@18.0_5f3c1a9e7b2d4c6f8a0b1c2d3e"))
                0 to ""
            } else defaultAnswer(command, dir)
        }

        tool(settings(nodeHome = nodeHome("node"), packageManager = "pnpm")).mig()

        assertEquals(0, played.calls.count { it.contains("pnpm.cjs install") }, played.calls.joinToString("\n"))
    }

    @Test
    fun `a folder of pnpm with the right name and another version inside is another version`() {
        played.answer = { command, dir ->
            val line = command.joinToString(" ")
            when {
                " add " in line -> { installed(dir); stored(dir, "@pgsql+types@18.0.0", "@pgsql/types", "18.1.0"); 0 to "" }
                line.endsWith("pnpm.cjs install") -> { installed(dir); 0 to "" }
                else -> defaultAnswer(command, dir)
            }
        }

        tool(settings(nodeHome = nodeHome("node"), packageManager = "pnpm")).mig()

        assertEquals(1, played.calls.count { it.contains("pnpm.cjs install") }, played.calls.joinToString("\n"))
        assertTrue(File(folder, "build/migace/tool/package.json").readText().contains("\"@pgsql/types\": \"18.0.0\""))
    }

    @Test
    fun `a package of the store whose package-json names no version is not in the version of the lock`() {
        played.answer = { command, dir ->
            val line = command.joinToString(" ")
            when {
                " add " in line -> {
                    installed(dir)
                    file(dir, "node_modules/.pnpm/@pgsql+types@18.0.0/node_modules/@pgsql/types/package.json", "{ \"name\": \"@pgsql/types\" }\n")
                    0 to ""
                }
                line.endsWith("pnpm.cjs install") -> { installed(dir); 0 to "" }
                else -> defaultAnswer(command, dir)
            }
        }

        tool(settings(nodeHome = nodeHome("node"), packageManager = "pnpm")).mig()

        assertEquals(1, played.calls.count { it.contains("pnpm.cjs install") }, played.calls.joinToString("\n"))
    }

    @Test
    fun `a pnpm that keeps no store folder next to the packages leaves nothing to compare`() {
        played.answer = { command, dir ->
            if (" add " in command.joinToString(" ")) {
                installed(dir)
                File(dir, "node_modules/.pnpm").deleteRecursively()
                0 to ""
            } else defaultAnswer(command, dir)
        }

        tool(settings(nodeHome = nodeHome("node"), packageManager = "pnpm")).mig()

        assertEquals(0, played.calls.count { it.contains("pnpm.cjs install") }, played.calls.joinToString("\n"))
    }

    @Test
    fun `a dependency that pnpm still installs in another version than the lock names fails the build`() {
        val pnpm = file(File(folder, "pnpm-bin"), "pnpm")
        played.answer = { command, dir -> if (command[0].endsWith("pnpm")) { installed(dir, typesVersion = "18.1.0"); 0 to "" } else defaultAnswer(command, dir) }

        assertEquals("pnpm installed @pgsql/types in another version than 18.0.0, which the lock of the package migace names. The versions of the lock are the ones that MIG-Ace was tested with.",
            failure { tool(settings(nodeHome = nodeHome("node"), packageManager = "pnpm", path = listOf(pnpm.parentFile))).mig() })
        assertFalse(File(folder, "build/migace/tool/installed.txt").exists())
    }

    @Test
    fun `offline, a pnpm that is neither on the PATH nor installed is named`() {
        assertEquals("Gradle is offline, and the npm package migace@0.1.0 is not installed in <folder>/build/migace/tool yet. Run the build once without --offline.",
            failure { tool(settings(nodeHome = nodeHome("node"), packageManager = "pnpm", offline = true)).mig() })
    }

    @Test
    fun `a package manager that the plugin does not know is named with the two it knows`() {
        assertEquals("migace { packageManager } is \"yarn\". The plugin knows \"npm\" and \"pnpm\".",
            failure { tool(settings(nodeHome = nodeHome("node"), packageManager = "yarn")).mig() })
    }

    // M9.3-AC-01, M9.3-AC-04

    @Test
    fun `a command runs the installed mig with the Node, in the project folder, and gives its exit code`() {
        val home = nodeHome("node")
        val project = File(folder, "src/main/migace").apply { mkdirs() }
        played.answer = { command, dir -> if ("test" in command) 1 to "Not proven.\n" else defaultAnswer(command, dir) }
        val output = ByteArrayOutputStream()

        val code = tool(settings(nodeHome = home)).run("test", listOf("--from", "1.0.0"), project, output, output)

        assertEquals(1, code)
        assertEquals("Not proven.\n", output.toString())
        assertEquals("<folder>/node/bin/node <folder>/build/migace/tool/node_modules/migace/bin/mig.mjs test --from 1.0.0  in <folder>/src/main/migace", played.calls.last())
    }

    // M9.3-AC-14

    private fun sha256(bytes: ByteArray) = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }

    /** An archive of Node as the test serves it: played, with the files that unpacking it leaves. */
    private fun unpacking() {
        played.answer = { command, dir ->
            if (command[0] == "tar") {
                file(File(command[command.indexOf("-C") + 1], File(command[2]).name.removeSuffix(".tar.gz")), "bin/node")
                file(File(command[command.indexOf("-C") + 1], File(command[2]).name.removeSuffix(".tar.gz")), "lib/node_modules/npm/bin/npm-cli.js")
                0 to ""
            } else defaultAnswer(command, dir)
        }
    }

    @Test
    fun `downloadNode fetches the archive of another version and the list of its checksums, checks it, and unpacks it once into the Gradle user home`() {
        val archive = "node-v24.15.0-linux-x64.tar.gz"
        val bytes = "an archive".toByteArray()
        served["https://nodejs.org/dist/v24.15.0/$archive"] = bytes
        served["https://nodejs.org/dist/v24.15.0/SHASUMS256.txt"] = "${sha256(bytes)}  $archive\n".toByteArray()
        unpacking()

        val node = tool(settings(downloadNode = true, nodeVersion = "24.15.0")).node()
        tool(settings(downloadNode = true, nodeVersion = "24.15.0", offline = true)).node()

        assertEquals(File(folder, "gradle-home/migace/node/node-v24.15.0-linux-x64/bin/node"), node)
        assertEquals(listOf("https://nodejs.org/dist/v24.15.0/$archive", "https://nodejs.org/dist/v24.15.0/SHASUMS256.txt"), fetched)
        assertEquals(1, played.calls.count { it.startsWith("tar -xzf ") })
        assertFalse(File(folder, "gradle-home/migace/node/downloads").list()!!.any { it.endsWith(".tar.gz") }, "the archive is removed after it is unpacked")
    }

    @Test
    fun `for the Node that the plugin names, the checksum is part of the plugin - no list is fetched`() {
        val archive = "node-v${Node.DEFAULT_VERSION}-linux-x64.tar.gz"
        served["https://nodejs.org/dist/v${Node.DEFAULT_VERSION}/$archive"] = "not the archive of the Node project".toByteArray()

        val message = failure { tool(settings(downloadNode = true)).node() }

        assertEquals(listOf("https://nodejs.org/dist/v${Node.DEFAULT_VERSION}/$archive"), fetched)
        assertEquals("The archive https://nodejs.org/dist/v${Node.DEFAULT_VERSION}/$archive has the SHA-256 ${sha256("not the archive of the Node project".toByteArray())}, " +
            "but the plugin names 978978a635eef872fa68beae09f0aad0bbbae6757e444da80b570964a97e62a3. Nothing was unpacked.", message)
    }

    @Test
    fun `a checksum that differs fails the build and leaves nothing unpacked and no archive`() {
        val archive = "node-v24.15.0-linux-x64.tar.gz"
        served["https://nodejs.org/dist/v24.15.0/$archive"] = "tampered".toByteArray()
        served["https://nodejs.org/dist/v24.15.0/SHASUMS256.txt"] = "${sha256("the real one".toByteArray())}  $archive\n".toByteArray()
        unpacking()

        val message = failure { tool(settings(downloadNode = true, nodeVersion = "24.15.0")).node() }

        assertEquals("The archive https://nodejs.org/dist/v24.15.0/$archive has the SHA-256 ${sha256("tampered".toByteArray())}, " +
            "but https://nodejs.org/dist/v24.15.0/SHASUMS256.txt names ${sha256("the real one".toByteArray())}. Nothing was unpacked.", message)
        assertEquals(0, played.calls.count { it.startsWith("tar ") })
        assertFalse(File(folder, "gradle-home/migace/node/node-v24.15.0-linux-x64").exists())
        assertEquals(emptyList<String>(), File(folder, "gradle-home/migace/node/downloads").list()!!.toList())
    }

    // M7.9-AC-C3
    @Test
    fun `nodeDistUrl names a mirror - the Node that the plugin names is fetched there and checked against the checksum of the plugin`() {
        val archive = "node-v${Node.DEFAULT_VERSION}-darwin-arm64.tar.gz"
        served["https://mirror.example.org/node/v${Node.DEFAULT_VERSION}/$archive"] = "from the mirror".toByteArray()

        val message = failure { tool(settings(downloadNode = true, nodeDistUrl = "https://mirror.example.org/node/", osName = "Mac OS X", osArch = "aarch64")).node() }

        assertEquals(listOf("https://mirror.example.org/node/v${Node.DEFAULT_VERSION}/$archive"), fetched)
        assertTrue(message.startsWith("The archive https://mirror.example.org/node/v${Node.DEFAULT_VERSION}/$archive has the SHA-256 ${sha256("from the mirror".toByteArray())}, but the plugin names "), message)
    }

    // M7.9-AC-C3
    @Test
    fun `a mirror with another Node than the one of the plugin needs nodeChecksum - the build stops before any download and names the setting`() {
        val message = failure { tool(settings(downloadNode = true, nodeVersion = "24.15.0", nodeDistUrl = "https://mirror.example.org/node/")).node() }

        assertEquals("nodeDistUrl names another place than the Node project, and nodeVersion names 24.15.0, of which the plugin has no checksum: " +
            "the list of checksums would come from the same place as the archive. Set migace { nodeChecksum = \"<the SHA-256 of node-v24.15.0-linux-x64.tar.gz>\" }.", message)
        assertEquals(emptyList<String>(), fetched)
        assertEquals(emptyList<String>(), played.calls.filter { it.startsWith("tar ") })
    }

    // M7.9-AC-C2
    @Test
    fun `nodeChecksum pins the archive - it must have it, whatever the version and the address, and no list is fetched`() {
        unpacking()
        val bytes = "a pinned archive".toByteArray()
        served["https://mirror.example.org/node/v24.15.0/node-v24.15.0-linux-x64.tar.gz"] = bytes
        served["https://nodejs.org/dist/v24.16.0/node-v24.16.0-linux-x64.tar.gz"] = bytes
        served["https://nodejs.org/dist/v${Node.DEFAULT_VERSION}/node-v${Node.DEFAULT_VERSION}-linux-x64.tar.gz"] = bytes

        // From a mirror, from the Node project, and the version of the plugin, whose own checksum does not count then. Capital letters are the same digits.
        tool(settings(downloadNode = true, nodeVersion = "24.15.0", nodeDistUrl = "https://mirror.example.org/node/", nodeChecksum = sha256(bytes))).node()
        tool(settings(downloadNode = true, nodeVersion = "24.16.0", nodeChecksum = sha256(bytes).uppercase())).node()
        tool(settings(downloadNode = true, nodeChecksum = sha256(bytes))).node()

        assertEquals(listOf("https://mirror.example.org/node/v24.15.0/node-v24.15.0-linux-x64.tar.gz", "https://nodejs.org/dist/v24.16.0/node-v24.16.0-linux-x64.tar.gz",
            "https://nodejs.org/dist/v${Node.DEFAULT_VERSION}/node-v${Node.DEFAULT_VERSION}-linux-x64.tar.gz"), fetched)
        assertEquals(3, played.calls.count { it.startsWith("tar -xzf ") })
    }

    // M7.9-AC-C2
    @Test
    fun `an archive that does not have the nodeChecksum fails the build and leaves nothing unpacked, also when the list of the Node project would name it`() {
        val archive = "node-v24.15.0-linux-x64.tar.gz"
        val bytes = "another archive".toByteArray()
        served["https://nodejs.org/dist/v24.15.0/$archive"] = bytes
        served["https://nodejs.org/dist/v24.15.0/SHASUMS256.txt"] = "${sha256(bytes)}  $archive\n".toByteArray()
        unpacking()

        val message = failure { tool(settings(downloadNode = true, nodeVersion = "24.15.0", nodeChecksum = "ab".repeat(32))).node() }

        assertEquals("The archive https://nodejs.org/dist/v24.15.0/$archive has the SHA-256 ${sha256(bytes)}, but nodeChecksum names ${"ab".repeat(32)}. Nothing was unpacked.", message)
        assertEquals(listOf("https://nodejs.org/dist/v24.15.0/$archive"), fetched)
        assertEquals(0, played.calls.count { it.startsWith("tar ") })
        assertFalse(File(folder, "gradle-home/migace/node/node-v24.15.0-linux-x64").exists())
    }

    // M7.9-AC-C2
    @Test
    fun `a nodeChecksum that is no SHA-256 is named before any download`() {
        for (wrong in listOf("abc", "sha256:${"ab".repeat(32)}", "zz".repeat(32))) {
            assertEquals("nodeChecksum takes the SHA-256 of the archive of Node, 64 hexadecimal digits; \"$wrong\" is none.",
                failure { tool(settings(downloadNode = true, nodeVersion = "24.15.0", nodeChecksum = wrong)).node() })
        }
        assertEquals(emptyList<String>(), fetched)
    }

    @Test
    fun `an archive that cannot be fetched, and a list without the archive, are named with the way to a mirror`() {
        assertEquals("https://nodejs.org/dist/v24.15.0/node-v24.15.0-linux-x64.tar.gz could not be downloaded: 404 Not Found. " +
            "For a mirror of the downloads of the Node project, set migace { nodeDistUrl = … }.", failure { tool(settings(downloadNode = true, nodeVersion = "24.15.0")).node() })

        served["https://nodejs.org/dist/v24.15.0/node-v24.15.0-linux-x64.tar.gz"] = "x".toByteArray()
        served["https://nodejs.org/dist/v24.15.0/SHASUMS256.txt"] = "abc  another-file.tar.gz\n".toByteArray()
        assertEquals("https://nodejs.org/dist/v24.15.0/SHASUMS256.txt does not list node-v24.15.0-linux-x64.tar.gz. Nothing was unpacked.",
            failure { tool(settings(downloadNode = true, nodeVersion = "24.15.0")).node() })
    }

    // M9.3-AC-18
    @Test
    fun `offline, a Node that is not downloaded yet is named, and nothing is fetched`() {
        assertEquals("Gradle is offline, and Node 22.22.2 is not downloaded yet. Run the build once without --offline, or use a Node of the computer.",
            failure { tool(settings(downloadNode = true, offline = true)).node() })
        assertEquals(emptyList<String>(), fetched)
    }

    @Test
    fun `on Windows the archive is a zip, which the plugin unpacks itself`() {
        val archive = "node-v24.15.0-win-x64.zip"
        val zipped = java.io.ByteArrayOutputStream().also { bytes ->
            java.util.zip.ZipOutputStream(bytes).use { zip ->
                zip.putNextEntry(java.util.zip.ZipEntry("node-v24.15.0-win-x64/node.exe")); zip.write("node".toByteArray()); zip.closeEntry()
                zip.putNextEntry(java.util.zip.ZipEntry("node-v24.15.0-win-x64/node_modules/npm/bin/npm-cli.js")); zip.write("npm".toByteArray()); zip.closeEntry()
            }
        }.toByteArray()
        served["https://nodejs.org/dist/v24.15.0/$archive"] = zipped
        served["https://nodejs.org/dist/v24.15.0/SHASUMS256.txt"] = "${sha256(zipped)}  $archive\n".toByteArray()

        val node = tool(settings(downloadNode = true, nodeVersion = "24.15.0", osName = "Windows 11")).node()

        assertEquals(File(folder, "gradle-home/migace/node/node-v24.15.0-win-x64/node.exe"), node)
        assertEquals("npm", File(folder, "gradle-home/migace/node/node-v24.15.0-win-x64/node_modules/npm/bin/npm-cli.js").readText())
        assertEquals(0, played.calls.count { it.startsWith("tar ") })
    }

    @Test
    fun `a zip with entries for its folders is unpacked too`() {
        val archive = "node-v24.15.0-win-x64.zip"
        val zipped = java.io.ByteArrayOutputStream().also { bytes ->
            java.util.zip.ZipOutputStream(bytes).use { zip ->
                zip.putNextEntry(java.util.zip.ZipEntry("node-v24.15.0-win-x64/")); zip.closeEntry()
                zip.putNextEntry(java.util.zip.ZipEntry("node-v24.15.0-win-x64/empty/")); zip.closeEntry()
                zip.putNextEntry(java.util.zip.ZipEntry("node-v24.15.0-win-x64/node.exe")); zip.write("node".toByteArray()); zip.closeEntry()
            }
        }.toByteArray()
        served["https://nodejs.org/dist/v24.15.0/$archive"] = zipped
        served["https://nodejs.org/dist/v24.15.0/SHASUMS256.txt"] = "${sha256(zipped)}  $archive\n".toByteArray()

        tool(settings(downloadNode = true, nodeVersion = "24.15.0", osName = "Windows 11")).node()

        assertTrue(File(folder, "gradle-home/migace/node/node-v24.15.0-win-x64/empty").isDirectory)
        assertEquals("node", File(folder, "gradle-home/migace/node/node-v24.15.0-win-x64/node.exe").readText())
    }

    @Test
    fun `an archive that tar cannot unpack is named with what tar said, and nothing of it stays`() {
        val archive = "node-v24.15.0-linux-x64.tar.gz"
        val bytes = "no archive".toByteArray()
        served["https://nodejs.org/dist/v24.15.0/$archive"] = bytes
        served["https://nodejs.org/dist/v24.15.0/SHASUMS256.txt"] = "${sha256(bytes)}  $archive\n".toByteArray()
        played.answer = { command, dir -> if (command[0] == "tar") 2 to "tar: not in gzip format\n" else defaultAnswer(command, dir) }

        assertEquals("The archive $archive could not be unpacked with tar (exit code 2): tar: not in gzip format",
            failure { tool(settings(downloadNode = true, nodeVersion = "24.15.0")).node() })
        assertFalse(File(folder, "gradle-home/migace/node/node-v24.15.0-linux-x64").exists())
        assertEquals(emptyList<String>(), File(folder, "gradle-home/migace/node/downloads").list()!!.toList())
    }

    @Test
    fun `an entry of a zip that would leave the folder is refused`() {
        val archive = "node-v24.15.0-win-x64.zip"
        val zipped = java.io.ByteArrayOutputStream().also { bytes ->
            java.util.zip.ZipOutputStream(bytes).use { zip -> zip.putNextEntry(java.util.zip.ZipEntry("../outside.txt")); zip.write("x".toByteArray()); zip.closeEntry() }
        }.toByteArray()
        served["https://nodejs.org/dist/v24.15.0/$archive"] = zipped
        served["https://nodejs.org/dist/v24.15.0/SHASUMS256.txt"] = "${sha256(zipped)}  $archive\n".toByteArray()

        assertEquals("The archive $archive has the entry ../outside.txt, which would be unpacked outside its folder. Nothing was unpacked.",
            failure { tool(settings(downloadNode = true, nodeVersion = "24.15.0", osName = "Windows 11")).node() })
        assertFalse(Files.exists(File(folder, "gradle-home/migace/node/outside.txt").toPath()))
        assertFalse(File(folder, "gradle-home/migace/node/node-v24.15.0-win-x64").exists())
    }
}
