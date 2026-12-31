# The mock application of the tree of T7 as an image: the runner of MIG-Ace, Node, and one release with its script.
FROM docker.io/library/eclipse-temurin:21-jre
ENV JAVA_TOOL_OPTIONS=-Xmx96m
COPY base /app
COPY release /app/release
USER 10001
ENTRYPOINT ["sh", "/app/start.sh"]
