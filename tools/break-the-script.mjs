#!/usr/bin/env node
// Proof that the tests notice a broken migration script: breaks one rule of the SQL in the script at a time
// and runs the tests. A mutation tool sees this SQL only as text, so the breaks are listed here by hand.
// Stored expected texts are rewritten during the series and restored afterwards, so that only tests of behaviour count.
// Usage: node tools/break-the-script.mjs       (needs a clean working tree in migql/test and takes some minutes)
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const file = `${root}databases/postgresql/src/script.ts`;

const BREAKS = [
    ['a part counts as run when any step is done', "r.state = 'done' and r.step = r.steps);", "r.state = 'done');"],
    ['the run lock is never taken', 'while not pg_try_advisory_lock(${LOCK_KEY}) loop', 'while false loop'],
    ['the waiting run keeps its transaction open', '        commit;\n        perform pg_sleep(0.2);\n        commit;', '        perform pg_sleep(0.2);'],
    ['a started step is not marked abandoned', "set state = 'abandoned', ended_at = clock_timestamp()", "set state = 'started', ended_at = clock_timestamp()"],
    ['a step outside a transaction is not marked done', "    perform pg_temp.migace_end_try('done', null, null, null, null);\n    perform pg_temp.migace_log('done', p_snippet, p_part, p_step, null);\n    if v_untrue > 0 then",
        "    perform pg_temp.migace_end_try('started', null, null, null, null);\n    perform pg_temp.migace_log('done', p_snippet, p_part, p_step, null);\n    if v_untrue > 0 then"],
    ['a failed snippet is stored as done', "and r.state = 'failed') then 'failed'", "and r.state = 'failed') then 'done'"],
    ['a run without steps is stored as done', "when v_executed = 0 then 'nothing to do' else 'done' end", "when v_executed = 0 then 'done' else 'done' end"],
    ['the lock time limit is not set', "select set_config('lock_timeout', lock_limit, false), ", 'select '],
    ['the default of lock attempts is 1', "lock_attempts: '90',", "lock_attempts: '1',"],
    ['the done row of a step is not written', "            perform pg_temp.migace_end_try('done', null, null, null, null);\n            perform pg_temp.migace_log('done'",
        "            perform 1;\n            perform pg_temp.migace_log('done'"],
    ['a done step is looked up without its number', "and r.step = p_step and r.state = 'done' order by r.id desc limit 1;", "and r.state = 'done' order by r.id desc limit 1;"],
    // M4.4
    ['the ledger is looked for in the whole search path', "const ledger = `to_regclass(quote_ident(${RUN_SCHEMA}) || '.${prefix}meta')`;", "const ledger = `to_regclass('${prefix}meta')`;"],
    ['the search path of the session stays behind the schema', "    where trim(name) <> ''), false)`),", "    where trim(name) <> '') || ', ' || current_setting('search_path'), false)`),"],
    ['the lock is a hash of the name of the schema', 'const LOCK_KEY = `(1296648001::bigint << 32) | quote_ident(${RUN_SCHEMA})::regnamespace::oid::bigint`;',
        "const LOCK_KEY = `hashtext('migace ' || ${RUN_SCHEMA})`;"],
    ['the last part does not release the lock', '        perform pg_advisory_unlock((1296648001::bigint << 32) | v_schema::bigint);', '        perform 1;'],
    ['the last part does not drop the functions', "        execute 'drop routine ' || v_function;", '        null;'],
    ['the last part does not empty the settings', "statement(`select set_config('migace.' || name, '', false) from unnest(", 'statement(`select 1 from unnest('],
    ['the last part does not set the search path back', "statement(`select set_config('search_path', current_setting('migace.session_search_path'), false),", 'statement(`select 1,'],
    ['a parameter that the script does not know is ignored', '    if v_unknown is not null then', '    if false then'],
    ['a retired part runs', '    if (part.retired !== undefined) {', '    if (false) {'],
    ['the try of a step inside a transaction is not started', "            if p_stop is not null then\n                raise exception using message = p_stop, errcode = 'MA001';",
        "            perform set_config('migace.try', '', false);\n            if p_stop is not null then\n                raise exception using message = p_stop, errcode = 'MA001';"],
    // M4.5
    ['a part is looked up by its present name only', "and r.part = any(p_names) and r.state = 'done' and r.step = r.steps);", "and r.part = p_names[1] and r.state = 'done' and r.step = r.steps);"],
    ['a done step is looked up by its present name only', "r.part = any(array[p_part] || p_former) and r.step = p_step and r.state = 'done'", "r.part = p_part and r.step = p_step and r.state = 'done'"],
    ['a part that cannot be placed never stops the run', '    if v_pending is null then', '    if true then'],
    // M4.6
    ['a schema with objects and no ledger is installed over', "        if v_objects is not null then\n            perform set_config('migace.failed', format('This schema has objects", "        if false then\n            perform set_config('migace.failed', format('This schema has objects"],
    ['a missing extension does not stop the run', '    if v_missing is not null then', '    if false then'],
    ['an install runs the snippets', "    if (p_uid = '${INSTALL}') <> (current_setting('migace.mode') = 'install') then", "    if p_uid = '${INSTALL}' and current_setting('migace.mode') <> 'install' then"],
    ['a snippet of an install is not recorded as included', "        when current_setting('migace.mode') = 'install' then 'included'", "        when false then 'included'"],
    ['an object with the same checksum is replaced', '    if v_installed is not distinct from p_checksum and v_exists and', '    if false and'],
    ['a missing object is not created again', '    if v_installed is not distinct from p_checksum and v_exists and', '    if v_installed is not distinct from p_checksum and'],
    ['a function is dropped to get a new body', '                    execute p_replace;', "                    raise exception using errcode = '42P13';"],
    ['the views built on a view are not created again', '        elsif v_known ? (v_entry ->> \'name\') then', '        elsif false then'],
    ['the permissions of a replaced view are lost', "    for v_entry in select value from jsonb_array_elements(v_saved) loop\n        perform pg_temp.migace_give_back(v_entry ->> 'grants');", "    for v_entry in select value from jsonb_array_elements(v_saved) loop\n        perform 1;"],
    ['an object that the script no longer has stays', "        v_views := array(select o.identity from ${t('object')} o where o.kind = 'view' and ('view ' || o.identity) <> all(p_script) order by o.identity);", "        v_views := array[]::text[];"],
    ['an object of an administrator is not listed', "        raise notice 'Left alone, not installed by MIG-Ace: %', v_unknown;", '        null;'],
    ['the views on a changed column stay', '                perform pg_temp.migace_clear_views(p_snippet, p_part, p_columns);', '                null;'],
    ['the permissions of a view on a changed column are lost', "            insert into ${t('object')} (kind, identity, checksum, saved_grants) values ('view', v_view.relname, null, pg_temp.migace_grants(v_view.oid))", "            insert into ${t('object')} (kind, identity, checksum, saved_grants) values ('view', v_view.relname, null, null)"],
    ['a ledger of format 1 is not upgraded', '        if v_format < 2 then', '        if false then'],
    // M4.7
    ['expect-rows is not checked', '                if v_rows not between p_min and p_max then', '                if false then'],
    ['expect-rows with batch does not count before the first portion', '                if v_count not between p_min and p_max then', '                if false then'],
    ['a portion is not committed', "        raise notice '%, part %: portion %, % so far', p_snippet, p_part, v_portions, pg_temp.migace_count(v_total, 'row');\n        commit;",
        "        raise notice '%, part %: portion %, % so far', p_snippet, p_part, v_portions, pg_temp.migace_count(v_total, 'row');"],
    ['a portion has no lower bound', "case when v_from is null then '' else format('%s > %L::%s and ', p_key, v_from, v_type) end", "''"],
    ['a continued batch checks its conditions again', "    if p_step = 1 and not exists (select 1 from ${t('batch')} b where b.snippet_uid = p_uid and b.part = p_part) then", '    if p_step = 1 then'],
    ['the key of a batch is not checked', "        if v_type is null then\n            raise exception using errcode = 'MA004',", "        if false then\n            raise exception using errcode = 'MA004',"],
    ['verify-after of a batch is not checked', "            raise exception using message = 'verify-after is not true: ' || p_after_text[v_untrue], errcode = 'MA002';\n        end if;\n        update ${t('batch')} set ended_at",
        "            null;\n        end if;\n        update ${t('batch')} set ended_at"],
];

const run = (command, cwd) => spawnSync(command, { cwd, shell: true, stdio: 'ignore' }).status;
// The series rewrites the stored expected files and restores them with git, so changes that are not committed would be lost.
const uncommitted = spawnSync('git status --porcelain -- migql/test databases/postgresql/src/script.ts', { cwd: root, shell: true, encoding: 'utf8' }).stdout.trim();
if (uncommitted.length > 0) {
    console.error(`Commit these changes first; the series restores migql/test with git:\n${uncommitted}`);
    process.exit(2);
}
console.log('While the series runs, the script holds a break and the expected files are rewritten. Commit nothing until it ends.');
const source = fs.readFileSync(file, 'utf8');
// A series that is stopped puts the script back as it was, and the stored files with it.
for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => {
        fs.writeFileSync(file, source);
        run('git checkout -- migql/test', root);
        process.exit(130);
    });
}
let unnoticed = 0;
try {
    for (const [name, from, to] of BREAKS) {
        if (!source.includes(from)) {
            console.log(`${'TEXT NOT FOUND'.padEnd(26)} ${name}`);
            unnoticed++;
            continue;
        }
        fs.writeFileSync(file, source.replace(from, to));
        let stage = 'PGlite tests';
        let status = run('npx vitest run test/script test/plan --update', `${root}migql`);
        run('git checkout -- migql/test', root);
        if (status === 0) {
            stage = 'server tests';
            status = run('npx vitest run --config vitest.server.config.ts', `${root}migql`);
        }
        console.log(`${(status === 0 ? 'NOT NOTICED' : `NOTICED by ${stage}`).padEnd(26)} ${name}`);
        unnoticed += status === 0 ? 1 : 0;
    }
} finally {
    fs.writeFileSync(file, source);
}
process.exit(unnoticed === 0 ? 0 : 1);
