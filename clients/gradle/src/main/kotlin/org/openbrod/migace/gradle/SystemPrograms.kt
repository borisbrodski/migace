package org.openbrod.migace.gradle

import java.io.File
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.net.HttpURLConnection
import java.net.URI
import kotlin.concurrent.thread

/** The programs of the computer of the build. */
object SystemPrograms : Programs {

    override fun run(command: List<String>, workingDir: File, output: OutputStream, errors: OutputStream): Int {
        val process = try {
            ProcessBuilder(command).directory(workingDir).start()
        } catch (failure: IOException) {
            throw MigAceException("${command.first()} could not be started: ${failure.message}", failure)
        }
        // No command of a build is asked anything: it sees the end of its input at once.
        process.outputStream.close()
        val pumps = listOf(pump(process.inputStream, output), pump(process.errorStream, errors))
        val code = process.waitFor()
        pumps.forEach { it.join() }
        return code
    }

    private fun pump(from: InputStream, to: OutputStream) = thread(isDaemon = true) {
        from.use { input ->
            val buffer = ByteArray(8192)
            while (true) {
                val read = input.read(buffer)
                if (read < 0) {
                    break
                }
                synchronized(to) {
                    to.write(buffer, 0, read)
                    to.flush()
                }
            }
        }
    }
}

/** Downloads over HTTP and HTTPS. */
object UrlDownloads : Downloads {

    override fun fetch(url: String, target: File) {
        val connection = URI(url).toURL().openConnection()
        connection.connectTimeout = 30_000
        connection.readTimeout = 60_000
        if (connection is HttpURLConnection && connection.responseCode != HttpURLConnection.HTTP_OK) {
            throw IOException("the server answered ${connection.responseCode} ${connection.responseMessage.orEmpty()}".trim())
        }
        connection.getInputStream().use { input -> target.outputStream().use { input.copyTo(it) } }
    }
}
