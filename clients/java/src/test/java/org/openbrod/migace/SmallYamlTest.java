package org.openbrod.migace;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.stream.Collectors;
import org.junit.jupiter.api.Test;

// M9.6-AC-01: the runner reads its file of connections without a library, and names the line of what it cannot read.
class SmallYamlTest {

    private static String lines(String... lines) {
        return String.join("\n", lines) + "\n";
    }

    private static List<String> texts(SmallYaml.Node list) {
        return ((SmallYaml.Sequence) list).items.stream().map(item -> ((SmallYaml.Text) item).value).collect(Collectors.toList());
    }

    private static String message(String... document) {
        return assertThrows(SmallYaml.Unreadable.class, () -> SmallYaml.read(lines(document))).getMessage();
    }

    @Test
    void aMappingKeepsTheOrderOfItsKeysAndAMappingInsideItIsOneThatIsIndentedMore() throws Exception {
        SmallYaml.Mapping file = SmallYaml.read(lines(
            "connections:",
            "  production:",
            "    url: jdbc:postgresql://db.example.org:5432/bookshop?sslmode=verify-full",
            "    user: bookshop",
            "  test:",
            "    user: tester",
            "other: last"));

        assertEquals(Arrays.asList("connections", "other"), Arrays.asList(file.entries.keySet().toArray()));
        SmallYaml.Mapping connections = (SmallYaml.Mapping) file.entries.get("connections");
        assertEquals(Arrays.asList("production", "test"), Arrays.asList(connections.entries.keySet().toArray()));
        SmallYaml.Mapping production = (SmallYaml.Mapping) connections.entries.get("production");
        // A colon inside a value belongs to the value: only a colon with a space behind it ends a key.
        assertEquals("jdbc:postgresql://db.example.org:5432/bookshop?sslmode=verify-full", ((SmallYaml.Text) production.entries.get("url")).value);
        assertEquals("last", ((SmallYaml.Text) file.entries.get("other")).value);
    }

    @Test
    void everyKeyAndEveryValueKnowsItsLine() throws Exception {
        SmallYaml.Mapping file = SmallYaml.read(lines("# The connections.", "", "connections:", "  production:", "", "    user: bookshop  # the owner"));

        SmallYaml.Mapping production = (SmallYaml.Mapping) ((SmallYaml.Mapping) file.entries.get("connections")).entries.get("production");
        assertEquals(3, file.lineOf("connections"));
        assertEquals(6, production.lineOf("user"));
        assertEquals(6, production.entries.get("user").line);
        assertEquals("bookshop", ((SmallYaml.Text) production.entries.get("user")).value);
    }

    @Test
    void aFileWithoutAnyKeyIsAnEmptyMappingAndAKeyWithoutAValueHasAnEmptyText() throws Exception {
        assertEquals(Collections.emptyMap(), SmallYaml.read("").entries);
        assertEquals(Collections.emptyMap(), SmallYaml.read("# nothing\n\n   \n").entries);
        assertEquals("", ((SmallYaml.Text) SmallYaml.read("schema:\nuser: a\n").entries.get("schema")).value);
        assertEquals("", ((SmallYaml.Text) SmallYaml.read("schema:   # none\n").entries.get("schema")).value);
    }

    @Test
    void aTextInQuotesKeepsItsSignsAndSaysThatItWasQuoted() throws Exception {
        SmallYaml.Mapping file = SmallYaml.read(lines(
            "single: 'it''s # no comment: here'",
            "double: \"a \\\"b\\\" \\\\ c # d\"   # a comment",
            "plain: a b#c",
            "\"a key: with a colon\": yes",
            "windows: C:\\secrets\\db.txt"));

        assertEquals("it's # no comment: here", ((SmallYaml.Text) file.entries.get("single")).value);
        assertEquals("a \"b\" \\ c # d", ((SmallYaml.Text) file.entries.get("double")).value);
        assertEquals("a b#c", ((SmallYaml.Text) file.entries.get("plain")).value);
        assertEquals("yes", ((SmallYaml.Text) file.entries.get("a key: with a colon")).value);
        assertEquals("C:\\secrets\\db.txt", ((SmallYaml.Text) file.entries.get("windows")).value);
        assertTrue(((SmallYaml.Text) file.entries.get("single")).quoted);
        assertTrue(((SmallYaml.Text) file.entries.get("double")).quoted);
        assertEquals(false, ((SmallYaml.Text) file.entries.get("plain")).quoted);
    }

    @Test
    void aListStandsInBracketsOrAsLinesWithADash() throws Exception {
        SmallYaml.Mapping file = SmallYaml.read(lines(
            "inline: [vault, read, \"a, b\", 'c d', -field=password]",
            "empty: []",
            "dashes:",
            "  - vault",
            "  - \"kv get\"",
            "  -   secret/bookshop   # the path",
            "same-indent:",
            "- one",
            "- two",
            "after: x"));

        assertEquals(Arrays.asList("vault", "read", "a, b", "c d", "-field=password"), texts(file.entries.get("inline")));
        assertEquals(Collections.emptyList(), texts(file.entries.get("empty")));
        assertEquals(Arrays.asList("vault", "kv get", "secret/bookshop"), texts(file.entries.get("dashes")));
        assertEquals(Arrays.asList("one", "two"), texts(file.entries.get("same-indent")));
        assertEquals(5, ((SmallYaml.Sequence) file.entries.get("dashes")).items.get(1).line);
        assertEquals("x", ((SmallYaml.Text) file.entries.get("after")).value);
    }

    @Test
    void aMappingStandsInBracesTooWithTextsAndListsInside() throws Exception {
        SmallYaml.Mapping file = SmallYaml.read(lines(
            "password: { file: /run/secrets/db }",
            "token: {command: [aws, rds, generate-db-auth-token, --port, \"5432\"], note: 'a, b'}",
            "none: {}"));

        assertEquals("/run/secrets/db", ((SmallYaml.Text) ((SmallYaml.Mapping) file.entries.get("password")).entries.get("file")).value);
        SmallYaml.Mapping token = (SmallYaml.Mapping) file.entries.get("token");
        assertEquals(Arrays.asList("aws", "rds", "generate-db-auth-token", "--port", "5432"), texts(token.entries.get("command")));
        assertEquals("a, b", ((SmallYaml.Text) token.entries.get("note")).value);
        assertEquals(2, token.lineOf("command"));
        assertEquals(Collections.emptyMap(), ((SmallYaml.Mapping) file.entries.get("none")).entries);
    }

    @Test
    void whatCannotBeReadIsNamedWithItsLine() {
        assertEquals("line 2: a tab stands at the start of the line. Indent with spaces.", message("a:", "\tb: c"));
        assertEquals("line 3: the key \"user\" stands twice in this mapping; the first is in line 1.", message("user: a", "url: b", "user: c"));
        assertEquals("line 2: \"just a text\" is no \"key: value\".", message("a: b", "just a text"));
        assertEquals("line 1: the text in quotes does not end.", message("a: \"open"));
        assertEquals("line 1: the text in quotes does not end.", message("a: 'open"));
        assertEquals("line 1: the list in brackets does not end. A list ends in its line.", message("a: [one, two"));
        assertEquals("line 1: the mapping in braces does not end. A mapping in braces ends in its line.", message("a: { file: x"));
        assertEquals("line 1: \"file\" is no \"key: value\".", message("a: { file }"));
        assertEquals("line 1: something stands behind the end of the value: \"x\".", message("a: [one] x"));
        assertEquals("line 1: something stands behind the end of the value: \"x\".", message("a: \"one\" x"));
        assertEquals("line 3: the line is indented less than its mapping and more than the one around it.", message("a:", "    b: c", "  d: e"));
        assertEquals("line 2: the line is indented more than the lines before it, and no key waits for a mapping.", message("a: b", "  c: d"));
        assertEquals("line 3: the list has an entry that is no \"- value\".", message("a:", "  - one", "  two: three"));
    }

    @Test
    void theYamlThatThisFileDoesNotNeedIsRefusedInWords() {
        String more = " This file takes mappings, lists and texts in one line each.";
        assertEquals("line 1: a text over several lines (| or >) is not read." + more, message("a: |", "  text"));
        assertEquals("line 1: a text over several lines (| or >) is not read." + more, message("a: >-", "  text"));
        assertEquals("line 1: an anchor or an alias (& or *) is not read." + more, message("a: &name b"));
        assertEquals("line 2: an anchor or an alias (& or *) is not read." + more, message("a: b", "c: *name"));
        assertEquals("line 1: a tag (!) is not read." + more, message("a: !!str b"));
        assertEquals("line 2: a mapping inside a list is not read." + more, message("a:", "  - b: c"));
        assertEquals("line 1: a second document (---) is not read." + more, message("---", "a: b"));
        assertEquals("line 1: a mapping in braces inside a mapping in braces is not read." + more, message("a: { b: { c: d } }"));
    }

    @Test
    void theSignsOfATextInDoubleQuotesAreRead() throws Exception {
        SmallYaml.Mapping file = SmallYaml.read(lines("a: \"one\\ntwo\\tthree \\x\"", "'quoted key': [\"in, a list\", plain , 'single']", "b: { 'quoted': \"x\" , other: y }", "c: [a, b,]"));

        assertEquals("one\ntwo\tthree x", ((SmallYaml.Text) file.entries.get("a")).value);
        assertEquals(Arrays.asList("in, a list", "plain", "single"), texts(file.entries.get("quoted key")));
        assertEquals("x", ((SmallYaml.Text) ((SmallYaml.Mapping) file.entries.get("b")).entries.get("quoted")).value);
        assertEquals("y", ((SmallYaml.Text) ((SmallYaml.Mapping) file.entries.get("b")).entries.get("other")).value);
        assertEquals(Arrays.asList("a", "b"), texts(file.entries.get("c")));
    }

    @Test
    void whatStandsWhereItCannotIsNamedWithItsLine() {
        String more = " This file takes mappings, lists and texts in one line each.";
        assertEquals("line 1: a list inside a list is not read." + more, message("a: [b, [c]]"));
        assertEquals("line 1: a mapping inside a list is not read." + more, message("a: [b, {c: d}]"));
        assertEquals("line 1: \"\"a key\" b\" is no \"key: value\".", message("\"a key\" b"));
        assertEquals("line 1: the mapping in braces does not end. A mapping in braces ends in its line.", message("a: { b:"));
        assertEquals("line 1: the key \"b\" stands twice in this mapping; the first is in line 1.", message("a: { b: 1, b: 2 }"));
        assertEquals("line 2: the list has an entry that is no \"- value\".", message("a:", "  -"));
        assertEquals("line 3: the list has an entry that is no \"- value\".", message("a:", "  - one", "    - deeper"));
        assertEquals("line 1: something stands behind the end of the value: \"x\".", message("a: { b: c } x"));
        assertEquals("line 2: something stands behind the end of the value: \"x\".", message("a:", "  - \"b\" x"));
        assertEquals("line 1: the line is indented more than the lines before it, and no key waits for a mapping.", message("  a: b"));
    }

    @Test
    void aFileWithTheLineEndsOfWindowsIsReadTheSame() throws Exception {
        SmallYaml.Mapping file = SmallYaml.read("a: b\r\nc:\r\n  - d\r\n");

        assertEquals("b", ((SmallYaml.Text) file.entries.get("a")).value);
        assertEquals(Arrays.asList("d"), texts(file.entries.get("c")));
    }
}
