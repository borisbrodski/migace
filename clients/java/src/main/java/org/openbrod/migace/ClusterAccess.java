package org.openbrod.migace;

import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.NoSuchFileException;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import java.security.cert.Certificate;
import java.security.cert.CertificateFactory;
import java.time.Duration;
import java.util.Map;
import javax.net.ssl.SSLContext;
import javax.net.ssl.TrustManagerFactory;

/**
 * The API of the cluster as a pod reaches it: at the address of its environment, with the token of its service
 * account, over a connection that the certificate of the cluster proves. It is plain HTTPS of Java; it only reads.
 */
final class ClusterAccess implements ClusterApi {

    /** Where a cluster mounts the token, the certificate and the namespace of the service account into a pod. */
    static final Path SERVICE_ACCOUNT = Paths.get("/var/run/secrets/kubernetes.io/serviceaccount");

    final String address;
    private final String namespace;
    private final String token;
    private final HttpClient client;

    private ClusterAccess(String address, String namespace, String token, HttpClient client) {
        this.address = address;
        this.namespace = namespace;
        this.token = token;
        this.client = client;
    }

    static ClusterAccess ofThePod(Map<String, String> environment, Path serviceAccount) throws IOException {
        String host = environment.get("KUBERNETES_SERVICE_HOST");
        String port = environment.getOrDefault("KUBERNETES_SERVICE_PORT", "443");
        String token = text(serviceAccount.resolve("token"));
        String namespace = text(serviceAccount.resolve("namespace"));
        try (InputStream certificates = Files.newInputStream(existing(serviceAccount.resolve("ca.crt")))) {
            KeyStore trusted = KeyStore.getInstance(KeyStore.getDefaultType());
            trusted.load(null, null);
            for (Certificate certificate : CertificateFactory.getInstance("X.509").generateCertificates(certificates)) {
                trusted.setCertificateEntry("cluster-" + trusted.size(), certificate);
            }
            TrustManagerFactory factory = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
            factory.init(trusted);
            SSLContext context = SSLContext.getInstance("TLS");
            context.init(null, factory.getTrustManagers(), null);
            HttpClient client = HttpClient.newBuilder().sslContext(context).connectTimeout(Duration.ofSeconds(10)).build();
            return new ClusterAccess("https://" + (host.contains(":") ? "[" + host + "]" : host) + ":" + port, namespace, token, client);
        } catch (GeneralSecurityException e) {
            throw new IOException("The certificate of the cluster in " + serviceAccount.resolve("ca.crt") + " cannot be read: " + e.getMessage(), e);
        }
    }

    private static Path existing(Path file) throws IOException {
        if (!Files.isReadable(file)) {
            throw new NoSuchFileException("The pod has no file " + file + ". The cluster mounts the token of the service account there, "
                + "unless automountServiceAccountToken is false for the pod or its service account");
        }
        return file;
    }

    private static String text(Path file) throws IOException {
        return new String(Files.readAllBytes(existing(file)), StandardCharsets.UTF_8).trim();
    }

    @Override public String namespace() {
        return namespace;
    }

    @Override public Answer get(String path) throws IOException {
        HttpRequest request = HttpRequest.newBuilder(URI.create(address + path)).timeout(Duration.ofSeconds(30))
            .header("Authorization", "Bearer " + token).header("Accept", "application/json").GET().build();
        try {
            HttpResponse<String> response = client.send(request, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            return new Answer(response.statusCode(), response.body());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IOException("The request was interrupted.", e);
        }
    }
}
