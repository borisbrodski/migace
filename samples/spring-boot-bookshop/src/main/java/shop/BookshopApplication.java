package shop;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.ConfigurableApplicationContext;

/** The bookshop: a small Spring Boot application with three entities and one address that reads and writes books. */
@SpringBootApplication
public class BookshopApplication {

    public static void main(String[] args) {
        SpringApplication application = new SpringApplication(BookshopApplication.class);
        // A cluster stops a pod with the signal TERM. A Java process that just takes it ends with the code 143, and
        // the cluster lists the pod as "Error" while a rollout takes it away. So the application closes down itself,
        // in the same order as always, and then ends with the code 0.
        application.setRegisterShutdownHook(false);
        ConfigurableApplicationContext context = application.run(args);
        Runtime.getRuntime().addShutdownHook(new Thread(() -> {
            context.close();
            Runtime.getRuntime().halt(0);
        }, "end-with-0"));
    }
}
