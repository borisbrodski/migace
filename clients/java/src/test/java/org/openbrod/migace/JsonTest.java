package org.openbrod.migace;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

// M7.10 choice 2: the runner reads the answers of the cluster without a library.
class JsonTest {

    @Test
    void anObjectIsAMapInTheOrderOfItsKeysAndAListIsAList() throws Exception {
        Object read = Json.read(" { \"kind\" : \"PodList\", \"items\": [ {\"a\": 1}, {} , [] ], \"metadata\": { } } ");

        Map<?, ?> object = (Map<?, ?>) read;
        assertEquals(Arrays.asList("kind", "items", "metadata"), Arrays.asList(object.keySet().toArray()));
        assertEquals("PodList", object.get("kind"));
        assertEquals(3, ((List<?>) object.get("items")).size());
        assertEquals(Collections.emptyMap(), object.get("metadata"));
    }

    @Test
    void textsNumbersAndTheThreeWordsAreRead() throws Exception {
        List<?> values = (List<?>) Json.read("[\"a \\\"quoted\\\" \\\\ text\\n\\t\\u00e9\\/\", 3, -12, 2.5, 1e3, true, false, null, \"\"]");

        assertEquals(Arrays.asList("a \"quoted\" \\ text\n\t\u00e9/", 3L, -12L, 2.5, 1000.0, true, false, null, ""), values);
    }

    @Test
    void aValueIsFoundByItsPathAndAPathThatLeadsNowhereGivesNothing() throws Exception {
        Object pod = Json.read("{\"metadata\": {\"annotations\": {\"migace.openbrod.org/fingerprint\": \"s1:ab\"}, \"labels\": null}, \"status\": {\"replicas\": 3}}");

        assertEquals("s1:ab", Json.at(pod, "metadata", "annotations", "migace.openbrod.org/fingerprint"));
        assertEquals(3L, Json.at(pod, "status", "replicas"));
        assertNull(Json.at(pod, "metadata", "labels", "app"));
        assertNull(Json.at(pod, "spec", "template"));
        assertNull(Json.at(pod, "status", "replicas", "more"));
    }

    @Test
    void whatIsNoJsonIsRefusedWithThePlace() {
        for (String text : Arrays.asList("", "<html>Forbidden</html>", "{\"a\": }", "{\"a\": 1,}", "[1 2]", "{\"a\": 1} more", "\"open", "{\"a\" 1}", "tru", "[1,", "{", "\"\\x\"", "-", "\"\\u00g1\"")) {
            Json.Unreadable failure = assertThrows(Json.Unreadable.class, () -> Json.read(text), text);
            assertEquals(true, failure.getMessage().startsWith("no JSON at character "), failure.getMessage());
        }
        assertEquals("no JSON at character 7", assertThrows(Json.Unreadable.class, () -> Json.read("{\"a\": }")).getMessage());
        // The place is where the reading stopped: a key without its colon, a list without its comma, a key that is no text.
        assertEquals("no JSON at character 6", assertThrows(Json.Unreadable.class, () -> Json.read("{\"a\" 1}")).getMessage());
        assertEquals("no JSON at character 4", assertThrows(Json.Unreadable.class, () -> Json.read("[1 2]")).getMessage());
        assertEquals("no JSON at character 2", assertThrows(Json.Unreadable.class, () -> Json.read("{a: 1}")).getMessage());
        // An escape that the text ends in.
        for (String cut : Arrays.asList("\"\\u00e", "\"\\u00e9", "\"\\", "\"\\u")) {
            assertThrows(Json.Unreadable.class, () -> Json.read(cut), cut);
        }
    }

    @Test
    void aValueAloneAndEmptyListsAndObjectsWithSpaceInsideAreRead() throws Exception {
        assertEquals(12L, Json.read("12"));
        assertEquals(-0.5, Json.read(" -0.5 "));
        assertEquals("a", Json.read("\"a\""));
        assertEquals(Collections.emptyList(), Json.read("[ ]"));
        assertEquals(Collections.emptyMap(), Json.read("{ }"));
        assertEquals(Arrays.asList(Collections.emptyList(), Collections.emptyMap()), Json.read("[ [ \n ] , { \t } ]"));
    }
}
