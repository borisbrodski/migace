package org.openbrod.migace;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;

/** Plays every case of the client contract in clients/contract/cases against a scripted database. M4.3-AC-07, M7.6-AC-10 */
class ContractTest {

    private static final ObjectMapper JSON = new ObjectMapper();

    static Stream<Path> cases() throws IOException {
        try (Stream<Path> files = Files.list(Paths.get(System.getProperty("migace.contract.cases")))) {
            return files.filter(file -> file.toString().endsWith(".json")).sorted().collect(Collectors.toList()).stream();
        }
    }

    @Test
    void thereAreCases() throws IOException {
        assertTrue(cases().count() >= 20);
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("cases")
    void theLibraryPassesTheCase(Path file) throws IOException {
        JsonNode given = JSON.readTree(file.toFile());
        ScriptedDatabase database = new ScriptedDatabase();
        database.countsWhatTheRunnerSays = true;
        for (JsonNode answer : given.path("answers")) {
            ScriptedDatabase.Answer scripted = new ScriptedDatabase.Answer();
            for (JsonNode row : answer.path("rows")) {
                List<Object> values = new ArrayList<>();
                row.forEach(value -> values.add(value.isBoolean() ? (Object) value.booleanValue() : value.isNull() ? null : value.asText()));
                scripted.rows.add(values);
            }
            answer.path("columns").forEach(column -> scripted.columns.add(column.asText()));
            answer.path("notices").forEach(notice -> scripted.notices.add(notice.asText()));
            if (answer.has("error")) {
                scripted.errorCode = answer.path("error").path("code").asText();
                scripted.errorMessage = answer.path("error").path("message").asText();
            }
            database.answers.add(scripted);
        }
        List<String> notices = new ArrayList<>();
        String outcome = "success";
        MigrationFailedException failure = null;

        try {
            MigAce migration = MigAce.script(given.path("script").asText()).onNotice(notices::add);
            Iterator<Map.Entry<String, JsonNode>> parameters = given.path("parameters").fields();
            while (parameters.hasNext()) {
                Map.Entry<String, JsonNode> parameter = parameters.next();
                migration.parameter(parameter.getKey(), parameter.getValue().asText());
            }
            if (given.has("fingerprintFile")) {
                migration.fingerprintFile(given.path("fingerprintFile").asText(), given.path("scriptName").asText("migration-script-pg.sql"));
            }
            if (given.path("always").asBoolean(false)) {
                migration.always();
            }
            if (given.has("veto")) {
                // With a reason the caller refuses to go on; without one it agrees.
                JsonNode reason = given.path("veto").path("reason");
                migration.veto(() -> reason.isMissingNode() ? null : reason.asText());
            }
            migration.exec(database.connection());
        } catch (MigrationFailedException e) {
            failure = e;
            outcome = e.isRefused() ? "refused" : "failure";
        }

        JsonNode expected = given.path("expected");
        assertEquals(expected.path("outcome").asText(), outcome);
        assertEquals(texts(expected.path("sent")), database.sent);
        assertEquals(texts(expected.path("notices")), notices);
        JsonNode error = expected.path("error");
        if (error.has("message")) {
            assertNotNull(failure);
            assertEquals(error.path("message").asText(), failure.getMessage());
        }
        if (error.has("code")) {
            assertEquals(error.path("code").asText(), failure.getSqlState());
        }
        for (JsonNode text : error.path("mentions")) {
            assertTrue(failure.getMessage().contains(text.asText()), failure.getMessage() + " does not mention " + text.asText());
        }
    }

    /** The cases of the check of the launcher: those that give a fingerprint file. The start of an application has no option to send the script always. */
    static Stream<Path> casesOfTheFirstCheck() throws IOException {
        List<Path> files = new ArrayList<>();
        for (Path file : cases().collect(Collectors.toList())) {
            JsonNode given = JSON.readTree(file.toFile());
            if (given.has("fingerprintFile") && !given.path("always").asBoolean(false)) {
                files.add(file);
            }
        }
        return files.stream();
    }

    @Test
    void thereAreCasesOfTheFirstCheck() throws IOException {
        assertTrue(casesOfTheFirstCheck().count() >= 12);
    }

    /**
     * M9.2-AC-10: migrating at the start of an application sends what the launcher sends in the same case. After a run
     * without a failure it verifies the schema with its one select, which the database of this test answers with the
     * fingerprint of the case.
     */
    @ParameterizedTest(name = "{0}")
    @MethodSource("casesOfTheFirstCheck")
    void theStartOfAnApplicationPassesTheCaseOfTheFirstCheck(Path file) throws IOException {
        JsonNode given = JSON.readTree(file.toFile());
        JsonNode expected = given.path("expected");
        ScriptedDatabase database = new ScriptedDatabase();
        database.countsWhatTheRunnerSays = true;
        for (JsonNode answer : given.path("answers")) {
            ScriptedDatabase.Answer scripted = new ScriptedDatabase.Answer();
            for (JsonNode row : answer.path("rows")) {
                List<Object> values = new ArrayList<>();
                row.forEach(value -> values.add(value.isNull() ? null : value.asText()));
                scripted.rows.add(values);
            }
            answer.path("columns").forEach(column -> scripted.columns.add(column.asText()));
            if (answer.has("error")) {
                scripted.errorCode = answer.path("error").path("code").asText();
                scripted.errorMessage = answer.path("error").path("message").asText();
            }
            database.answers.add(scripted);
        }
        // The answer to the select of the verification, which comes after everything that the case expects.
        List<String> sent = texts(expected.path("sent"));
        while (database.answers.size() < sent.size()) {
            database.answers.add(new ScriptedDatabase.Answer());
        }
        ScriptedDatabase.Answer meta = new ScriptedDatabase.Answer();
        meta.rows.add(java.util.Arrays.<Object>asList("fingerprint", "s1:ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12ab12"));
        meta.rows.add(java.util.Arrays.<Object>asList("run", "done"));
        database.answers.add(meta);
        String outcome = "success";

        try {
            StartMigration start = MigAce.forSchema(database.connection())
                .script(given.path("script").asText(), given.path("scriptName").asText("migration-script-pg.sql"), given.path("fingerprintFile").asText())
                .onNotice(notice -> { });
            Iterator<Map.Entry<String, JsonNode>> parameters = given.path("parameters").fields();
            while (parameters.hasNext()) {
                Map.Entry<String, JsonNode> parameter = parameters.next();
                start.parameter(parameter.getKey(), parameter.getValue().asText());
            }
            start.migrateIfRequired();
        } catch (MigrationFailedException e) {
            outcome = e.isRefused() ? "refused" : "failure";
        }

        assertEquals(expected.path("outcome").asText(), outcome);
        if (outcome.equals("success")) {
            sent.add("select key, value from \"mig_meta\" where key in ('fingerprint', 'run', 'phase', 'phase-run', 'release', 'migrated-at', 'releases')");
        }
        assertEquals(sent, database.sent);
    }

    private static List<String> texts(JsonNode list) {
        List<String> texts = new ArrayList<>();
        list.forEach(text -> texts.add(text.asText()));
        return texts;
    }
}
