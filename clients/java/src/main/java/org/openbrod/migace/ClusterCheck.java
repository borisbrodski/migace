package org.openbrod.migace;

import java.io.IOException;
import java.io.UnsupportedEncodingException;
import java.net.URLEncoder;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Asks a cluster which pods of a setup run which migration script. The phase finish of a rolling upgrade goes on
 * only when no older instance of the application is left; the database is never asked that, the cluster is.
 *
 * <p>The pods of a setup carry the label {@value #SETUP_LABEL} with the name of the setup, and the annotation
 * {@value #FINGERPRINT_ANNOTATION} with the fingerprint of the script that their image holds. Every deployment and
 * stateful set whose pod template has the label must be rolled out completely, and every pod with the label that
 * has not ended must carry the fingerprint of the script of this run. No information means no finish: a list that
 * cannot be read stops it like an older pod.
 */
final class ClusterCheck {

    static final String SETUP_LABEL = "migace.openbrod.org/setup";
    static final String FINGERPRINT_ANNOTATION = "migace.openbrod.org/fingerprint";

    /** What stands against the phase finish. */
    static final class Findings {
        /** What is wrong with the setup itself: a missing right, no workload, a pod template without its marks, a cluster that gives no answer. */
        final List<String> setup = new ArrayList<>();
        /** What a rollout that is not over leaves: a workload that is not rolled out, pods of another script. */
        final List<String> rollout = new ArrayList<>();

        /** The reason to stop the phase finish, or nothing when every pod of the setup runs the script. */
        String refusal() {
            List<String> all = new ArrayList<>(setup);
            all.addAll(rollout);
            return all.isEmpty() ? null : String.join("\n", all);
        }
    }

    /** The cluster gave no answer that can be used. The message is the finding. */
    private static final class NoAnswer extends Exception {
        private static final long serialVersionUID = 1L;

        NoAnswer(String message) {
            super(message);
        }
    }

    private final ClusterApi api;
    private final List<String> namespaces;
    private final FingerprintFile file;
    private final String setup;
    private final String fingerprint;
    private final List<String> compatible;

    /** `file` is the fingerprint file of the script of the run: its setup, its fingerprint, and the older releases, the oldest first, which is the order in which pods are listed. */
    ClusterCheck(ClusterApi api, List<String> namespaces, FingerprintFile file) {
        this.api = api;
        this.namespaces = namespaces;
        this.file = file;
        this.setup = file.name;
        this.fingerprint = file.fingerprint;
        this.compatible = file.compatible;
    }

    Findings look() {
        Findings findings = new Findings();
        List<String[]> others = new ArrayList<>();
        boolean workloads = false;
        try {
            for (String namespace : namespaces) {
                String apps = "/apis/apps/v1/namespaces/" + namespace + "/";
                workloads |= workloads(findings, namespace, "deployment", items(apps + "deployments?limit=500", "deployments", namespace));
                workloads |= workloads(findings, namespace, "stateful set", items(apps + "statefulsets?limit=500", "stateful sets", namespace));
                String pods = "/api/v1/namespaces/" + namespace + "/pods?labelSelector=" + encoded(SETUP_LABEL + "=" + setup) + "&limit=500";
                for (Object pod : items(pods, "pods", namespace)) {
                    String phase = String.valueOf(Json.at(pod, "status", "phase"));
                    Object carried = Json.at(pod, "metadata", "annotations", FINGERPRINT_ANNOTATION);
                    // A pod that has ended runs nothing. Every other one counts: pending, not ready, terminating.
                    if (!phase.equals("Succeeded") && !phase.equals("Failed") && !fingerprint.equals(carried)) {
                        others.add(new String[] {
                            namespace + "/" + Json.at(pod, "metadata", "name"), carried == null ? null : carried.toString(),
                            phase.toLowerCase(Locale.ROOT) + (Json.at(pod, "metadata", "deletionTimestamp") == null ? "" : ", terminating"),
                        });
                    }
                }
            }
        } catch (NoAnswer e) {
            findings.setup.add(e.getMessage());
            return findings;
        }
        if (!workloads) {
            findings.setup.add("No deployment and no stateful set in the namespace" + (namespaces.size() == 1 ? " " : "s ") + String.join(", ", namespaces)
                + " carries the label " + SETUP_LABEL + ": " + setup + " on its pod template. On a first install there is none yet.");
        }
        if (!others.isEmpty()) {
            // The oldest release first, then a script that this one does not know, then a pod that names none; among equals, the name decides.
            others.sort((a, b) -> rank(a[1]) != rank(b[1]) ? Integer.compare(rank(a[1]), rank(b[1])) : a[0].compareTo(b[0]));
            // A host thinks in releases, and the fingerprint proves which build it is: both, where the build knows the name.
            findings.rollout.add("These pods of the setup " + setup + " do not run the " + (file.release == null ? "migration script" : "release") + " of this run, " + file.shown(fingerprint) + ":");
            for (String[] pod : others) {
                findings.rollout.add("  " + pod[0] + "  " + (pod[1] == null ? "no annotation " + FINGERPRINT_ANNOTATION : file.shown(pod[1])) + "  " + pod[2]);
            }
        }
        return findings;
    }

    private int rank(String carried) {
        if (carried == null) {
            return compatible.size() + 1;
        }
        int known = compatible.indexOf(carried);
        return known < 0 ? compatible.size() : known;
    }

    /** Looks at the workloads of a kind whose pod template carries the label of the setup, and says whether there is one. */
    private boolean workloads(Findings findings, String namespace, String kind, List<Object> all) {
        boolean found = false;
        for (Object workload : all) {
            if (!setup.equals(Json.at(workload, "spec", "template", "metadata", "labels", SETUP_LABEL))) {
                continue;
            }
            found = true;
            String name = "The " + kind + " " + namespace + "/" + Json.at(workload, "metadata", "name");
            if (Json.at(workload, "spec", "template", "metadata", "annotations", FINGERPRINT_ANNOTATION) == null) {
                findings.setup.add("The pod template of t" + name.substring(1) + " has no annotation " + FINGERPRINT_ANNOTATION
                    + ". The helper migace.podAnnotations of the chart of MIG-Ace writes it.");
            }
            String behind = notRolledOut(kind, workload);
            if (behind != null) {
                findings.rollout.add(name + " is not rolled out completely: " + behind);
            }
        }
        return found;
    }

    /** Why a workload is not rolled out completely, or nothing when it is: the cluster has seen its newest form, and every replica is of it and serves. */
    private static String notRolledOut(String kind, Object workload) {
        Object wanted = Json.at(workload, "spec", "replicas");
        long replicas = wanted == null ? 1 : number(wanted);
        if (number(Json.at(workload, "status", "observedGeneration")) < number(Json.at(workload, "metadata", "generation"))) {
            return "the cluster has not looked at its newest form yet.";
        }
        long updated = number(Json.at(workload, "status", "updatedReplicas"));
        if (kind.equals("deployment")) {
            long available = number(Json.at(workload, "status", "availableReplicas"));
            long pods = number(Json.at(workload, "status", "replicas"));
            return updated == replicas && available == replicas && pods == replicas ? null
                : "of " + replicas + " replicas " + updated + " are updated and " + available + " available, and it has " + pods + " pods.";
        }
        Object current = Json.at(workload, "status", "currentRevision");
        if (current != null && !current.equals(Json.at(workload, "status", "updateRevision"))) {
            return "its pods are of two revisions.";
        }
        long ready = number(Json.at(workload, "status", "readyReplicas"));
        return updated == replicas && ready == replicas ? null : "of " + replicas + " replicas " + updated + " are updated and " + ready + " ready.";
    }

    /** A number of a status; one that the cluster leaves out is 0. */
    private static long number(Object value) {
        return value instanceof Number ? ((Number) value).longValue() : 0;
    }

    /** The items of a list of the API, read to the end of its pages. */
    private List<Object> items(String path, String things, String namespace) throws NoAnswer {
        List<Object> items = new ArrayList<>();
        String next = "";
        do {
            String asked = path + (next.isEmpty() ? "" : "&continue=" + encoded(next));
            ClusterApi.Answer answer;
            try {
                answer = api.get(asked);
            } catch (IOException e) {
                throw new NoAnswer("The API of the cluster cannot be reached: " + e.getMessage() + ".");
            }
            if (answer.status == 401 || answer.status == 403) {
                throw new NoAnswer(String.join("\n",
                    "The service account of this run may not read the " + things + " of the namespace " + namespace + " (HTTP " + answer.status + "). "
                        + "A Role with these rules grants what the run reads:",
                    "  - apiGroups: [\"\"]", "    resources: [\"pods\"]", "    verbs: [\"get\", \"list\"]",
                    "  - apiGroups: [\"apps\"]", "    resources: [\"deployments\", \"statefulsets\"]", "    verbs: [\"get\", \"list\"]",
                    "The chart of MIG-Ace has the Role, the RoleBinding and the ServiceAccount: the template migace.rbac."));
            }
            if (answer.status != 200) {
                throw new NoAnswer("The cluster answered HTTP " + answer.status + " to " + asked + ".");
            }
            Object list;
            try {
                list = Json.read(answer.body);
            } catch (Json.Unreadable e) {
                throw new NoAnswer("The answer of the cluster to " + asked + " cannot be read: " + e.getMessage() + ".");
            }
            if (!(Json.at(list, "items") instanceof List)) {
                throw new NoAnswer("The answer of the cluster to " + asked + " cannot be read: it has no list of items.");
            }
            items.addAll((List<?>) Json.at(list, "items"));
            Object more = Json.at(list, "metadata", "continue");
            next = more == null ? "" : more.toString();
        } while (!next.isEmpty());
        return items;
    }

    private static String encoded(String value) {
        try {
            return URLEncoder.encode(value, "UTF-8");
        } catch (UnsupportedEncodingException e) {
            throw new IllegalStateException(e);
        }
    }
}
