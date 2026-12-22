package org.openbrod.migace.gradle

import org.gradle.api.file.DirectoryProperty
import org.gradle.api.provider.Property

/**
 * `migace { … }` in a build file. The settings of the project itself, such as its schema, are not repeated here:
 * they stay in `migace.yaml`. The names are provisional.
 */
abstract class MigAceExtension {

    /** The project folder of MIG-Ace, with `migace.yaml`, `schema/` and `migrations/`. Default: `src/main/migace/`. */
    abstract val projectDir: DirectoryProperty

    /** The folder of a Node, as the Node project unpacks it. Without it, the Node of the PATH is used. */
    abstract val nodeHome: DirectoryProperty

    /** Lets the plugin download a Node of its own into the Gradle user home, checked against its SHA-256. */
    abstract val downloadNode: Property<Boolean>

    /** The version of the Node to download. Default: the one that the plugin names and has the checksums of. */
    abstract val nodeVersion: Property<String>

    /** Where the Node is downloaded from: a mirror of `https://nodejs.org/dist`. */
    abstract val nodeDistUrl: Property<String>

    /**
     * The SHA-256 that the downloaded archive of Node must have, whatever its version and its address. A mirror with
     * another version than the one of the plugin needs it: the list of checksums would come from the mirror too.
     * The archive is that of the system the build runs on.
     */
    abstract val nodeChecksum: Property<String>

    /** The registry from which the package is installed. Without it, the one that npm is set to. */
    abstract val registry: Property<String>

    /** `npm`, the default, or `pnpm`. */
    abstract val packageManager: Property<String>

    /** The version of pnpm that the plugin installs when the build asks for pnpm and the computer has none. */
    abstract val pnpmVersion: Property<String>

    /** What is installed, as npm takes it: a file of the package, or another version. Default: `migace@<version of the plugin>`. */
    abstract val toolPackage: Property<String>
}
