# The image of one release of the sample: the application, which is also the runner of its own migration script.
# It names a user by its number, and not root: Kubernetes refuses a pod that must not run as root when its image
# does not say so. OpenShift puts a user id of the project in its place. The tests enforce the level "restricted".
FROM eclipse-temurin:21-jre
COPY bookshop.jar /app/bookshop.jar
USER 10001
ENTRYPOINT ["java", "-Xmx256m", "-Djava.io.tmpdir=/tmp", "-jar", "/app/bookshop.jar"]
