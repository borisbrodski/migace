# An older instance of the Spring Boot sample (migrates at its start, the default) starts once more
# after the database was upgraded by the sample's own next state plus one new view.
cd /workspace/migace; SB=samples/spring-boot-bookshop; W=/workspace/scratch/claude-sample-next
rm -rf $W; mkdir -p $W; cp -r $SB/src/main/migace/. $W/; cp -r $SB/next-state/src/main/migace/. $W/
printf '\ncreate view v_books_with_language as select id, title, language from book;\n' >> $W/schema/110-views.sql
node "${MIG:-cli/bin/mig.mjs}" compile --project $W 2>&1 | tail -3
N=$W/build/migace/migration-script-pg.sql; J=$SB/build/libs/spring-boot-bookshop-1.3.0.jar
O=/workspace/scratch/claude-sample-old/migration-script-pg.sql; mkdir -p ${O%/*}; I=$(unzip -Z1 $J | grep 'migration-script-pg.sql$'); echo "in the jar: $I"; unzip -p $J "$I" > $O; unzip -p $J "${I%.sql}.json" > ${O%.sql}.json; head -c 300 $O
R=/workspace/runner/migace-runner-0.1.0-SNAPSHOT/bin/migace-runner; D=claude_older_instance; U="--url jdbc:postgresql://127.0.0.1:5432/$D --user postgres"
P="psql -h 127.0.0.1 -U postgres -q"
$P -c "drop database if exists $D" -c "create database $D"
start() { timeout 60 java -jar $J --server.port=18095 --spring.datasource.url=jdbc:postgresql://127.0.0.1:5432/$D --spring.datasource.username=postgres "$@" > /tmp/older.log 2>&1 & sleep 25; echo "http: $(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:18095/books)"; pkill -f server.port=18095; wait; grep -E "migace|Started|ERROR|Caused" /tmp/older.log | cut -c1-330 | head -14; }
views() { $P -d $D -Atc "select 'view '||viewname from pg_views where schemaname='public' order by 1" -c "select key||'='||left(value,40) from mig_meta where key in ('release','fingerprint')" -c "select 'column book.'||column_name from information_schema.columns where table_name='book' and column_name='language'"; }
echo "--- 1. install with the older build"; $R migrate $U --install --yes $O 2>&1 | tail -1
echo "--- 2. upgrade with the newer build"; $R migrate $U --yes $N 2>&1 | tail -4; views; $R check $U $N | cut -c1-200
echo "--- 3. the older instance starts once more"; start
views
echo "--- 4. the newer build's check"; $R check $U $N | cut -c1-500
