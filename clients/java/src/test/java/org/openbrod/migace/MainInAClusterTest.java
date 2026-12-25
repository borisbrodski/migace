package org.openbrod.migace;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** The runner as a program in a pod of a cluster: the phase finish asks the cluster first, the phase start looks at the setup. */
class MainInAClusterTest {

    static final String NEW = MigAceCheckTest.BUILT;
    static final String OLD = MigAceCheckTest.OTHER;
    /** A script with phases, as far as a runner sees it: the statement of the mark, its guard, the statement that takes the mark back, and a part. */
    static final String SCRIPT = "-- @migace script format=2\n-- @migace statement\nselect 'the mark'\n-- @migace guard\nselect 'marked now'\n-- @migace statement veto\nselect 'take the mark back'\n"
        + "-- @migace statement\nselect 'the part'\n-- @migace finally\n-- @migace statement\nselect 'cleaned up'\n";
    static final String LINE = System.lineSeparator();

    @TempDir
    Path folder;

    private final MainTest.ScriptedDriver driver = new MainTest.ScriptedDriver();
    private final ByteArrayOutputStream out = new ByteArrayOutputStream();
    private final ByteArrayOutputStream err = new ByteArrayOutputStream();
    private final ClusterCheckTest.Recorded api = ClusterCheckTest.rolledOut();
    private final List<Map<String, String>> opened = new ArrayList<>();
    private IOException noAccess;
    private Path script;

    @BeforeEach
    void registerTheDriver() throws SQLException, IOException {
        DriverManager.registerDriver(driver);
        script = folder.resolve("migration-script-pg.sql");
        Files.write(script, SCRIPT.getBytes(StandardCharsets.UTF_8));
        fingerprintFile(MigAceCheckTest.ROLLING);
        // The guard of the mark says yes: this run has made the mark.
        ScriptedDatabase.Answer yes = new ScriptedDatabase.Answer();
        yes.rows.add(Arrays.<Object>asList(true));
        ScriptedDatabase.Answer none = new ScriptedDatabase.Answer();
        driver.database.answers.addAll(Arrays.asList(none, none, none, yes));
    }

    @AfterEach
    void removeTheDriver() throws SQLException {
        DriverManager.deregisterDriver(driver);
    }

    private void fingerprintFile(String text) throws IOException {
        Files.write(folder.resolve("migration-script-pg.json"), text.getBytes(StandardCharsets.UTF_8));
    }

    private static Map<String, String> pod() {
        Map<String, String> environment = new HashMap<>();
        environment.put("KUBERNETES_SERVICE_HOST", "10.96.0.1");
        return environment;
    }

    private int run(Map<String, String> environment, String... options) {
        List<String> args = new ArrayList<>(Arrays.asList("--url", "jdbc:scripted:shop", "--user", "owner"));
        args.addAll(Arrays.asList(options));
        args.add(script.toString());
        return Main.run(args.toArray(new String[0]), environment, new PrintStream(out, true), new PrintStream(err, true), null, variables -> {
            opened.add(variables);
            if (noAccess != null) {
                throw noAccess;
            }
            return api;
        });
    }

    private String said(ByteArrayOutputStream stream) {
        return new String(stream.toByteArray(), StandardCharsets.UTF_8);
    }

    private List<String> statements() {
        List<String> sent = new ArrayList<>(driver.database.sent);
        sent.removeIf(statement -> statement.startsWith("select set_config("));
        return sent;
    }

    static final List<String> WENT_ON = Arrays.asList("select 'the mark'", "select 'marked now'", "select 'the part'", "select 'cleaned up'");
    /** Without somebody to ask, a runner sends neither the statement that takes the mark back nor its guard. */
    static final List<String> NOBODY_ASKED = Arrays.asList("select 'the mark'", "select 'the part'", "select 'cleaned up'");
    static final List<String> TOOK_BACK = Arrays.asList("select 'the mark'", "select 'marked now'", "select 'take the mark back'", "select 'cleaned up'");

    // M7.10-AC-02, M7.10-AC-03
    @Test
    void thePhaseFinishAsksTheClusterBehindItsMarkAndGoesOnWhenEveryPodOfTheSetupRunsItsScript() {
        api.answer(ClusterCheckTest.PODS, ClusterCheckTest.pod("bookshop-1", "Running", NEW, false));

        int code = run(pod(), "--phase", "finish");

        assertEquals(0, code, said(err));
        assertEquals(WENT_ON, statements());
        // The namespace is the one of the pod of the run, and the setup and the fingerprint are those of the fingerprint file next to the script.
        assertEquals(Arrays.asList(ClusterCheckTest.DEPLOYMENTS, ClusterCheckTest.STATEFUL_SETS, ClusterCheckTest.PODS), api.asked);
        assertEquals("", said(err));
    }

    // M7.10-AC-04
    @Test
    void thePhaseFinishStopsTakesItsMarkBackAndEndsWithAnErrorWhileAPodOfAnOlderReleaseIsLeft() {
        api.answer(ClusterCheckTest.PODS, ClusterCheckTest.pod("bookshop-1", "Running", NEW, false), ClusterCheckTest.pod("bookshop-0", "Running", OLD, true));

        int code = run(pod(), "--phase", "finish");

        assertEquals(1, code);
        assertEquals(TOOK_BACK, statements());
        assertEquals("The phase finish does not go on, and its mark is taken back: the cluster does not show that every instance of the application runs this release." + LINE
            + "These pods of the setup bookshop do not run the migration script of this run, " + NEW + ":" + LINE
            + "  shop/bookshop-0  1.1.0 (" + OLD + ")  running, terminating" + LINE, said(err));
    }

    // M7.10-AC-02
    @Test
    void theOptionNamespacesNamesMoreNamespacesBesideTheOneOfThePod() {
        run(pod(), "--phase", "finish", "--namespaces", "reports, tools,shop");

        assertEquals(Arrays.asList("shop", "reports", "tools"), namespacesAsked());
        // The namespace of the pod is named again in the option: it is asked once, with its three lists.
        assertEquals(9, api.asked.size(), api.asked.toString());
    }

    private List<String> namespacesAsked() {
        List<String> namespaces = new ArrayList<>();
        for (String path : api.asked) {
            String namespace = path.replaceAll(".*/namespaces/([^/]+)/.*", "$1");
            if (!namespaces.contains(namespace)) {
                namespaces.add(namespace);
            }
        }
        return namespaces;
    }

    // M7.10-AC-06
    @Test
    void theOptionNoClusterCheckSwitchesTheVetoOffAndTheRunSaysSoInItsFirstLine() {
        api.answer(ClusterCheckTest.PODS, ClusterCheckTest.pod("bookshop-0", "Running", OLD, false));

        int code = run(pod(), "--phase", "finish", "--no-cluster-check");

        assertEquals(0, code, said(err));
        assertEquals(NOBODY_ASKED, statements());
        assertEquals(Collections.emptyList(), opened);
        assertTrue(said(out).startsWith("The cluster is not asked whether older instances of the application still run: --no-cluster-check." + LINE), said(out));
    }

    // M7.10-AC-06
    @Test
    void outsideAClusterThereIsNoVetoAndTheRunSaysThatNobodyCheckedForOlderInstances() {
        int code = run(Collections.emptyMap(), "--phase", "finish");

        assertEquals(0, code, said(err));
        assertEquals(NOBODY_ASKED, statements());
        assertEquals(Collections.emptyList(), opened);
        assertTrue(said(out).startsWith("Nobody checks whether older instances of the application still run: this run is not in a cluster." + LINE), said(out));
    }

    // M7.10-AC-04
    @Test
    void aPodWithoutAccessToTheApiStopsThePhaseFinish() {
        noAccess = new IOException("The pod has no file /var/run/secrets/kubernetes.io/serviceaccount/token.");

        int code = run(pod(), "--phase", "finish");

        assertEquals(1, code);
        assertEquals(TOOK_BACK, statements());
        assertTrue(said(err).contains("The API of the cluster cannot be reached: The pod has no file /var/run/secrets/kubernetes.io/serviceaccount/token." + LINE), said(err));
    }

    // M7.10-AC-04: no information means no finish.
    @Test
    void aRunThatDoesNotKnowItsSetupStopsThePhaseFinish() throws IOException {
        fingerprintFile(MigAceCheckTest.ROLLING.replace("\"name\": \"bookshop\",\n  ", ""));
        assertEquals(1, run(pod(), "--phase", "finish"));
        assertTrue(said(err).contains("The fingerprint file of the script names no setup, so the run cannot tell which pods use the schema. Set \"name\" in migace.yaml." + LINE), said(err));
        assertEquals(TOOK_BACK, statements());

        Files.delete(folder.resolve("migration-script-pg.json"));
        err.reset();
        driver.database.sent.clear();
        ScriptedDatabase.Answer yes = new ScriptedDatabase.Answer();
        yes.rows.add(Arrays.<Object>asList(true));
        driver.database.answers.clear();
        driver.database.answers.addAll(Arrays.asList(new ScriptedDatabase.Answer(), new ScriptedDatabase.Answer(), new ScriptedDatabase.Answer(), yes));
        assertEquals(1, run(pod(), "--phase", "finish"));
        assertTrue(said(err).contains("The script has no fingerprint file next to it, so the run cannot tell which pods use the schema. mig compile writes the file." + LINE), said(err));
        assertEquals(Collections.emptyList(), opened);
    }

    // M7.10-AC-07
    @Test
    void thePhaseStartLooksAtTheSetupAndWarnsAboutWhatThePhaseFinishWouldRefuseForAReasonOfTheSetup() {
        api.answers.clear();
        api.answer(ClusterCheckTest.DEPLOYMENTS, ClusterCheckTest.workload("bookshop", "bookshop", null, ClusterCheckTest.ROLLED_OUT))
            // During a rollout the pods of the release before run: that is no reason of the setup, and no word is said about it.
            .answer(ClusterCheckTest.PODS, ClusterCheckTest.pod("bookshop-0", "Running", OLD, false));

        int code = run(pod(), "--phase", "start");

        assertEquals(0, code, said(err));
        assertEquals(Arrays.asList(ClusterCheckTest.DEPLOYMENTS, ClusterCheckTest.STATEFUL_SETS, ClusterCheckTest.PODS), api.asked);
        assertEquals("warning: the phase finish would stop for this: The pod template of the deployment shop/bookshop has no annotation migace.openbrod.org/fingerprint. "
            + "The helper migace.podAnnotations of the chart of MIG-Ace writes it." + LINE, said(err));
        assertTrue(statements().contains("select 'the part'"));
    }

    // M7.10-AC-07
    @Test
    void withStrictSetupAProblemOfTheSetupIsAnErrorOfThePhaseStartAndNothingIsSent() {
        api.answers.clear();

        int code = run(pod(), "--phase", "start", "--strict-setup");

        assertEquals(1, code);
        assertEquals("The setup is not ready for the phase finish: No deployment and no stateful set in the namespace shop carries the label migace.openbrod.org/setup: bookshop "
            + "on its pod template. On a first install there is none yet." + LINE, said(err));
        assertEquals(Collections.emptyList(), driver.database.sent);
    }

    // M7.10-AC-07
    @Test
    void thePhaseStartWithASetupThatIsInOrderSaysNothingAndOutsideAClusterItAsksNobody() {
        assertEquals(0, run(pod(), "--phase", "start", "--strict-setup"), said(err));
        assertEquals("", said(err));
        assertEquals(1, opened.size());

        assertEquals(0, run(Collections.emptyMap(), "--phase", "start", "--strict-setup"), said(err));
        assertEquals(1, opened.size());
        assertFalse(said(out).contains("Nobody checks"), said(out));
    }

    // The runner as a program is a step of a deployment, a Job: it is no instance of the application and carries no marks.
    @Test
    void theCheckOfTheProgramInAPodAsksForNoMarks() {
        driver.database.answers.clear();
        ScriptedDatabase.Answer meta = new ScriptedDatabase.Answer();
        meta.rows.add(Arrays.<Object>asList("fingerprint", NEW));
        meta.rows.add(Arrays.<Object>asList("run", "done"));
        driver.database.answers.add(meta);

        int code = run(pod(), "--check");

        assertEquals(0, code, said(err));
        assertFalse(said(err).contains("MIGACE_SETUP"), said(err));
    }

    @Test
    void aRunWithoutAPhaseAsksTheClusterNothingTheApplicationIsStoppedThen() {
        assertEquals(0, run(pod()), said(err));

        assertEquals(Collections.emptyList(), opened);
        assertEquals("", said(err));
    }

    @Test
    void theUsageNamesTheOptionsOfACluster() {
        Main.run(new String[0], Collections.emptyMap(), new PrintStream(out, true), new PrintStream(err, true), null);

        String usage = said(err);
        assertTrue(usage.contains("  --namespaces <a,b>      with --phase in a cluster: more namespaces whose pods use the schema, beside the one of this run"), usage);
        assertTrue(usage.contains("  --no-cluster-check      with --phase finish in a cluster: does not ask the cluster whether older instances of the application still run"), usage);
        assertTrue(usage.contains("  --strict-setup          with --phase start in a cluster: fails when the setup is not ready for the phase finish, where it warns otherwise"), usage);
        assertEquals(2, run(pod(), "--namespaces"));
    }
}
