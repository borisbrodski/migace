package org.openbrod.migace;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.DataInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.List;
import java.util.jar.JarFile;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;

/** The two artifacts as the build makes and publishes them: the start check alone, and the runner, which holds the check too. */
class ArtifactsTest {

    private static final Path CHECK = Paths.get(System.getProperty("migace.check.jar"));
    private static final Path RUNNER = Paths.get(System.getProperty("migace.runner.jar"));
    private static final Path REPOSITORY = Paths.get(System.getProperty("migace.repository"));
    private static final String VERSION = System.getProperty("migace.version");

    private static List<String> classesOf(Path jar) throws IOException {
        try (JarFile file = new JarFile(jar.toFile())) {
            return file.stream().map(entry -> entry.getName()).filter(name -> name.endsWith(".class")).sorted().collect(Collectors.toList());
        }
    }

    private static String moduleNameOf(Path jar) throws IOException {
        try (JarFile file = new JarFile(jar.toFile())) {
            return file.getManifest().getMainAttributes().getValue("Automatic-Module-Name");
        }
    }

    // M9.2-AC-06
    @Test
    void theStartCheckIsASmallJarOfItsOwnWithAModuleNameAndNothingOfTheRunner() throws IOException {
        List<String> classes = classesOf(CHECK);

        assertTrue(classes.contains("org/openbrod/migace/MigAceCheck.class"), classes.toString());
        assertTrue(classes.contains("org/openbrod/migace/SchemaOutOfDateException.class"), classes.toString());
        assertEquals(List.of(), classes.stream().filter(name -> name.matches(".*/(MigAce|Main|Script|StartMigration|MigrationFailedException|NoticeListener)(\\$.*)?\\.class")).collect(Collectors.toList()));
        assertTrue(Files.size(CHECK) <= 50_000, "The JAR of the start check has " + Files.size(CHECK) + " bytes.");
        assertEquals("org.openbrod.migace.check", moduleNameOf(CHECK));
    }

    // M9.2-AC-06
    @Test
    void theClassesOfTheStartCheckAreCompiledForJava11AndUseNothingButTheJdk() throws IOException {
        try (JarFile file = new JarFile(CHECK.toFile())) {
            for (String name : classesOf(CHECK)) {
                try (InputStream input = file.getInputStream(file.getEntry(name)); DataInputStream data = new DataInputStream(input)) {
                    assertEquals(0xCAFEBABE, data.readInt());
                    data.readUnsignedShort();
                    assertEquals(55, data.readUnsignedShort(), name + " is compiled for another Java than 11");
                }
                // Every class that a class of the check names is one of the check or of the JDK.
                String text = new String(file.getInputStream(file.getEntry(name)).readAllBytes(), StandardCharsets.ISO_8859_1);
                assertFalse(text.contains("org/openbrod/migace/MigrationFailedException") || text.contains("org/openbrod/migace/MigAce;") || text.contains("org/openbrod/migace/Script"), name);
            }
        }
    }

    // Choice 1 of M9.2
    @Test
    void theJarOfTheRunnerHoldsTheClassesOfTheCheckTooAndStartsAsAProgram() throws IOException {
        List<String> classes = classesOf(RUNNER);

        assertTrue(classes.containsAll(classesOf(CHECK)), classes.toString());
        assertTrue(classes.contains("org/openbrod/migace/MigAce.class") && classes.contains("org/openbrod/migace/StartMigration.class"), classes.toString());
        assertEquals("org.openbrod.migace", moduleNameOf(RUNNER));
        try (JarFile file = new JarFile(RUNNER.toFile())) {
            assertEquals("org.openbrod.migace.Main", file.getManifest().getMainAttributes().getValue("Main-Class"));
        }
    }

    private static List<String> published(String artifact) throws IOException {
        try (Stream<Path> files = Files.list(REPOSITORY.resolve("org/openbrod/migace").resolve(artifact).resolve(VERSION))) {
            // A snapshot is published with the time of its build in the names of its files.
            return files.map(file -> file.getFileName().toString().replaceAll("-\\d{8}\\.\\d{6}-\\d+", "")).filter(name -> !name.matches(".*\\.(md5|sha1|sha256|sha512)|maven-metadata\\.xml"))
                .sorted().collect(Collectors.toList());
        }
    }

    private static String publishedText(String artifact, String ending) throws IOException {
        try (Stream<Path> files = Files.list(REPOSITORY.resolve("org/openbrod/migace").resolve(artifact).resolve(VERSION))) {
            Path file = files.filter(each -> each.getFileName().toString().endsWith(ending)).findFirst().orElseThrow();
            return new String(Files.readAllBytes(file), StandardCharsets.UTF_8);
        }
    }

    // M9.2-AC-11
    @Test
    void bothArtifactsArePublishedWithSourcesJavadocAndAPomInTheVersionOfTheRepository() throws IOException {
        String base = VERSION.replace("-SNAPSHOT", "");
        assertEquals(Files.readString(Paths.get(System.getProperty("migace.version.file"))).trim().replace("-dev", "-SNAPSHOT"), VERSION);

        for (String artifact : List.of("migace-check", "migace-runner")) {
            List<String> files = published(artifact).stream().map(name -> name.replace(base + "-SNAPSHOT", "V").replace(base, "V")).collect(Collectors.toList());
            assertTrue(files.containsAll(List.of(artifact + "-V.jar", artifact + "-V-sources.jar", artifact + "-V-javadoc.jar", artifact + "-V.pom")), files.toString());

            String pom = publishedText(artifact, ".pom");
            assertTrue(pom.contains("<groupId>org.openbrod.migace</groupId>") && pom.contains("<artifactId>" + artifact + "</artifactId>") && pom.contains("<version>" + VERSION + "</version>"), pom);
            assertTrue(pom.contains("<name>Apache License, Version 2.0</name>") && pom.contains("<url>https://www.apache.org/licenses/LICENSE-2.0.txt</url>"), pom);
            assertTrue(pom.contains("<description>") && pom.contains("<url>https://migace.openbrod.org</url>"), pom);
            assertTrue(pom.contains("<connection>scm:git:https://github.com/borisbrodski/migace.git</connection>"), pom);
            assertFalse(pom.contains("<dependency>"), pom);
        }
    }

    // M9.6-AC-13: a build tool takes the download of a host by the coordinates of the runner.
    @Test
    void theDownloadOfAHostIsPublishedWithTheRunnerAsAZipAndAsATar() throws IOException {
        String base = VERSION.replace("-SNAPSHOT", "");

        List<String> files = published("migace-runner").stream().map(name -> name.replace(base + "-SNAPSHOT", "V").replace(base, "V")).collect(Collectors.toList());

        assertTrue(files.containsAll(List.of("migace-runner-V-download.zip", "migace-runner-V-download.tar.gz")), files.toString());
        assertFalse(published("migace-check").stream().anyMatch(name -> name.contains("download")), published("migace-check").toString());
    }

    // Choice 1 of M9.2: an application takes one of the two. Gradle refuses a class path with both, because both give the same capability.
    @Test
    void theRunnerSaysToGradleThatItIsTheStartCheckToo() throws IOException {
        String module = publishedText("migace-runner", ".module");

        assertTrue(module.replaceAll("\\s+", "").contains("{\"group\":\"org.openbrod.migace\",\"name\":\"migace-check\",\"version\":\"" + VERSION + "\"}"), module);
        assertTrue(module.replaceAll("\\s+", "").contains("{\"group\":\"org.openbrod.migace\",\"name\":\"migace-runner\",\"version\":\"" + VERSION + "\"}"), module);
    }
}
