package org.openbrod.migace.gradle

/** What the plugin knows about Node: the version that MIG-Ace needs, and where the Node project offers a download. */
object Node {

    /** The lowest major version that runs the command mig. */
    const val NEEDED = 22

    /** The Node that the plugin downloads when the build asks for one and names no version. */
    const val DEFAULT_VERSION = "22.22.2"

    /** Where the Node project publishes its versions. */
    const val DIST_URL = "https://nodejs.org/dist"

    /** The checksums of the archives of [DEFAULT_VERSION], as the Node project publishes them in SHASUMS256.txt. */
    val KNOWN_CHECKSUMS: String by lazy {
        Node::class.java.getResourceAsStream("node-checksums.txt")!!.use { it.readBytes().toString(Charsets.UTF_8) }
    }

    private val VERSION = Regex("""v(\d+)\.\d+\.\d+\S*""")

    /** Why a Node cannot run MIG-Ace, from its answer to `--version`, in one sentence; nothing for a Node that can. */
    fun problemOf(answer: String, executable: String): String? {
        val version = VERSION.matchEntire(answer.trim())
            ?: return "$executable did not answer with a version of Node, but with: ${answer.trim()}"
        return if (version.groupValues[1].toInt() >= NEEDED) null
        else "MIG-Ace needs Node $NEEDED or newer. $executable is Node ${answer.trim().removePrefix("v")}."
    }

    /** The file name of the archive of a version, for a system and a processor as Java names them. */
    fun archiveOf(version: String, osName: String, osArch: String): String {
        val os = osName.lowercase()
        val system = when {
            os.startsWith("linux") -> "linux"
            os.startsWith("mac") || os.startsWith("darwin") -> "darwin"
            os.startsWith("windows") -> "win"
            else -> null
        }
        val processor = when (osArch.lowercase()) {
            "amd64", "x86_64" -> "x64"
            "aarch64", "arm64" -> "arm64"
            else -> null
        }
        if (system == null || processor == null) {
            throw MigAceException("The plugin knows no download of Node for the system \"$osName\" with the processor \"$osArch\". " +
                "Install Node $NEEDED or newer, or name one with migace { nodeHome = … }.")
        }
        return "node-v$version-$system-$processor.${if (system == "win") "zip" else "tar.gz"}"
    }

    /** The SHA-256 of an archive in a list of the form of SHASUMS256.txt, or nothing when the list does not have the archive. */
    fun checksumOf(list: String, archive: String): String? =
        list.lineSequence().map { it.trim().split(Regex("""\s+""")) }.firstOrNull { it.size == 2 && it[1] == archive }?.get(0)
}
