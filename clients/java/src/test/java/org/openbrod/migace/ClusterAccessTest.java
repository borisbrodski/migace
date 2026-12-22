package org.openbrod.migace;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.sun.net.httpserver.HttpsConfigurator;
import com.sun.net.httpserver.HttpsServer;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.KeyStore;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import javax.net.ssl.KeyManagerFactory;
import javax.net.ssl.SSLContext;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

// M7.10 choice 2: plain HTTPS of Java, with the token and the certificate of the service account of the pod.
class ClusterAccessTest {

    @TempDir
    Path folder;

    private final List<HttpsServer> servers = new ArrayList<>();
    private final List<String> requests = new ArrayList<>();

    @AfterEach
    void stop() {
        servers.forEach(server -> server.stop(0));
    }

    /** A key and its certificate for 127.0.0.1, made by the keytool of this JDK. Returns the certificate as the cluster gives it to a pod. */
    private Path certificate(String name) throws Exception {
        Path store = folder.resolve(name + ".p12");
        Path certificate = folder.resolve(name + ".crt");
        String keytool = new File(System.getProperty("java.home"), "bin/keytool").getPath();
        run(keytool, "-genkeypair", "-alias", "api", "-keyalg", "RSA", "-keysize", "2048", "-validity", "2", "-dname", "CN=kubernetes", "-ext", "san=ip:127.0.0.1",
            "-keystore", store.toString(), "-storetype", "PKCS12", "-storepass", "changeit", "-keypass", "changeit");
        run(keytool, "-exportcert", "-rfc", "-alias", "api", "-keystore", store.toString(), "-storepass", "changeit", "-file", certificate.toString());
        return certificate;
    }

    private static void run(String... command) throws Exception {
        Process process = new ProcessBuilder(command).redirectErrorStream(true).start();
        String said = new String(process.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
        assertEquals(0, process.waitFor(), said);
    }

    /** An API server with the key of the given name. It answers every path with one line, and records the path and who asked. */
    private int serving(String name, int status) throws Exception {
        KeyStore keys = KeyStore.getInstance("PKCS12");
        try (InputStream in = Files.newInputStream(folder.resolve(name + ".p12"))) {
            keys.load(in, "changeit".toCharArray());
        }
        KeyManagerFactory factory = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());
        factory.init(keys, "changeit".toCharArray());
        SSLContext context = SSLContext.getInstance("TLS");
        context.init(factory.getKeyManagers(), null, null);
        HttpsServer server = HttpsServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.setHttpsConfigurator(new HttpsConfigurator(context));
        server.createContext("/", exchange -> {
            requests.add(exchange.getRequestMethod() + " " + exchange.getRequestURI() + " as " + exchange.getRequestHeaders().getFirst("Authorization")
                + " accepting " + exchange.getRequestHeaders().getFirst("Accept"));
            byte[] body = "{\"items\": []}".getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(status, body.length);
            exchange.getResponseBody().write(body);
            exchange.close();
        });
        server.start();
        servers.add(server);
        return server.getAddress().getPort();
    }

    /** The folder that a cluster mounts into a pod: the token of the service account, the certificate of the cluster, the namespace. */
    private Path secrets(Path certificate) throws IOException {
        Path secrets = Files.createDirectories(folder.resolve("serviceaccount"));
        Files.write(secrets.resolve("token"), "the-token\n".getBytes(StandardCharsets.UTF_8));
        Files.write(secrets.resolve("namespace"), "shop".getBytes(StandardCharsets.UTF_8));
        Files.copy(certificate, secrets.resolve("ca.crt"));
        return secrets;
    }

    private static Map<String, String> pod(int port) {
        Map<String, String> environment = new HashMap<>();
        environment.put("KUBERNETES_SERVICE_HOST", "127.0.0.1");
        environment.put("KUBERNETES_SERVICE_PORT", String.valueOf(port));
        return environment;
    }

    @Test
    void itReadsAPathOfTheApiWithTheTokenOfTheServiceAccountOverAConnectionThatTheCertificateOfTheClusterProves() throws Exception {
        Path certificate = certificate("cluster");
        int port = serving("cluster", 200);
        ClusterAccess access = ClusterAccess.ofThePod(pod(port), secrets(certificate));

        ClusterApi.Answer answer = access.get("/api/v1/namespaces/shop/pods?labelSelector=migace.openbrod.org%2Fsetup%3Dbookshop&limit=500");

        assertEquals(200, answer.status);
        assertEquals("{\"items\": []}", answer.body);
        assertEquals("shop", access.namespace());
        assertEquals(List.of("GET /api/v1/namespaces/shop/pods?labelSelector=migace.openbrod.org%2Fsetup%3Dbookshop&limit=500 as Bearer the-token accepting application/json"), requests);
    }

    @Test
    void anAnswerThatIsARefusalIsGivenWithItsStatus() throws Exception {
        Path certificate = certificate("cluster");
        int port = serving("cluster", 403);

        assertEquals(403, ClusterAccess.ofThePod(pod(port), secrets(certificate)).get("/api/v1/namespaces/shop/pods").status);
    }

    @Test
    void aServerWithAnotherCertificateThanTheOneOfTheClusterIsNotTalkedTo() throws Exception {
        Path ofTheCluster = certificate("cluster");
        certificate("stranger");
        int port = serving("stranger", 200);
        ClusterAccess access = ClusterAccess.ofThePod(pod(port), secrets(ofTheCluster));

        assertThrows(IOException.class, () -> access.get("/api/v1/namespaces/shop/pods"));
        assertEquals(List.of(), requests);
    }

    @Test
    void aPodWithoutTheFilesOfItsServiceAccountIsToldWhichFileIsMissing() throws Exception {
        Path secrets = secrets(certificate("cluster"));
        Files.delete(secrets.resolve("token"));

        IOException failure = assertThrows(IOException.class, () -> ClusterAccess.ofThePod(pod(1), secrets));

        assertTrue(failure.getMessage().startsWith("The pod has no file " + secrets.resolve("token") + ". The cluster mounts the token of the service account there"), failure.getMessage());
    }

    @Test
    void theAddressOfTheApiIsThatOfTheEnvironmentAlsoWithAnAddressOfIpVersion6AndWithoutAPort() throws Exception {
        Path secrets = secrets(certificate("cluster"));
        Map<String, String> six = new HashMap<>();
        six.put("KUBERNETES_SERVICE_HOST", "fd00::1");
        six.put("KUBERNETES_SERVICE_PORT", "6443");
        Map<String, String> plain = new HashMap<>();
        plain.put("KUBERNETES_SERVICE_HOST", "10.96.0.1");

        assertEquals("https://[fd00::1]:6443", ClusterAccess.ofThePod(six, secrets).address);
        assertEquals("https://10.96.0.1:443", ClusterAccess.ofThePod(plain, secrets).address);
    }
}
