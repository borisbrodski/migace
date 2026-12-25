// The Gradle plugin of MIG-Ace: it runs the command mig of the npm package "migace" as tasks of a build, and puts
// the migration script into the resources of the application. It is written in Kotlin and has no dependency
// besides Gradle itself.
import org.jetbrains.kotlin.gradle.dsl.JvmTarget
import org.jetbrains.kotlin.gradle.dsl.KotlinVersion

plugins {
    `java-gradle-plugin`
    `maven-publish`
    jacoco
    id("org.jetbrains.kotlin.jvm") version "1.9.24"
    id("info.solidsoft.pitest") version "1.15.0"
}

group = "org.openbrod.migace"
// One version for every artifact: version.txt at the root of the repository. Between two releases it is a snapshot.
version = file("../../version.txt").readText().trim().replace("-dev", "-SNAPSHOT")

repositories {
    mavenCentral()
}

dependencies {
    // The Kotlin that the running Gradle brings: the plugin must not bring another one into a build.
    compileOnly(kotlin("stdlib"))
    testImplementation(kotlin("stdlib"))
    testImplementation(platform("org.junit:junit-bom:5.11.4"))
    testImplementation("org.junit.jupiter:junit-jupiter")
    testRuntimeOnly("org.junit.platform:junit-platform-launcher")
    testImplementation(gradleTestKit())
}

java {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
    withSourcesJar()
    withJavadocJar()
}

kotlin {
    compilerOptions {
        jvmTarget.set(JvmTarget.JVM_17)
        // The oldest supported Gradle, 8.5, brings Kotlin 1.9. The plugin uses nothing newer than 1.8.
        apiVersion.set(KotlinVersion.KOTLIN_1_8)
        languageVersion.set(KotlinVersion.KOTLIN_1_8)
        allWarningsAsErrors.set(true)
    }
}

gradlePlugin {
    plugins {
        create("migace") {
            id = "org.openbrod.migace"
            implementationClass = "org.openbrod.migace.gradle.MigAcePlugin"
            displayName = "MIG-Ace"
            description = "Proves the schema migrations of an application in its build and puts the migration script into its JAR."
        }
    }
}

publishing {
    // The plugin and its marker say what a repository of artifacts asks of a POM. The developers are the owner's to name.
    publications.withType<MavenPublication>().configureEach {
        pom {
            name.set("MIG-Ace Gradle plugin")
            description.set("Proves the schema migrations of an application in its build and puts the migration script into its JAR.")
            url.set("https://migace.openbrod.org")
            licenses {
                license {
                    name.set("Apache License, Version 2.0")
                    url.set("https://www.apache.org/licenses/LICENSE-2.0.txt")
                }
            }
            scm {
                connection.set("scm:git:https://github.com/borisbrodski/migace.git")
                url.set("https://github.com/borisbrodski/migace")
            }
        }
    }
    repositories {
        maven {
            name = "test"
            url = uri(layout.buildDirectory.dir("repository"))
        }
        // The staging folder of the repository, which "npm run stage" fills: a Maven repository as files.
        maven {
            name = "staging"
            url = uri(file("../../build/staging/maven"))
        }
    }
}

// The plugin installs the npm package of its own version: the version is a resource of the plugin, written by the build.
val versionResource by tasks.registering {
    val migaceVersion = file("../../version.txt").readText().trim()
    val folder = layout.buildDirectory.dir("generated/migace-version")
    inputs.property("migaceVersion", migaceVersion)
    outputs.dir(folder)
    doLast {
        folder.get().file("org/openbrod/migace/gradle/plugin.properties").asFile.apply {
            parentFile.mkdirs()
            writeText("version=$migaceVersion\n")
        }
    }
}
sourceSets.main { resources.srcDir(versionResource) }

dependencies {
    testImplementation("org.junit.jupiter:junit-jupiter-params")
}

// The start of an error, and of a build of a test that failed the part that says what went wrong: its output is long.
fun shortened(error: String): String {
    val reason = error.indexOf("What went wrong")
    return error.take(2500) + if (reason > 2500) "\n…\n" + error.substring(reason).take(5000) else ""
}

// A failed test is shown with its error also in a quiet build, as the stages of the repository run it: the workflow
// keeps no report, so the output is all that tells what failed on another system.
tasks.withType<Test>().configureEach {
    addTestListener(object : TestListener {
        override fun beforeSuite(suite: TestDescriptor) = Unit
        override fun afterSuite(suite: TestDescriptor, result: TestResult) = Unit
        override fun beforeTest(test: TestDescriptor) = Unit
        override fun afterTest(test: TestDescriptor, result: TestResult) {
            if (result.resultType == TestResult.ResultType.FAILURE) {
                logger.error("FAILED ${test.className} > ${test.name}\n${result.exceptions.joinToString("\n") { shortened(it.stackTraceToString()) }}")
            }
        }
    })
}

// The unit tests need no Node and no network.
tasks.test {
    useJUnitPlatform { excludeTags("functional", "download") }
}

// What a test needs that builds a small project with Gradle TestKit.
fun Test.forBuilds() {
    testClassesDirs = sourceSets.test.get().output.classesDirs
    classpath = sourceSets.test.get().runtimeClasspath
    val repository = file("../..")
    val migaceVersion = file("../../version.txt").readText().trim()
    systemProperty("migace.repository", repository.absolutePath)
    systemProperty("migace.package", File(repository, "dist/migace-$migaceVersion.tgz").absolutePath)
    systemProperty("migace.gradle.versions", "8.5,9.8.2")
    // The plugin as a build gets it from a Maven repository: the publications of publishToMavenLocal, in a folder of this build.
    dependsOn("publishAllPublicationsToTestRepository")
    systemProperty("migace.plugin.repository", layout.buildDirectory.dir("repository").get().asFile.absolutePath)
    systemProperty("migace.plugin.version", project.version.toString())
    // The download of a host, which a task of the plugin takes by the coordinates of the runner: published by the build of the Java runner.
    systemProperty("migace.runner.repository", File(repository, "clients/java/build/repository").absolutePath)
    systemProperty("migace.testkit", layout.buildDirectory.dir("testkit").get().asFile.absolutePath)
    inputs.file(File(repository, "dist/migace-$migaceVersion.tgz")).withPropertyName("npmPackage").optional()
    inputs.dir(File(repository, "examples/bookshop")).withPropertyName("bookshop")
    // One build of the test project at a time: each starts databases.
    maxParallelForks = 1
}

// The functional tests build a small project with Gradle TestKit, on the oldest and the newest supported Gradle. They
// install the npm package that "npm run package" has built, which asks the npm registry for its dependencies.
val functionalTest by tasks.registering(Test::class) {
    description = "Builds a small Java project with the plugin, with Gradle TestKit."
    group = "verification"
    useJUnitPlatform { includeTags("functional"); excludeTags("download") }
    shouldRunAfter(tasks.test)
    forBuilds()
    testLogging { events("passed", "failed", "skipped") }
}
tasks.check { dependsOn(functionalTest) }

// The one test that downloads from nodejs.org. It is no part of "check": a job of the nightly run starts it.
val downloadTest by tasks.registering(Test::class) {
    description = "Lets the plugin download the Node that it names from nodejs.org, and builds with it."
    group = "verification"
    useJUnitPlatform { includeTags("download") }
    forBuilds()
    testLogging { events("passed", "failed", "skipped") }
}

// Coverage of the unit tests. The functional tests run the plugin inside other builds and are not counted.
tasks.jacocoTestReport {
    dependsOn(tasks.test)
    executionData.setFrom(layout.buildDirectory.file("jacoco/test.exec"))
    reports {
        xml.required.set(true)
        csv.required.set(true)
    }
}

// The limits are the levels that are reached now, on the system that reaches the least: the unit tests reach one or
// two branches fewer on Windows than on Linux, where they are at 95 %. Raise them when the coverage rises.
tasks.jacocoTestCoverageVerification {
    dependsOn(tasks.jacocoTestReport)
    executionData.setFrom(layout.buildDirectory.file("jacoco/test.exec"))
    violationRules {
        rule {
            limit { counter = "LINE"; minimum = "0.98".toBigDecimal() }
            limit { counter = "BRANCH"; minimum = "0.94".toBigDecimal() }
        }
    }
}
tasks.check { dependsOn(tasks.jacocoTestCoverageVerification) }

// Mutation testing with PIT: it changes the compiled code and runs the unit tests against every change.
// A change that no test notices "survives". Run it with "./gradlew pitest"; it is no part of "check".
pitest {
    junit5PluginVersion.set("1.2.1")
    pitestVersion.set("1.17.3")
    targetClasses.set(listOf("org.openbrod.migace.gradle.*"))
    excludedGroups.set(listOf("functional"))
    mutators.set(listOf("DEFAULTS"))
    // The calls that the Kotlin compiler adds by itself, such as the check of a value that cannot be null and the
    // closing of a resource, are no code of the plugin. PIT's own filter for Kotlin is part of a product with a licence.
    avoidCallsTo.set(listOf("kotlin.jvm.internal", "kotlin.io.CloseableKt"))
    threads.set(2)
    outputFormats.set(listOf("HTML", "XML"))
    timestampedReports.set(false)
    // The level that is reached now is 89 %. A build of "pitest" below this fails.
    mutationThreshold.set(85)
    // The test project of Gradle (ProjectBuilder) needs this opening; the task "test" gets it from Gradle itself.
    jvmArgs.set(listOf("--add-opens", "java.base/java.lang=ALL-UNNAMED"))
}
