package org.openbrod.migace.gradle

import org.gradle.api.GradleException

/** What the plugin cannot do, in a sentence that says what is missing and how to set it. */
class MigAceException(message: String, cause: Throwable? = null) : GradleException(message, cause)
