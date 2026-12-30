package shop;

import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.ConfigurableApplicationContext;

/** The bookshop: a small Spring Boot application with the six tables of the bookshop as entities, and for each an address that reads a row and one that adds a row. */
@SpringBootApplication
public class BookshopApplication {

    public static void main(String[] args) {
        SpringApplication application = new SpringApplication(BookshopApplication.class);
        // A cluster stops a pod with the signal TERM. A Java process that just takes it ends with the code 143, and
        // the cluster lists the pod as "Error" while a rollout takes it away. So the application closes down itself,
        // in the same order as always, and then ends with the code 0.
        application.setRegisterShutdownHook(false);
        // The signal can come at any moment, also between the last step of the start and the next line of this
        // method. So the hook is there before the start, and it knows the context from the moment that Spring has made it.
        AtomicReference<ConfigurableApplicationContext> made = new AtomicReference<>();
        AtomicBoolean failed = new AtomicBoolean();
        application.addInitializers(made::set);
        Runtime.getRuntime().addShutdownHook(new Thread(() -> {
            ConfigurableApplicationContext context = made.get();
            if (context != null) {
                context.close();
            }
            // An application that could not start keeps the code of its failure.
            if (!failed.get()) {
                Runtime.getRuntime().halt(0);
            }
        }, "end-with-0"));
        try {
            application.run(args);
        } catch (RuntimeException | Error failure) {
            failed.set(true);
            throw failure;
        }
    }
}
