package org.openbrod.migace;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.IOException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

// M7.10-AC-08: the reading of the cluster, with recorded answers of its API. No test here needs a cluster.
class ClusterCheckTest {

    static final String NEW = MigAceCheckTest.BUILT;
    static final String OLD = MigAceCheckTest.OTHER;
    static final String OLDER = "s1:" + String.join("", Collections.nCopies(16, "ef56"));
    static final String DEPLOYMENTS = "/apis/apps/v1/namespaces/shop/deployments?limit=500";
    static final String STATEFUL_SETS = "/apis/apps/v1/namespaces/shop/statefulsets?limit=500";
    static final String PODS = "/api/v1/namespaces/shop/pods?labelSelector=migace.openbrod.org%2Fsetup%3Dbookshop&limit=500";

    /** An API that answers every path as a test says, and records what was asked. A path without an answer gives an empty list. */
    static final class Recorded implements ClusterApi {
        final Map<String, Object> answers = new LinkedHashMap<>();
        final List<String> asked = new ArrayList<>();

        Recorded answer(String path, String... items) {
            answers.put(path, new Answer(200, list(null, items)));
            return this;
        }

        Recorded status(String path, int status, String body) {
            answers.put(path, new Answer(status, body));
            return this;
        }

        @Override public String namespace() {
            return "shop";
        }

        @Override public Answer get(String path) throws IOException {
            asked.add(path);
            Object answer = answers.get(path);
            if (answer instanceof IOException) {
                throw (IOException) answer;
            }
            return answer == null ? new Answer(200, list(null)) : (Answer) answer;
        }
    }

    static String list(String next, String... items) {
        return "{\"kind\": \"List\", \"metadata\": {" + (next == null ? "" : "\"continue\": \"" + next + "\"") + "}, \"items\": [" + String.join(", ", items) + "]}";
    }

    /** A deployment or a stateful set of the setup `bookshop`, with the fingerprint in its pod template. */
    static String workload(String name, String setup, String fingerprint, String status) {
        return "{\"metadata\": {\"name\": \"" + name + "\", \"generation\": 4}, \"spec\": {\"replicas\": 3, \"template\": {\"metadata\": {"
            + "\"labels\": {\"app\": \"x\"" + (setup == null ? "" : ", \"migace.openbrod.org/setup\": \"" + setup + "\"") + "}"
            + (fingerprint == null ? "" : ", \"annotations\": {\"migace.openbrod.org/fingerprint\": \"" + fingerprint + "\"}") + "}}}, \"status\": {" + status + "}}";
    }

    static final String ROLLED_OUT = "\"observedGeneration\": 4, \"replicas\": 3, \"updatedReplicas\": 3, \"availableReplicas\": 3, \"readyReplicas\": 3";

    static String pod(String name, String phase, String fingerprint, boolean terminating) {
        return "{\"metadata\": {\"name\": \"" + name + "\"" + (terminating ? ", \"deletionTimestamp\": \"2026-12-22T10:00:00Z\"" : "")
            + (fingerprint == null ? "" : ", \"annotations\": {\"migace.openbrod.org/fingerprint\": \"" + fingerprint + "\"}") + "}, \"status\": {\"phase\": \"" + phase + "\"}}";
    }

    /** The check of a build between two releases: its file names the two releases before, and no release of its own. */
    static ClusterCheck check(ClusterApi api, String... namespaces) {
        return new ClusterCheck(api, namespaces.length == 0 ? Arrays.asList("shop") : Arrays.asList(namespaces), fileOf(null));
    }

    /** The fingerprint file of the build, at the release that is named, or between two releases. */
    static FingerprintFile fileOf(String release) {
        try {
            return FingerprintFile.read("{\"fingerprint\": \"" + NEW + "\", " + (release == null ? "" : "\"release\": \"" + release + "\", ")
                + "\"script\": \"migration-script-pg.sql\", \"ledger-prefix\": \"mig_\", \"name\": \"bookshop\", "
                + "\"compatible\": [{\"release\": \"1.0.0\", \"fingerprint\": \"" + OLDER + "\"}, {\"release\": \"1.1.0\", \"fingerprint\": \"" + OLD + "\"}], \"format\": 3}", "A test");
        } catch (FingerprintFile.Unreadable e) {
            throw new IllegalStateException(e);
        }
    }

    static Recorded rolledOut() {
        return new Recorded().answer(DEPLOYMENTS, workload("bookshop", "bookshop", NEW, ROLLED_OUT));
    }

    // M7.10-AC-02
    @Test
    void itReadsTheDeploymentsTheStatefulSetsAndThePodsOfItsSetupInEveryNamespaceItIsGiven() {
        Recorded api = rolledOut().answer("/apis/apps/v1/namespaces/reports/statefulsets?limit=500", workload("reports", "bookshop", NEW, ROLLED_OUT));

        ClusterCheck.Findings findings = check(api, "shop", "reports").look();

        assertEquals(Arrays.asList(DEPLOYMENTS, STATEFUL_SETS, PODS,
            "/apis/apps/v1/namespaces/reports/deployments?limit=500", "/apis/apps/v1/namespaces/reports/statefulsets?limit=500",
            "/api/v1/namespaces/reports/pods?labelSelector=migace.openbrod.org%2Fsetup%3Dbookshop&limit=500"), api.asked);
        assertEquals(Collections.emptyList(), findings.setup);
        assertEquals(Collections.emptyList(), findings.rollout);
        assertNull(findings.refusal());
    }

    // M7.10-AC-03
    @Test
    void itGoesOnWhenEveryWorkloadIsRolledOutAndEveryPodThatHasNotEndedCarriesTheFingerprintOfTheScript() {
        Recorded api = rolledOut().answer(STATEFUL_SETS, workload("search", "bookshop", NEW, ROLLED_OUT + ", \"currentRevision\": \"r2\", \"updateRevision\": \"r2\""))
            .answer(PODS, pod("bookshop-1", "Running", NEW, false), pod("bookshop-2", "Pending", NEW, false), pod("bookshop-3", "Running", NEW, true),
                // A pod that has ended runs nothing: a Job of the release before, for example.
                pod("old-job", "Succeeded", OLD, false), pod("failed-job", "Failed", null, false));

        assertNull(check(api).look().refusal());
    }

    // M7.10-AC-03, M7.10-AC-04
    @Test
    void aPodWithAnotherFingerprintOrWithoutOneStopsItAlsoWhenItIsPendingNotReadyOrTerminatingAndTheOldestReleaseStandsFirst() {
        Recorded api = rolledOut().answer(PODS, pod("new-1", "Running", NEW, false), pod("a-pod-without-a-mark", "Running", null, false), pod("old-pending", "Pending", OLD, false),
            pod("unknown", "Running", "s1:" + String.join("", Collections.nCopies(64, "9")), false), pod("older-going", "Running", OLDER, true), pod("old-2", "Unknown", OLD, false));

        ClusterCheck.Findings findings = check(api).look();

        assertEquals(Collections.emptyList(), findings.setup);
        assertEquals(Arrays.asList(
            "These pods of the setup bookshop do not run the migration script of this run, " + NEW + ":",
            "  shop/older-going  1.0.0 (" + OLDER + ")  running, terminating",
            "  shop/old-2  1.1.0 (" + OLD + ")  unknown",
            "  shop/old-pending  1.1.0 (" + OLD + ")  pending",
            "  shop/unknown  s1:" + String.join("", Collections.nCopies(64, "9")) + "  running",
            "  shop/a-pod-without-a-mark  no annotation migace.openbrod.org/fingerprint  running"), findings.rollout);
        assertEquals(String.join("\n", findings.rollout), findings.refusal());
    }

    // M7.17-AC-01
    @Test
    void theListNamesTheReleaseOfTheRunWithItsFingerprintWhereTheBuildIsAtARelease() {
        Recorded api = rolledOut().answer(PODS, pod("new-1", "Running", NEW, false), pod("old-1", "Running", OLD, false));

        ClusterCheck.Findings findings = new ClusterCheck(api, Arrays.asList("shop"), fileOf("1.2.0")).look();

        assertEquals(Arrays.asList(
            "These pods of the setup bookshop do not run the release of this run, 1.2.0 (" + NEW + "):",
            "  shop/old-1  1.1.0 (" + OLD + ")  running"), findings.rollout);
    }

    // M7.10-AC-03
    @Test
    void aWorkloadThatNamesNoNumberOfReplicasHasOne() {
        String one = "{\"metadata\": {\"name\": \"single\", \"generation\": 1}, \"spec\": {\"template\": {\"metadata\": {\"labels\": {\"migace.openbrod.org/setup\": \"bookshop\"}, "
            + "\"annotations\": {\"migace.openbrod.org/fingerprint\": \"" + NEW + "\"}}}}, \"status\": {\"observedGeneration\": 1, \"replicas\": 1, \"updatedReplicas\": 1, \"availableReplicas\": 1}}";

        assertNull(check(new Recorded().answer(DEPLOYMENTS, one)).look().refusal());
        assertEquals(Arrays.asList("The deployment shop/single is not rolled out completely: of 1 replicas 0 are updated and 1 available, and it has 1 pods."),
            check(new Recorded().answer(DEPLOYMENTS, one.replace("\"updatedReplicas\": 1", "\"updatedReplicas\": 0"))).look().rollout);
    }

    // M7.10-AC-03
    @Test
    void aWorkloadThatIsNotRolledOutCompletelyStopsIt() {
        String behind = "\"observedGeneration\": 3, \"replicas\": 3, \"updatedReplicas\": 3, \"availableReplicas\": 3";
        String updating = "\"observedGeneration\": 4, \"replicas\": 4, \"updatedReplicas\": 2, \"availableReplicas\": 3";
        String starting = "\"observedGeneration\": 4, \"replicas\": 3, \"updatedReplicas\": 3";
        Recorded api = new Recorded()
            .answer(DEPLOYMENTS, workload("seen-late", "bookshop", NEW, behind), workload("updating", "bookshop", NEW, updating), workload("starting", "bookshop", NEW, starting),
                workload("done", "bookshop", NEW, ROLLED_OUT))
            .answer(STATEFUL_SETS, workload("revisions", "bookshop", NEW, ROLLED_OUT + ", \"currentRevision\": \"r1\", \"updateRevision\": \"r2\""),
                workload("not-ready", "bookshop", NEW, "\"observedGeneration\": 4, \"replicas\": 3, \"updatedReplicas\": 3, \"readyReplicas\": 2, \"currentRevision\": \"r2\", \"updateRevision\": \"r2\""));

        assertEquals(Arrays.asList(
            "The deployment shop/seen-late is not rolled out completely: the cluster has not looked at its newest form yet.",
            "The deployment shop/updating is not rolled out completely: of 3 replicas 2 are updated and 3 available, and it has 4 pods.",
            "The deployment shop/starting is not rolled out completely: of 3 replicas 3 are updated and 0 available, and it has 3 pods.",
            "The stateful set shop/revisions is not rolled out completely: its pods are of two revisions.",
            "The stateful set shop/not-ready is not rolled out completely: of 3 replicas 3 are updated and 2 ready."), check(api).look().rollout);
    }

    // M7.10-AC-04, M7.10-AC-05
    @Test
    void noWorkloadWithTheLabelOfTheSetupStopsItAndAWorkloadOfAnotherSetupOrWithoutTheLabelDoesNotCount() {
        Recorded api = new Recorded().answer(DEPLOYMENTS, workload("reports", "reports", OLD, "\"observedGeneration\": 1"), workload("unrelated", null, null, "\"observedGeneration\": 1"));

        ClusterCheck.Findings findings = check(api, "shop", "tools").look();

        assertEquals(Arrays.asList("No deployment and no stateful set in the namespaces shop, tools carries the label migace.openbrod.org/setup: bookshop on its pod template. "
            + "On a first install there is none yet."), findings.setup);
        assertEquals(Collections.emptyList(), findings.rollout);
        assertEquals(findings.setup.get(0), findings.refusal());
    }

    // M7.10-AC-04
    @Test
    void aPodTemplateOfTheSetupWithoutTheAnnotationStopsIt() {
        Recorded api = new Recorded().answer(DEPLOYMENTS, workload("bookshop", "bookshop", null, ROLLED_OUT)).answer(STATEFUL_SETS, workload("search", "bookshop", null, ROLLED_OUT));

        assertEquals(Arrays.asList(
            "The pod template of the deployment shop/bookshop has no annotation migace.openbrod.org/fingerprint. The helper migace.podAnnotations of the chart of MIG-Ace writes it.",
            "The pod template of the stateful set shop/search has no annotation migace.openbrod.org/fingerprint. The helper migace.podAnnotations of the chart of MIG-Ace writes it."),
            check(api).look().setup);
    }

    // M7.10-AC-08
    @Test
    void aListInSeveralPagesIsReadToItsEnd() {
        Recorded api = rolledOut();
        api.answers.put(PODS, new ClusterApi.Answer(200, list("page 2/a+b", pod("new-1", "Running", NEW, false))));
        api.answers.put(PODS + "&continue=page+2%2Fa%2Bb", new ClusterApi.Answer(200, list("3", pod("new-2", "Running", NEW, false))));
        api.answers.put(PODS + "&continue=3", new ClusterApi.Answer(200, list("", pod("old-1", "Running", OLD, false))));

        ClusterCheck.Findings findings = check(api).look();

        assertEquals(Arrays.asList(PODS, PODS + "&continue=page+2%2Fa%2Bb", PODS + "&continue=3"), api.asked.subList(2, 5));
        assertEquals(2, findings.rollout.size());
        assertTrue(findings.rollout.get(1).startsWith("  shop/old-1  "), findings.rollout.get(1));
    }

    // M7.10-AC-04, M7.10-AC-08
    @Test
    void aMissingRightStopsItAndTheMessageShowsTheRoleThatGrantsIt() {
        for (int status : new int[] {403, 401}) {
            Recorded api = rolledOut().status(PODS, status, "{\"kind\": \"Status\", \"message\": \"pods is forbidden\"}");

            ClusterCheck.Findings findings = check(api).look();

            assertEquals(Arrays.asList(String.join("\n",
                "The service account of this run may not read the pods of the namespace shop (HTTP " + status + "). A Role with these rules grants what the run reads:",
                "  - apiGroups: [\"\"]",
                "    resources: [\"pods\"]",
                "    verbs: [\"get\", \"list\"]",
                "  - apiGroups: [\"apps\"]",
                "    resources: [\"deployments\", \"statefulsets\"]",
                "    verbs: [\"get\", \"list\"]",
                "The chart of MIG-Ace has the Role, the RoleBinding and the ServiceAccount: the template migace.rbac.")), findings.setup);
        }
        assertTrue(check(rolledOut().status(DEPLOYMENTS, 403, "")).look().setup.get(0).startsWith("The service account of this run may not read the deployments of the namespace shop (HTTP 403)."));
        assertTrue(check(rolledOut().status(STATEFUL_SETS, 403, "")).look().setup.get(0).startsWith("The service account of this run may not read the stateful sets of the namespace shop (HTTP 403)."));
    }

    // M7.10-AC-04, M7.10-AC-08
    @Test
    void anAnswerThatCannotBeReadAndAnApiThatCannotBeReachedStopIt() {
        assertEquals(Arrays.asList("The cluster answered HTTP 500 to " + PODS + "."), check(rolledOut().status(PODS, 500, "Internal error")).look().setup);
        assertEquals(Arrays.asList("The answer of the cluster to " + PODS + " cannot be read: no JSON at character 1."), check(rolledOut().status(PODS, 200, "<html>")).look().setup);
        assertEquals(Arrays.asList("The answer of the cluster to " + PODS + " cannot be read: it has no list of items."), check(rolledOut().status(PODS, 200, "{\"kind\": \"Status\"}")).look().setup);
        Recorded unreachable = rolledOut();
        unreachable.answers.put(DEPLOYMENTS, new IOException("Connection refused"));

        ClusterCheck.Findings findings = check(unreachable, "shop", "reports").look();

        assertEquals(Arrays.asList("The API of the cluster cannot be reached: Connection refused."), findings.setup);
        // No information means no finish; and one failure is said once, not for every list.
        assertEquals(Arrays.asList(DEPLOYMENTS), unreachable.asked);
        assertEquals("The API of the cluster cannot be reached: Connection refused.", findings.refusal());
    }
}
