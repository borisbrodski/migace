package org.openbrod.migace;

import java.io.IOException;

/** The API of a cluster, as far as the runner uses it: it reads lists, and nothing else. */
interface ClusterApi {

    /** Opens the API as the pod of this run reaches it, from the variables of its environment. */
    interface OfThePod {
        ClusterApi open(java.util.Map<String, String> environment) throws IOException;
    }

    /** What the cluster answers to one request: the status of HTTP and the body. */
    final class Answer {
        final int status;
        final String body;

        Answer(int status, String body) {
            this.status = status;
            this.body = body;
        }
    }

    /** Reads a path of the API, such as {@code /api/v1/namespaces/shop/pods}. */
    Answer get(String path) throws IOException;

    /** The namespace of the pod that asks. */
    String namespace();
}
