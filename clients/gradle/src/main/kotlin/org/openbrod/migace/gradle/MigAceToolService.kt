package org.openbrod.migace.gradle

import java.io.File
import java.io.OutputStream
import org.gradle.api.file.DirectoryProperty
import org.gradle.api.logging.Logging
import org.gradle.api.provider.Property
import org.gradle.api.services.BuildService
import org.gradle.api.services.BuildServiceParameters

/**
 * The command mig for every task of a build. One build has one tool: the Node is looked for once, and the package
 * is installed once, also when several projects of the build use the plugin.
 */
abstract class MigAceToolService : BuildService<MigAceToolService.Parameters> {

    interface Parameters : BuildServiceParameters {
        val toolDir: DirectoryProperty
        val version: Property<String>
        val toolPackage: Property<String>
        val registry: Property<String>
        val nodeHome: DirectoryProperty
        val downloadNode: Property<Boolean>
        val nodeVersion: Property<String>
        val nodeDistUrl: Property<String>
        val nodeChecksum: Property<String>
        val packageManager: Property<String>
        val pnpmVersion: Property<String>
        val offline: Property<Boolean>
        val gradleUserHome: DirectoryProperty
        val path: Property<String>
    }

    /** What the build says about the tool, and what is known about the computer of the build. */
    internal fun settings() = ToolSettings(
        toolDir = parameters.toolDir.get().asFile, version = parameters.version.get(), toolPackage = parameters.toolPackage.orNull, registry = parameters.registry.orNull,
        nodeHome = parameters.nodeHome.orNull?.asFile, downloadNode = parameters.downloadNode.get(), nodeVersion = parameters.nodeVersion.orNull,
        nodeDistUrl = parameters.nodeDistUrl.orNull, nodeChecksum = parameters.nodeChecksum.orNull, packageManager = parameters.packageManager.get(), pnpmVersion = parameters.pnpmVersion.orNull,
        offline = parameters.offline.get(), gradleUserHome = parameters.gradleUserHome.get().asFile, path = parameters.path.getOrElse(""),
        osName = System.getProperty("os.name"), osArch = System.getProperty("os.arch"),
    )

    private val tool: Tool by lazy {
        val logger = Logging.getLogger(MigAceToolService::class.java)
        Tool(settings(), SystemPrograms, UrlDownloads) { logger.lifecycle(it) }
    }

    /** Runs a command of mig in a project folder. Two tasks never install the tool at the same time. */
    open fun run(command: String, arguments: List<String>, projectDir: File, output: OutputStream, errors: OutputStream): Int {
        synchronized(this) { tool.mig() }
        return tool.run(command, arguments, projectDir, output, errors)
    }
}
