package org.openbrod.migace;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import java.util.zip.GZIPInputStream;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;
import org.junit.jupiter.api.Test;

/** M9.6-AC-13: the one download of a host, as the build makes it: a folder with a start script for each system, the runner and the driver. */
class DownloadTest {

    private static final Path ZIP = Paths.get(System.getProperty("migace.download.zip"));
    private static final Path TAR = Paths.get(System.getProperty("migace.download.tar"));
    private static final String VERSION = System.getProperty("migace.version");
    private static final String FOLDER = "migace-runner-" + VERSION + "/";

    /** The entries of a tar file that is packed with gzip: the name of each file with the rights that it gets when it is unpacked. */
    private static Map<String, String> filesOfTheTar() throws IOException {
        Map<String, String> files = new LinkedHashMap<>();
        try (InputStream packed = new GZIPInputStream(Files.newInputStream(TAR))) {
            byte[] all = packed.readAllBytes();
            for (int at = 0; at + 512 <= all.length;) {
                String name = text(all, at, 100);
                if (name.isEmpty()) {
                    break;
                }
                String prefix = text(all, at + 345, 155);
                long size = Long.parseLong(text(all, at + 124, 12).trim(), 8);
                char type = (char) all[at + 156];
                if (type == '0' || type == 0) {
                    files.put((prefix.isEmpty() ? "" : prefix + "/") + name, text(all, at + 100, 8).trim().replaceFirst("^\\d*(?=\\d{3}$)", ""));
                }
                at += 512 + (int) ((size + 511) / 512 * 512);
            }
        }
        return files;
    }

    private static String text(byte[] all, int from, int length) {
        int end = from;
        while (end < from + length && all[end] != 0) {
            end++;
        }
        return new String(all, from, end - from, StandardCharsets.UTF_8);
    }

    private static List<String> filesOfTheZip() throws IOException {
        try (ZipFile zip = new ZipFile(ZIP.toFile())) {
            return zip.stream().filter(entry -> !entry.isDirectory()).map(ZipEntry::getName).sorted().collect(Collectors.toList());
        }
    }

    private static String inTheZip(String name) throws IOException {
        try (ZipFile zip = new ZipFile(ZIP.toFile()); InputStream text = zip.getInputStream(zip.getEntry(FOLDER + name))) {
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            text.transferTo(bytes);
            return new String(bytes.toByteArray(), StandardCharsets.UTF_8);
        }
    }

    @Test
    void theDownloadIsOneFolderWithAStartScriptForEachSystemTheRunnerAndTheDriver() throws IOException {
        List<String> files = filesOfTheZip();

        assertEquals(5, files.size(), files.toString());
        assertTrue(files.containsAll(Arrays.asList(FOLDER + "README.txt", FOLDER + "bin/migace-runner", FOLDER + "bin/migace-runner.bat", FOLDER + "lib/migace-runner.jar")), files.toString());
        assertTrue(files.stream().anyMatch(file -> file.matches(FOLDER.replace(".", "\\.") + "lib/postgresql-[0-9.]+\\.jar")), files.toString());
    }

    @Test
    void theTarHoldsTheSameFilesAndItsStartScriptMayBeRun() throws IOException {
        Map<String, String> files = filesOfTheTar();

        assertEquals(filesOfTheZip(), new ArrayList<>(files.keySet()).stream().sorted().collect(Collectors.toList()));
        assertEquals("755", files.get(FOLDER + "bin/migace-runner"));
        assertEquals("644", files.get(FOLDER + "lib/migace-runner.jar"));
        assertEquals("644", files.get(FOLDER + "README.txt"));
    }

    @Test
    void theStartScriptsStartTheRunnerWithTheJarsOfTheFolderAndSayWhichJavaTheyNeed() throws IOException {
        String shell = inTheZip("bin/migace-runner");
        String windows = inTheZip("bin/migace-runner.bat");

        assertTrue(shell.startsWith("#!/bin/sh\n"), shell);
        assertFalse(shell.contains("\r"), "the script for Linux and macOS has their line ends");
        assertTrue(shell.contains("org.openbrod.migace.Main \"$@\""), shell);
        assertTrue(shell.contains("-Dmigace.home="), shell);
        assertTrue(shell.contains("migace-runner needs Java 11 or newer"), shell);
        assertTrue(windows.contains("\r\n"), "the script for Windows has its line ends");
        assertTrue(windows.contains("org.openbrod.migace.Main %*"), windows);
        assertTrue(windows.contains("-Dmigace.home="), windows);
        assertTrue(windows.contains("migace-runner needs Java 11 or newer"), windows);
    }

    @Test
    void theReadmeNamesTheJavaThatIsNeededAndTheFirstCommands() throws IOException {
        String readme = inTheZip("README.txt");

        assertTrue(readme.contains("Java 11 or newer"), readme);
        assertTrue(readme.contains("bin/migace-runner init"), readme);
        assertTrue(readme.contains("bin/migace-runner status --connection"), readme);
        // M7.21-AC-29: a release is two files.
        assertTrue(readme.contains("migration-script-pg.sql, with the file migration-script-pg.json next to it. Put the two into this folder"), readme);
        assertFalse(readme.contains("status.sql"), readme);
        assertTrue(readme.contains(VERSION.replace("-SNAPSHOT", "")), readme);
    }
}
