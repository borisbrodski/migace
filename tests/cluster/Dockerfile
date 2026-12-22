# The image of one release of the sample: the application, which is also the runner of its own migration script.
# It names no user. A cluster gives it one, and the tests enforce the level "restricted" of pod security.
FROM eclipse-temurin:21-jre
COPY bookshop.jar /app/bookshop.jar
ENTRYPOINT ["java", "-Xmx256m", "-Djava.io.tmpdir=/tmp", "-jar", "/app/bookshop.jar"]
