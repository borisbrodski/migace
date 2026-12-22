package org.openbrod.migace.gradle

import com.sun.net.httpserver.HttpServer
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.net.InetSocketAddress
import java.util.concurrent.TimeUnit
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.Timeout
import org.junit.jupiter.api.io.TempDir

/** The programs and the downloads of the computer, with the Java of the test as the program and a server in the test. */
class SystemProgramsTest {

    @TempDir
    lateinit var folder: File

    private val java = File(System.getProperty("java.home"), "bin/java" + if (System.getProperty("os.name").startsWith("Windows")) ".exe" else "").path
    private var server: HttpServer? = null

    @AfterEach
    fun stopTheServer() {
        server?.stop(0)
    }

    @Test
    @Timeout(value = 1, unit = TimeUnit.MINUTES)
    fun `a program runs in its folder, its output and its errors come apart, it is asked nothing, and its exit code is the answer`() {
        // A program in one source file: it says where it runs and what it read, complains, and ends with 3.
        File(folder, "Asked.java").writeText("""
            public class Asked {
                public static void main(String[] arguments) throws Exception {
                    System.out.println(arguments[0] + " in " + new java.io.File("").getAbsoluteFile().getName() + ", read " + System.in.read());
                    System.err.println("a complaint");
                    System.exit(3);
                }
            }
        """.trimIndent())
        val output = ByteArrayOutputStream()
        val errors = ByteArrayOutputStream()

        val code = SystemPrograms.run(listOf(java, "Asked.java", "started"), folder, output, errors)

        assertEquals(3, code)
        assertEquals("started in ${folder.name}, read -1", output.toString().trim())
        assertEquals("a complaint", errors.toString().trim())
    }

    @Test
    fun `a program that cannot be started is named`() {
        val failure = assertThrows(MigAceException::class.java) {
            SystemPrograms.run(listOf("no-such-program-of-migace", "--version"), folder, ByteArrayOutputStream(), ByteArrayOutputStream())
        }

        assertTrue(failure.message!!.startsWith("no-such-program-of-migace could not be started: "), failure.message)
    }

    private fun serving(files: Map<String, String>): String {
        val started = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        started.createContext("/") { exchange ->
            val body = files[exchange.requestURI.path]?.toByteArray()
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

    @Test
    fun `a download writes what the server sends into the file`() {
        val address = serving(mapOf("/dist/SHASUMS256.txt" to "abc  node.tar.gz\n"))
        val target = File(folder, "sums.txt")

        UrlDownloads.fetch("$address/dist/SHASUMS256.txt", target)

        assertEquals("abc  node.tar.gz\n", target.readText())
    }

    @Test
    fun `a download that the server refuses fails with its answer and writes no file`() {
        val address = serving(emptyMap())
        val target = File(folder, "sums.txt")

        val failure = assertThrows(IOException::class.java) { UrlDownloads.fetch("$address/dist/SHASUMS256.txt", target) }

        assertEquals("the server answered 404 Not Found", failure.message)
        assertFalse(target.exists())
    }

    @Test
    fun `a mirror can be a folder of the computer`() {
        File(folder, "SHASUMS256.txt").writeText("abc  node.tar.gz\n")
        val target = File(folder, "sums.txt")

        UrlDownloads.fetch(File(folder, "SHASUMS256.txt").toURI().toString(), target)

        assertEquals("abc  node.tar.gz\n", target.readText())
    }
}
