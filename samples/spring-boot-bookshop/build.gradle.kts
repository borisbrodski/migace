// The bookshop as a Spring Boot application whose database schema MIG-Ace migrates.
plugins {
    java
    id("org.springframework.boot") version "4.2.1"
    id("io.spring.dependency-management") version "1.1.7"
    // Proves the migrations in "check" and puts the migration script into the JAR.
    id("org.openbrod.migace")
}

group = "shop"
version = "1.1.0"

java {
    toolchain {
        languageVersion.set(JavaLanguageVersion.of(21))
    }
}

dependencies {
    implementation("org.springframework.boot:spring-boot-starter-webmvc")
    implementation("org.springframework.boot:spring-boot-starter-data-jpa")
    runtimeOnly("org.postgresql:postgresql")
    // Runs the migration script at the start of the application and verifies the schema.
    implementation("org.openbrod.migace:migace-runner:${property("migaceVersion")}")

    testImplementation("org.springframework.boot:spring-boot-starter-test")
    testRuntimeOnly("org.junit.platform:junit-platform-launcher")
}

migace {
    // Until MIG-Ace is published, the commands come from the npm package in the staging folder.
    providers.gradleProperty("migaceStaging").orNull?.let { staging ->
        toolPackage.set(file("$staging/npm").listFiles { file -> file.name.endsWith(".tgz") }!!.single().path)
    }
}

// Hibernate writes the DDL of the entities into the schema folder of the MIG-Ace project: the desired schema is
// what Hibernate expects, and nobody writes it by hand. Run it after a change of an entity, then "./gradlew migMake".
tasks.register<JavaExec>("generateSchema") {
    group = "migace"
    description = "Writes the DDL that Hibernate expects for the entities into src/main/migace/schema/101-generated.sql."
    // The classes and their libraries, without the resources: those carry the migration script, which needs this file first.
    classpath = sourceSets.main.get().output.classesDirs + configurations.runtimeClasspath.get()
    mainClass.set("shop.GenerateSchema")
    args(layout.projectDirectory.file("src/main/migace/schema/101-generated.sql").asFile.path)
}

tasks.test {
    useJUnitPlatform()
    // The test that compares the committed schema file with what Hibernate writes now.
    systemProperty("bookshop.schema", layout.projectDirectory.file("src/main/migace/schema/101-generated.sql").asFile.path)
    // A failed test says in the output of the build what to do.
    testLogging {
        events("failed")
        exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL
    }
}
