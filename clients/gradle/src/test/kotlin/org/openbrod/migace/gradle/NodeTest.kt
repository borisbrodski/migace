package org.openbrod.migace.gradle

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

class NodeTest {

    /** M9.3-AC-07 */
    @Test
    fun `a Node older than 22 is a problem in one sentence that names both versions`() {
        assertEquals("MIG-Ace needs Node 22 or newer. /usr/bin/node is Node 20.11.1.", Node.problemOf("v20.11.1\n", "/usr/bin/node"))
        assertEquals("MIG-Ace needs Node 22 or newer. /usr/bin/node is Node 8.0.0.", Node.problemOf("v8.0.0", "/usr/bin/node"))
    }

    @Test
    fun `Node 22 and newer is none`() {
        assertNull(Node.problemOf("v22.0.0\n", "node"))
        assertNull(Node.problemOf("v22.22.2\r\n", "node"))
        assertNull(Node.problemOf("v24.15.0", "node"))
    }

    @Test
    fun `an answer that is no version is a problem that shows the answer`() {
        assertEquals("/opt/tool/node did not answer with a version of Node, but with: hello", Node.problemOf("hello\n", "/opt/tool/node"))
    }

    /** M9.3-AC-14 */
    @Test
    fun `the archive of a Node is named by its version, the system and the processor`() {
        assertEquals("node-v22.22.2-linux-x64.tar.gz", Node.archiveOf("22.22.2", "Linux", "amd64"))
        assertEquals("node-v22.22.2-linux-arm64.tar.gz", Node.archiveOf("22.22.2", "Linux", "aarch64"))
        assertEquals("node-v22.22.2-darwin-arm64.tar.gz", Node.archiveOf("22.22.2", "Mac OS X", "aarch64"))
        assertEquals("node-v22.22.2-darwin-x64.tar.gz", Node.archiveOf("22.22.2", "Mac OS X", "x86_64"))
        assertEquals("node-v24.15.0-win-x64.zip", Node.archiveOf("24.15.0", "Windows 11", "amd64"))
        assertEquals("node-v22.22.2-win-arm64.zip", Node.archiveOf("22.22.2", "Windows Server 2025", "aarch64"))
        // The other names that a Java has for the same systems and processors.
        assertEquals("node-v22.22.2-darwin-arm64.tar.gz", Node.archiveOf("22.22.2", "Darwin", "arm64"))
        assertEquals("node-v22.22.2-linux-x64.tar.gz", Node.archiveOf("22.22.2", "LINUX", "X86_64"))
    }

    @Test
    fun `a system or a processor without an archive of Node is named`() {
        assertEquals("The plugin knows no download of Node for the system \"SunOS\" with the processor \"sparc\". Install Node 22 or newer, or name one with migace { nodeHome = … }.",
            assertThrows(MigAceException::class.java) { Node.archiveOf("22.22.2", "SunOS", "sparc") }.message)
        assertEquals("The plugin knows no download of Node for the system \"SunOS\" with the processor \"amd64\". Install Node 22 or newer, or name one with migace { nodeHome = … }.",
            assertThrows(MigAceException::class.java) { Node.archiveOf("22.22.2", "SunOS", "amd64") }.message)
        assertEquals("The plugin knows no download of Node for the system \"Linux\" with the processor \"riscv64\". Install Node 22 or newer, or name one with migace { nodeHome = … }.",
            assertThrows(MigAceException::class.java) { Node.archiveOf("22.22.2", "Linux", "riscv64") }.message)
    }

    /** M9.3-AC-14 */
    @Test
    fun `the checksum of an archive is read from the list that the Node project publishes with a version`() {
        val list = "db4b275b83736df67533529a18cc55de2549a8329ace6c7bcc68f8d22d3c9000  node-v22.22.2-darwin-arm64.tar.gz\n" +
            "978978a635eef872fa68beae09f0aad0bbbae6757e444da80b570964a97e62a3  node-v22.22.2-linux-x64.tar.gz\n"

        assertEquals("978978a635eef872fa68beae09f0aad0bbbae6757e444da80b570964a97e62a3", Node.checksumOf(list, "node-v22.22.2-linux-x64.tar.gz"))
        assertNull(Node.checksumOf(list, "node-v22.22.2-win-x64.zip"))
        assertNull(Node.checksumOf(list, "linux-x64.tar.gz"))
    }

    /** M9.3-AC-14 */
    @Test
    fun `the checksums of the Node that the plugin names are part of the plugin, for every system it knows`() {
        for (archive in listOf("linux-x64.tar.gz", "linux-arm64.tar.gz", "darwin-x64.tar.gz", "darwin-arm64.tar.gz", "win-x64.zip", "win-arm64.zip")) {
            val checksum = Node.checksumOf(Node.KNOWN_CHECKSUMS, "node-v${Node.DEFAULT_VERSION}-$archive")
            assertEquals(64, checksum?.length, archive)
        }
        assertEquals("978978a635eef872fa68beae09f0aad0bbbae6757e444da80b570964a97e62a3", Node.checksumOf(Node.KNOWN_CHECKSUMS, "node-v22.22.2-linux-x64.tar.gz"))
        assertEquals("22.22.2", Node.DEFAULT_VERSION)
    }
}
