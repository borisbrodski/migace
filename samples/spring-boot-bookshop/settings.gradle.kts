// A sample of its own: it is no part of the build of MIG-Ace and names MIG-Ace only by coordinates and a version.
//
// MIG-Ace is not published yet. Until it is, the sample takes it from a staging folder, which
// "npm run stage" in the repository of MIG-Ace fills:
//   ./gradlew build -PmigaceVersion=0.1.0-SNAPSHOT -PmigaceStaging=/path/to/migace/build/staging
// After the first release the property migaceStaging and the two "maven { … }" lines below go away.
pluginManagement {
    val migaceVersion: String by settings
    plugins {
        id("org.openbrod.migace") version migaceVersion
    }
    repositories {
        providers.gradleProperty("migaceStaging").orNull?.let { staging -> maven { url = uri("$staging/maven") } }
        gradlePluginPortal()
        mavenCentral()
    }
}

dependencyResolutionManagement {
    repositories {
        providers.gradleProperty("migaceStaging").orNull?.let { staging -> maven { url = uri("$staging/maven") } }
        mavenCentral()
    }
}

rootProject.name = "spring-boot-bookshop"
