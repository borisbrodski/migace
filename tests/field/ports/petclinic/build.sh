# build.sh <folder outside this repository> — Spring PetClinic (Apache License 2.0) from its official repository, and the jars of its oldest schema for PostgreSQL and of 14 December 2026
set -e; mkdir -p "$1"; cd "$1"; [ -d source ] || git clone -q https://github.com/spring-projects/spring-petclinic.git source
for c in 43beff9 3be767b; do [ -d at-$c ] || git -C source worktree add -q ../at-$c $c; (cd at-$c; ls target/*.jar 2>/dev/null || MAVEN_OPTS="-Xmx700m" sh ./mvnw -q -B -DskipTests -Dcheckstyle.skip -Dspring-javaformat.skip -Dmaven.repo.local=../m2 package); done
