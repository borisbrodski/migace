package org.openbrod.migace.gradle

import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.io.OutputStream
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.security.MessageDigest
import java.util.zip.ZipInputStream

/** Runs programs. The plugin starts Node, npm, pnpm and tar through this. */
interface Programs {
    /** Runs a program to its end and gives its exit code. What it prints goes to the two streams as it comes. */
    fun run(command: List<String>, workingDir: File, output: OutputStream, errors: OutputStream): Int
}

/** Fetches files from an address. */
interface Downloads {
    @Throws(IOException::class)
    fun fetch(url: String, target: File)
}

/** What a build says about the tool, and what the plugin knows about the computer of the build. */
data class ToolSettings(
    /** Where the npm package is installed: `build/migace/tool/` of the root project. */
    val toolDir: File,
    /** The version of MIG-Ace, which is the version of the plugin. */
    val version: String,
    /** What is installed, as npm takes it: another version, or a file. Without it, `migace@<version>`. */
    val toolPackage: String?,
    val registry: String?,
    val nodeHome: File?,
    val downloadNode: Boolean,
    val nodeVersion: String?,
    val nodeDistUrl: String?,
    /** The SHA-256 that the downloaded archive must have. Without it, the checksum of the plugin or of the list of the Node project counts. */
    val nodeChecksum: String?,
    val packageManager: String,
    val pnpmVersion: String?,
    val offline: Boolean,
    val gradleUserHome: File,
    /** The PATH of the build. */
    val path: String,
    val osName: String,
    val osArch: String,
)

/**
 * The command mig for a build: it finds or downloads a Node, installs the npm package once, and runs a command.
 * Every download and every install goes through this class, which fetches nothing when Gradle is offline.
 */
class Tool(private val settings: ToolSettings, private val programs: Programs, private val downloads: Downloads, private val log: (String) -> Unit) {

    companion object {
        /** The pnpm that the plugin installs when a build asks for pnpm and the computer has none. */
        const val PNPM_VERSION = "12.30.1"

        private const val WAYS_TO_A_NODE = "or name one with migace { nodeHome = … }, or let the plugin download one with migace { downloadNode = true }."
        private const val TOOL_MANIFEST = "{\n  \"name\": \"migace-tool\",\n  \"private\": true\n}\n"
        private const val PNPM_MANIFEST = "{\n  \"name\": \"migace-pnpm\",\n  \"private\": true\n}\n"
        private val LOCKED = Regex(""""node_modules/([^"]+)":\s*\{\s*"version":\s*"([^"]+)"""")
    }

    private val windows = settings.osName.lowercase().startsWith("windows")
    private val source = settings.toolPackage ?: "migace@${settings.version}"
    private var checkedNode: File? = null

    /** The Node of the build, checked: the one that the build names, the one that the plugin downloads, or the first on the PATH. */
    fun node(): File {
        checkedNode?.let { return it }
        val found = when {
            settings.nodeHome != null -> inHome(settings.nodeHome)
                ?: throw MigAceException("migace { nodeHome } names ${settings.nodeHome}, which has no ${if (windows) "node.exe" else "bin/node"}.")
            settings.downloadNode -> inHome(downloaded())!!
            else -> onPath(if (windows) listOf("node.exe") else listOf("node"))
                ?: throw MigAceException("MIG-Ace needs Node ${Node.NEEDED} or newer, and the PATH of this build has none. Install Node, $WAYS_TO_A_NODE")
        }
        settings.toolDir.mkdirs()
        val (code, answer) = answerOf(listOf(found.path, "-p", "process.version + ' ' + process.execPath"), settings.toolDir)
        if (code != 0) {
            throw MigAceException("$found could not be asked for its version (exit code $code): ${answer.trim()}")
        }
        val version = answer.trim().substringBefore(' ')
        Node.problemOf(version, found.path)?.let { throw MigAceException("$it Install a newer Node, $WAYS_TO_A_NODE") }
        // A node on the PATH may only start another one. The real one has its npm next to it.
        val real = File(answer.trim().substringAfter(' ', ""))
        return (if (real.isFile) real else found).also { checkedNode = it }
    }

    /** The command line that starts mig: the Node and the entry of the installed package. The package is installed when it is not there. */
    fun mig(): List<String> {
        if (settings.packageManager != "npm" && settings.packageManager != "pnpm") {
            throw MigAceException("migace { packageManager } is \"${settings.packageManager}\". The plugin knows \"npm\" and \"pnpm\".")
        }
        val node = node()
        val entry = File(settings.toolDir, "node_modules/migace/bin/mig.mjs")
        val marker = File(settings.toolDir, "installed.txt")
        val wanted = "$source\n${settings.packageManager}\n"
        if (!entry.isFile || !marker.isFile || marker.readText() != wanted) {
            if (settings.offline) {
                throw MigAceException("Gradle is offline, and the npm package $source is not installed in ${settings.toolDir} yet. Run the build once without --offline.")
            }
            marker.delete()
            install(node)
            marker.writeText(wanted)
        }
        return listOf(node.path, entry.path)
    }

    /** Runs a command of mig in a project folder and gives its exit code. */
    fun run(command: String, arguments: List<String>, projectDir: File, output: OutputStream, errors: OutputStream): Int =
        programs.run(mig() + command + arguments, projectDir, output, errors)

    private fun install(node: File) {
        settings.toolDir.mkdirs()
        val manifest = File(settings.toolDir, "package.json")
        if (!manifest.isFile) {
            manifest.writeText(TOOL_MANIFEST)
        }
        log("Installing the npm package $source into ${settings.toolDir}")
        val registry = settings.registry?.let { listOf("--registry", it) } ?: emptyList()
        if (settings.packageManager == "npm") {
            installing("npm", npm(node) + listOf("install", "--no-audit", "--no-fund", "--ignore-scripts", "--save-exact") + registry + source, settings.toolDir)
            return
        }
        val pnpm = pnpm(node, registry)
        installing("pnpm", pnpm + listOf("add", "--save-exact", "--ignore-scripts") + registry + source, settings.toolDir)
        val locked = lockOfThePackage()
        if (differing(locked) != null) {
            // pnpm does not read the lock that a package brings. The versions of that lock are pinned, and pnpm installs again.
            val overrides = locked.entries.joinToString(",\n") { "      \"${it.key}\": \"${it.value}\"" }
            manifest.writeText(manifest.readText().trimEnd().removeSuffix("}").trimEnd() + ",\n  \"pnpm\": {\n    \"overrides\": {\n$overrides\n    }\n  }\n}\n")
            installing("pnpm", pnpm + "install", settings.toolDir)
            differing(locked)?.let {
                throw MigAceException("pnpm installed ${it.key} in another version than ${it.value}, which the lock of the package migace names. " +
                    "The versions of the lock are the ones that MIG-Ace was tested with.")
            }
        }
    }

    private fun installing(manager: String, command: List<String>, dir: File) {
        val (code, said) = answerOf(command, dir)
        if (code != 0) {
            val what = command.last().takeIf { it != "install" } ?: source
            throw MigAceException("The npm package $what could not be installed into $dir: $manager ended with exit code $code. " +
                "If this build cannot reach the registry of npm, name another one with migace { registry = … }.\n${said.trim()}")
        }
    }

    /** npm as the Node project ships it next to the Node, started through the Node; or else the npm of the PATH. */
    private fun npm(node: File): List<String> {
        val shipped = if (windows) File(node.parentFile, "node_modules/npm/bin/npm-cli.js") else File(node.parentFile.parentFile, "lib/node_modules/npm/bin/npm-cli.js")
        if (shipped.isFile) {
            return listOf(node.path, shipped.path)
        }
        return onPath(if (windows) listOf("npm.cmd") else listOf("npm"))?.let(::startable)
            ?: throw MigAceException("The Node at $node has no npm, and the PATH of this build has none. MIG-Ace installs its package with npm.")
    }

    /** The pnpm of the PATH, or the one that the plugin has installed, or one that it installs now with npm. */
    private fun pnpm(node: File, registry: List<String>): List<String> {
        onPath(if (windows) listOf("pnpm.cmd", "pnpm.exe") else listOf("pnpm"))?.let { return startable(it) }
        val dir = File(settings.toolDir, "pnpm")
        // The entry that Node runs: bin/pnpm.mjs from pnpm 11 on, bin/pnpm.cjs before.
        val own = { listOf("pnpm.mjs", "pnpm.cjs").map { File(dir, "node_modules/pnpm/bin/$it") }.firstOrNull { it.isFile } }
        if (own() == null) {
            dir.mkdirs()
            // A project of its own: without a package.json, npm installs into the nearest folder above that has one.
            File(dir, "package.json").writeText(PNPM_MANIFEST)
            val wanted = "pnpm@${settings.pnpmVersion ?: PNPM_VERSION}"
            installing("npm", npm(node) + listOf("install", "--no-audit", "--no-fund", "--ignore-scripts", "--save-exact") + registry + wanted, dir)
            if (own() == null) {
                throw MigAceException("npm installed $wanted into $dir, but it has neither bin/pnpm.mjs nor bin/pnpm.cjs. Name another version with migace { pnpmVersion = … }.")
            }
        }
        return listOf(node.path, own()!!.path)
    }

    /** The versions that the lock of the installed package names, by the names of the packages. */
    private fun lockOfThePackage(): Map<String, String> {
        val lock = File(settings.toolDir, "node_modules/migace/npm-shrinkwrap.json")
        return if (lock.isFile) LOCKED.findAll(lock.readText()).associate { it.groupValues[1].substringAfterLast("node_modules/") to it.groupValues[2] }.toSortedMap() else emptyMap()
    }

    /**
     * The first package that pnpm has in another version than the lock names. pnpm keeps every package in a folder of
     * its own in `node_modules/.pnpm`, with the package and what it needs under `node_modules` there. The version is
     * read from the `package.json` of the package: the name of the folder has it too, but on Windows pnpm cuts long names.
     */
    private fun differing(locked: Map<String, String>): Map.Entry<String, String>? {
        val stored = File(settings.toolDir, "node_modules/.pnpm").listFiles()?.toList() ?: emptyList()
        return locked.entries.firstOrNull { (name, version) ->
            val inTheVersion = Regex(""""version"\s*:\s*"${Regex.escape(version)}"""")
            stored.map { File(it, "node_modules/$name/package.json") }.filter { it.isFile }.any { !inTheVersion.containsMatchIn(it.readText()) }
        }
    }

    /** A script of Windows is started by its command processor. */
    private fun startable(program: File): List<String> = if (windows && program.name.endsWith(".cmd")) listOf("cmd", "/c", program.path) else listOf(program.path)

    private fun inHome(home: File): File? = File(home, if (windows) "node.exe" else "bin/node").takeIf { it.isFile }

    private fun onPath(names: List<String>): File? =
        settings.path.split(File.pathSeparator).filter { it.isNotEmpty() }.firstNotNullOfOrNull { dir -> names.map { File(dir, it) }.firstOrNull { it.isFile } }

    private fun answerOf(command: List<String>, dir: File): Pair<Int, String> {
        val said = ByteArrayOutputStream()
        val code = programs.run(command, dir, said, said)
        return code to said.toString(Charsets.UTF_8.name())
    }

    /**
     * The folder of the Node that the plugin downloads: in the Gradle user home, once for every project. The archive
     * is checked against its SHA-256 before anything is unpacked, and it is unpacked beside its place and then moved,
     * so that a folder that is there is whole.
     */
    private fun downloaded(): File {
        val version = settings.nodeVersion ?: Node.DEFAULT_VERSION
        val archive = Node.archiveOf(version, settings.osName, settings.osArch)
        val home = File(settings.gradleUserHome, "migace/node")
        val target = File(home, archive.removeSuffix(".tar.gz").removeSuffix(".zip"))
        if (inHome(target) != null) {
            return target
        }
        if (settings.offline) {
            throw MigAceException("Gradle is offline, and Node $version is not downloaded yet. Run the build once without --offline, or use a Node of the computer.")
        }
        val pinned = settings.nodeChecksum?.lowercase()
        if (pinned != null && !Regex("[0-9a-f]{64}").matches(pinned)) {
            throw MigAceException("nodeChecksum takes the SHA-256 of the archive of Node, 64 hexadecimal digits; \"${settings.nodeChecksum}\" is none.")
        }
        // A list of checksums from the place of the archive says nothing about the archive: who can change one can change both.
        if (pinned == null && settings.nodeDistUrl != null && version != Node.DEFAULT_VERSION) {
            throw MigAceException("nodeDistUrl names another place than the Node project, and nodeVersion names $version, of which the plugin has no checksum: " +
                "the list of checksums would come from the same place as the archive. Set migace { nodeChecksum = \"<the SHA-256 of $archive>\" }.")
        }
        val base = "${(settings.nodeDistUrl ?: Node.DIST_URL).trimEnd('/')}/v$version"
        val folder = File(home, "downloads").apply { mkdirs() }
        val file = File(folder, archive)
        val unpacking = File(home, "unpacking-${target.name}")
        try {
            log("Downloading $base/$archive")
            fetch("$base/$archive", file)
            val (expected, namedBy) = if (pinned != null) {
                pinned to "nodeChecksum"
            } else if (version == Node.DEFAULT_VERSION) {
                Node.checksumOf(Node.KNOWN_CHECKSUMS, archive) to "the plugin"
            } else {
                val list = File(folder, "$archive.SHASUMS256.txt")
                try {
                    fetch("$base/SHASUMS256.txt", list)
                    Node.checksumOf(list.readText(), archive) to "$base/SHASUMS256.txt"
                } finally {
                    list.delete()
                }
            }
            if (expected == null) {
                throw MigAceException("$namedBy does not list $archive. Nothing was unpacked.")
            }
            val actual = MessageDigest.getInstance("SHA-256").digest(file.readBytes()).joinToString("") { "%02x".format(it) }
            if (actual != expected) {
                throw MigAceException("The archive $base/$archive has the SHA-256 $actual, but $namedBy names $expected. Nothing was unpacked.")
            }
            unpacking.deleteRecursively()
            unpacking.mkdirs()
            if (archive.endsWith(".zip")) {
                unzip(file, unpacking)
            } else {
                val (code, said) = answerOf(listOf("tar", "-xzf", file.path, "-C", unpacking.path), folder)
                if (code != 0) {
                    throw MigAceException("The archive $archive could not be unpacked with tar (exit code $code): ${said.trim()}")
                }
            }
            Files.move(File(unpacking, target.name).toPath(), target.toPath(), StandardCopyOption.ATOMIC_MOVE)
            return target
        } finally {
            file.delete()
            unpacking.deleteRecursively()
        }
    }

    private fun fetch(url: String, target: File) {
        try {
            downloads.fetch(url, target)
        } catch (failure: IOException) {
            throw MigAceException("$url could not be downloaded: ${failure.message}. For a mirror of the downloads of the Node project, set migace { nodeDistUrl = … }.", failure)
        }
    }

    private fun unzip(archive: File, into: File) {
        ZipInputStream(archive.inputStream().buffered()).use { zip ->
            generateSequence { zip.nextEntry }.forEach { entry ->
                val file = File(into, entry.name)
                if (!file.canonicalPath.startsWith(into.canonicalPath + File.separator)) {
                    throw MigAceException("The archive ${archive.name} has the entry ${entry.name}, which would be unpacked outside its folder. Nothing was unpacked.")
                }
                if (entry.isDirectory) {
                    file.mkdirs()
                } else {
                    file.parentFile.mkdirs()
                    file.outputStream().use { zip.copyTo(it) }
                }
            }
        }
    }
}
