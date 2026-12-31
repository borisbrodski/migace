// The breaks of the script and the parts of the series that can be tested. The series itself is tools/break-the-script.mjs.
import * as fs from 'node:fs';
import * as path from 'node:path';

/** Each break: its name, a text of databases/postgresql/src/script.ts, and what replaces it. */
export const BREAKS = [
    ['a part counts as run when any step is done', "r.state = 'done' and r.step = r.steps);", "r.state = 'done');"],
    ['the run lock is never taken', 'while not pg_try_advisory_lock(${LOCK_KEY}) loop', 'while false loop'],
    ['the waiting run keeps its transaction open', '        commit;\n        perform pg_sleep(0.2);\n        commit;', '        perform pg_sleep(0.2);'],
    ['a started step is not marked abandoned', "set state = 'abandoned', ended_at = clock_timestamp()", "set state = 'started', ended_at = clock_timestamp()"],
    ['a step outside a transaction is not marked done', "    perform pg_temp.migace_end_try('done', null, null, null, null);\n    perform pg_temp.migace_log('done', p_snippet, p_part, p_step, null);\n    if v_untrue > 0 then",
        "    perform pg_temp.migace_end_try('started', null, null, null, null);\n    perform pg_temp.migace_log('done', p_snippet, p_part, p_step, null);\n    if v_untrue > 0 then"],
    ['a failed snippet is stored as done', "and r.state = 'failed') then 'failed'", "and r.state = 'failed') then 'done'"],
    ['a run without steps is stored as done', "when v_failed then 'failed' when v_executed = 0 then 'nothing to do' else 'done' end;",
        "when v_failed then 'failed' when v_executed = 0 then 'done' else 'done' end;"],
    ['the lock time limit is not set', "select set_config('lock_timeout', lock_limit, false), ", 'select '],
    ['the default of lock attempts is 1', "lock_attempts: '0',", "lock_attempts: '1',"],
    ['the done row of a step is not written', "            perform pg_temp.migace_end_try('done', null, null, null, null);\n            perform pg_temp.migace_log('done'",
        "            perform 1;\n            perform pg_temp.migace_log('done'"],
    ['a done step is looked up without its number', "and r.step = p_step and r.state = 'done' and r.id > coalesce(v_other, 0)) then", "and r.state = 'done' and r.id > coalesce(v_other, 0)) then"],
    // M4.4
    ['the ledger is looked for in the whole search path', "const ledger = `to_regclass(quote_ident(${RUN_SCHEMA}) || '.${prefix}meta')`;", "const ledger = `to_regclass('${prefix}meta')`;"],
    ['the search path of the session stays behind the schema', "    where trim(name) <> ''), false)\nwhere ${OWN_SESSION}`),", "    where trim(name) <> '') || ', ' || current_setting('search_path'), false)\nwhere ${OWN_SESSION}`),"],
    ['the lock is a hash of the name of the schema', 'const LOCK_KEY = `(1296648001::bigint << 32) | quote_ident(${RUN_SCHEMA})::regnamespace::oid::bigint`;',
        "const LOCK_KEY = `hashtext('migace ' || ${RUN_SCHEMA})`;"],
    ['the last part does not release the lock', '                perform pg_advisory_unlock((1296648001::bigint << 32) | v_lock.objid::bigint);', '                perform 1;'],
    ['the last part does not drop the functions', "        execute 'drop routine ' || v_function;", '        null;'],
    ['the last part does not empty the settings', "statement(`select set_config('migace.' || name, '', false) from unnest(", 'statement(`select 1 from unnest('],
    ['the last part does not set the search path back', "        perform set_config('search_path', current_setting('migace.session_search_path'), false),", '        perform 1,'],
    ['a parameter that the script does not know is ignored', 'where name <> all (${list(parameters)});\n    if v_unknown is not null then',
        'where name <> all (${list(parameters)});\n    if false then'],
    ['a parameter with a value that the list does not name is ignored', '    if cardinality(v_unnamed) = 1 then', '    if false then'],
    ['a parameter that the list names without a value is ignored', '    if v_empty is not null then', '    if false then'],
    ['the end of the script leaves a parameter that the script does not know in the session', "from unnest(string_to_array(coalesce(current_setting('migace.parameters', true), ''), ',')) as name where trim(name) ~ '^[A-Za-z_][A-Za-z0-9_]*$'`),",
        "from unnest(string_to_array(coalesce(current_setting('migace.parameters', true), ''), ',')) as name where false`),"],
    ['a retired part runs', '    if (part.retired !== undefined) {', '    if (false) {'],
    ['the try of a step inside a transaction is not started', "            if p_stop is not null then\n                raise exception using message = p_stop, errcode = 'MA001';",
        "            perform set_config('migace.try', '', false);\n            if p_stop is not null then\n                raise exception using message = p_stop, errcode = 'MA001';"],
    // M4.5
    ['a part is looked up by its present name only', "and r.part = any(p_names) and r.state = 'done' and r.step = r.steps);", "and r.part = p_names[1] and r.state = 'done' and r.step = r.steps);"],
    ['a done step is looked up by its present name only', "r.part = any(array[p_part] || p_former) and r.step = p_step and r.state = 'done' and r.id > coalesce(v_other, 0)", "r.part = p_part and r.step = p_step and r.state = 'done' and r.id > coalesce(v_other, 0)"],
    ['a part that cannot be placed never stops the run', '    if v_pending is null then', '    if true then'],
    // M4.6
    ['a schema with objects and no ledger is installed over', "        if v_objects is not null then\n            -- refusal: a schema with objects and no ledger\n            perform set_config('migace.failed', format('This schema has objects", "        if false then\n            -- refusal: a schema with objects and no ledger\n            perform set_config('migace.failed', format('This schema has objects"],
    ['a missing extension does not stop the run', '    if v_missing is not null then', '    if false then'],
    ['an install runs the snippets', "    if (p_uid = '${INSTALL}') <> (current_setting('migace.mode') = 'install') then", "    if p_uid = '${INSTALL}' and current_setting('migace.mode') <> 'install' then"],
    ['a snippet of an install is not recorded as included', "        when current_setting('migace.mode') = 'install' then 'included'", "        when false then 'included'"],
    ['an object with the same checksum is replaced', '    if v_installed is not distinct from p_checksum and v_exists and', '    if false and'],
    ['a missing object is not created again', '    if v_installed is not distinct from p_checksum and v_exists and', '    if v_installed is not distinct from p_checksum and'],
    ['a function is dropped to get a new body', '                    execute p_replace;', "                    raise exception using errcode = '42P13';"],
    ['the views built on a view that changed are not taken away first', "        array(select u.object from pg_temp.migace_using(v_target, null) u where u.class = 'pg_class'::regclass),", '        array[]::oid[],'],
    ['the permissions of a replaced view are lost', '    execute p_sql;\n    perform pg_temp.migace_give_back(v_grants);', '    execute p_sql;'],
    ['an object that the script no longer has stays', "        v_views := array(select o.identity from ${t('object')} o where o.kind = 'view' and ('view ' || o.identity) <> all(p_script) order by o.identity);", "        v_views := array[]::text[];"],
    ['an object of an administrator is not listed', "        raise notice 'Left alone, not installed by MIG-Ace: %', v_unknown;", '        null;'],
    ['the views on a changed column stay', '                perform pg_temp.migace_clear_views(p_snippet, p_part, p_columns);', '                null;'],
    ['the permissions of a view on a changed column are lost', "            insert into ${t('object')} (kind, identity, checksum, saved_grants) values ('view', v_view.relname, null, pg_temp.migace_grants(v_view.oid))", "            insert into ${t('object')} (kind, identity, checksum, saved_grants) values ('view', v_view.relname, null, null)"],
    ['a ledger of format 1 is not upgraded', '        if v_format < 2 then', '        if false then'],
    // M4.7
    ['expect-rows is not checked', '                if v_rows < p_min or v_rows > coalesce(p_max, v_rows) then', '                if false then'],
    ['a portion is not committed', "        raise notice '%, part %: portion %, % so far', p_snippet, p_part, v_portions, pg_temp.migace_count(v_total, 'row');\n        commit;",
        "        raise notice '%, part %: portion %, % so far', p_snippet, p_part, v_portions, pg_temp.migace_count(v_total, 'row');"],
    ['a portion has no lower bound', "case when v_from is null then '' else format('%s > %L::%s and ', p_key, v_from, v_type) end", "''"],
    ['a continued batch checks its conditions again', "    if p_step = 1 and not exists (select 1 from ${t('batch')} b where b.snippet_uid = p_uid and b.part = p_part) then", '    if p_step = 1 then'],
    ['the key of a batch is not checked', "        if v_type is null then\n            raise exception using errcode = 'MA004',", "        if false then\n            raise exception using errcode = 'MA004',"],
    ['verify-after of a batch is not checked', "            raise exception using message = 'verify-after is not true: ' || p_after_text[v_untrue], errcode = 'MA002';\n        end if;\n        update ${t('batch')} set ended_at",
        "            null;\n        end if;\n        update ${t('batch')} set ended_at"],
    // M4.8
    ['expect-rows has no upper bound', '                if v_rows < p_min or v_rows > coalesce(p_max, v_rows) then', '                if v_rows < p_min then'],
    ['expect-rows has no lower bound', '                if v_rows < p_min or v_rows > coalesce(p_max, v_rows) then', '                if v_rows > coalesce(p_max, v_rows) then'],
    ['a portion loses the text after its range', "|| format('%s <= %L::%s', p_key, v_to, v_type) || p_tail;", "|| format('%s <= %L::%s', p_key, v_to, v_type);"],
];

/** What is not copied: the history, what tools write, and the folders that are linked. */
const LEFT_OUT = new Set(['.git', 'node_modules', '.vscode-test', 'coverage', 'reports', '.stryker-tmp', 'website', 'MIG-Ace-vault']);

/** The VS Code that the tests of the extension downloaded: large, only read, and linked as a whole. */
const LINKED = new Set(['.vscode-test']);

/** A folder of installed packages: its packages are linked one by one. */
const PACKAGES = 'node_modules';

/**
 * Copies the repository as it is, changes that are not committed included, into a folder of its own.
 * The installed packages are links to those of the repository: the series changes no package. A package that is
 * a folder of the repository itself is the folder of the copy, so that a break in it is seen from every package.
 */
export function copyRepository(root, target) {
    fs.cpSync(root, target, {
        recursive: true,
        filter: source => !LEFT_OUT.has(path.basename(source)),
    });
    linkLargeFolders(root, target, { root: fs.realpathSync(root), target });
}

function linkLargeFolders(from, to, ends) {
    for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
        const [source, copy] = [path.join(from, entry.name), path.join(to, entry.name)];
        if (!entry.isDirectory() || (LEFT_OUT.has(entry.name) && !LINKED.has(entry.name) && entry.name !== PACKAGES)) {
            continue;
        }
        if (LINKED.has(entry.name)) {
            fs.symlinkSync(source, copy, 'junction');
        } else if (entry.name === PACKAGES) {
            linkPackages(source, copy, ends);
        } else {
            linkLargeFolders(source, copy, ends);
        }
    }
}

/** Links the packages of a folder one by one. The packages of a scope and the commands are folders of the copy too. */
function linkPackages(from, to, ends) {
    fs.mkdirSync(to);
    for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
        const [source, copy] = [path.join(from, entry.name), path.join(to, entry.name)];
        const own = entry.isSymbolicLink() ? withinRepository(source, ends) : undefined;
        if (own !== undefined) {
            fs.symlinkSync(path.join(ends.target, own), copy, 'junction');
        } else if (entry.isDirectory() && entry.name === '.bin') {
            copyCommands(source, copy);
        } else if (entry.isDirectory() && entry.name.startsWith('@')) {
            linkPackages(source, copy, ends);
        } else if (entry.isDirectory() || entry.isSymbolicLink()) {
            fs.symlinkSync(source, copy, 'junction');
        } else {
            fs.copyFileSync(source, copy);
        }
    }
}

/** Where in the repository a link among the packages leads, if it leads to a folder of the repository itself. */
function withinRepository(link, ends) {
    const inside = path.relative(ends.root, fs.realpathSync(link));
    return inside.startsWith('..') || path.isAbsolute(inside) ? undefined : inside;
}

/** The commands of the packages: a link points as it did, from the folder of the copy; a file is copied. */
function copyCommands(from, to) {
    fs.mkdirSync(to);
    for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
        if (entry.isSymbolicLink()) {
            fs.symlinkSync(fs.readlinkSync(path.join(from, entry.name)), path.join(to, entry.name));
        } else {
            fs.copyFileSync(path.join(from, entry.name), path.join(to, entry.name));
        }
    }
}

/** The end of the series: the breaks that no test noticed, and the exit code. */
export function summary(results) {
    const unnoticed = results.filter(result => !result.noticed).map(result => result.name);
    return unnoticed.length === 0
        ? { text: `All ${results.length} breaks were noticed.`, code: 0 }
        : { text: `${unnoticed.length} of ${results.length} breaks were not noticed:\n${unnoticed.map(name => `- ${name}`).join('\n')}`, code: 1 };
}
