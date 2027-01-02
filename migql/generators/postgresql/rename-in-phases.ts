import { createHash } from 'node:crypto';
import { name, text } from './names.js';
import type { NewColumn } from './new-column.js';
import { dropConstraint, indexWhileWriting, names, type Step } from './statements.js';

/**
 * The rename of a column in a rolling upgrade. Between the two phases the older version of the application reads and
 * writes the old name and the new version the new one, so for that time the table has both columns:
 *
 * - `start`: the new column; a trigger of MIG-Ace that fills the one from the other for every row that is written;
 *   the indexes, the constraints and the foreign keys of the new column, while it is empty; a copy of the values, in
 *   portions; the mandatory rule.
 * - `finish`: the trigger and its function go, the default is set, the old column goes, and what `start` built for
 *   the new column gets its name.
 *
 * What the new column has is what the part says under `new-column`: its type, its mandatory rule, its default, its
 * check constraints, its indexes and its unique constraints. An index is built without blocking writes, by a
 * statement of its own that no code in the database can put together, so it has to be known when the script is
 * written, and the part is the place that every release reads the same way. Nothing is read from `schema/`.
 *
 * A rename without a description builds the column alone: its type, its mandatory rule and its default are those of
 * the old column, which the catalog of the database knows. The foreign keys and the collation of the old column, and
 * a default that the description does not give, come from the catalog in both cases.
 *
 * The trigger and everything that exists only between the phases carry the prefix of the ledger in their names:
 * they belong to MIG-Ace, and no `schema/` has them.
 */
export function renameColumnInPhases(table: string, from: string, to: string, prefix: string, described?: NewColumn): Step[] {
    const sync = syncName(prefix, table, from);
    const trigger = syncTrigger(sync);
    const relation = `${text(name(table))}::regclass`;
    const alter = `alter table ${name(table)}`;
    const [a, b] = [name(from), name(to)];
    const what = `column-rename ${table}.${from} to ${to}`.replace(/%/g, '%%');
    const copyLabel = `the copy of ${table}.${from} to ${to}`.replace(/%/g, '%%');
    const attribute = (column: string) => `(select a.attnum from pg_attribute a where a.attrelid = ${relation} and a.attname = ${text(column)} and a.attnum > 0 and not a.attisdropped)`;
    const mandatory = `(select a.attnotnull from pg_attribute a where a.attrelid = ${relation} and a.attname = ${text(from)} and a.attnum > 0 and not a.attisdropped)`;
    /** The collation of a column where it is not that of its type, as the words that a definition of the column takes. */
    const collation = `case when a.attcollation <> 0 and a.attcollation <> t.typcollation then`
        + ` (select ' collate ' || quote_ident(n.nspname) || '.' || quote_ident(c.collname) from pg_collation c join pg_namespace n on n.oid = c.collnamespace where c.oid = a.attcollation)`
        + ` else '' end`;
    const notNull = name(`${sync}_set`);
    const hasCheck = `exists (select 1 from pg_constraint c where c.conrelid = ${relation} and c.conname = ${text(`${sync}_set`)})`;
    /** The name that a copy of a foreign key has between the phases, from the name of its original, which only the database knows. */
    const copyName = (original: string) => nameBetweenThePhasesSql(prefix, original);
    /** The name that an index or a constraint of the description has between the phases: the old column may still hold its name. */
    const meanwhile = (final: string) => name(nameBetweenThePhases(prefix, final));
    /** The same two names in the form of the builds before M7.24. */
    const before = (final: string) => nameBetweenThePhasesBefore(prefix, final);
    const beforeSql = (original: string) => `${text(`${prefix}n_`)} || substr(md5(${original}), 1, 24)`;
    const objects = described?.objects ?? [];
    /** Whether the table has an index or a constraint of this name. */
    const onTheTable = (called: string) => `(exists (select 1 from pg_constraint c where c.conrelid = ${relation} and c.conname = ${called})`
        + ` or exists (select 1 from pg_index i join pg_class c on c.oid = i.indexrelid where i.indrelid = ${relation} and c.relname = ${called}))`;
    const checks = objects.filter(each => each.kind === 'check');
    /** The foreign keys that name the old column. */
    const foreignKeys = `select c.conname, c.conkey, c.convalidated, regexp_replace(pg_get_constraintdef(c.oid), ' NOT VALID$', '') as definition from pg_constraint c`
        + ` where c.conrelid = ${relation} and c.contype = 'f' and ${attribute(from)} = any(c.conkey) order by c.conname`;
    const columnsOf = (keys: string) =>
        `(select string_agg(quote_ident(case when a.attname = ${text(from)} then ${text(to)} else a.attname end), ', ' order by k.position) `
        + `from unnest(${keys}) with ordinality as k (attnum, position) join pg_attribute a on a.attrelid = ${relation} and a.attnum = k.attnum)`;

    return [
        // A rename that starts again takes its new column away first, with everything that was built on it. Its values
        // are those of the old column, which every version of the application that can run has written to.
        withUndo(`${alter} drop column if exists ${b}`, block([
            'declare',
            '    v_old record;',
            '    v_new record;',
            '    v_holds boolean;',
            '    v_each record;',
            '    v_excluded text;',
            ...(described ? ['    v_described text;'] : []),
            'begin',
            '    select a.attnum as number, format_type(a.atttypid, a.atttypmod) as type, a.attidentity <> \'\' as identity, a.attgenerated <> \'\' as generated,',
            `        ${collation} as collation,`,
            '        a.attacl as rights, a.attstattarget as target, a.attstorage as storage, t.typstorage as storage_of_the_type, a.attcompression as compression,',
            // The options that a person can set for a column. A server can keep more in the same place, for itself.
            `        array(select o from unnest(a.attoptions) as o where split_part(o, '=', 1) in ('n_distinct', 'n_distinct_inherited')) as options,`,
            `        col_description(a.attrelid, a.attnum) as comment into v_old`,
            `    from pg_attribute a join pg_type t on t.oid = a.atttypid`,
            `    where a.attrelid = ${relation} and a.attname = ${text(from)} and a.attnum > 0 and not a.attisdropped;`,
            '    if not found then',
            `        raise exception ${text(`${what}: the table has no column ${from.replace(/%/g, '%%')}.`)};`,
            '    end if;',
            `    select a.attnum as number, format_type(a.atttypid, a.atttypmod) || ${collation} as type, a.attidentity <> '' or a.attgenerated <> '' as computed into v_new`,
            `    from pg_attribute a join pg_type t on t.oid = a.atttypid`,
            `    where a.attrelid = ${relation} and a.attname = ${text(to)} and a.attnum > 0 and not a.attisdropped;`,
            '    if v_old.identity or v_old.generated then',
            `        raise exception ${text(`${what}: the column is an identity column or one that the database computes. A rolling upgrade renames a column by way of a second one, which such a column cannot have. Rename it with the application stopped, in a native part.`)};`,
            '    end if;',
            `    if exists (select 1 from pg_constraint c where c.conrelid = ${relation} and c.contype = 'p' and v_old.number = any(c.conkey)) then`,
            `        raise exception ${text(`${what}: the column is in the primary key of the table. A rolling upgrade cannot rename it by way of a second column. Rename it with the application stopped, in a native part.`)};`,
            '    end if;',
            `    if exists (select 1 from pg_constraint c where c.confrelid = ${relation} and c.contype = 'f' and v_old.number = any(c.confkey)) then`,
            `        raise exception ${text(`${what}: a foreign key of another table refers to the column. A rolling upgrade cannot rename it by way of a second column. Rename it with the application stopped, in a native part.`)};`,
            '    end if;',
            ...firesLast(what, relation, trigger, syncTrigger(`${prefix}sync_`), 'v_excluded'),
            // An exclusion constraint goes with the old column, and the description of the new column has no words for one.
            `    select c.conname into v_excluded from pg_constraint c where c.conrelid = ${relation} and c.contype = 'x' and v_old.number = any(c.conkey) order by c.conname limit 1;`,
            '    if v_excluded is not null then',
            `        raise exception ${text(`${what}: the column is in the exclusion constraint %. A rename by way of a second column cannot build that constraint for the new column, and it would go with the old one. Rename it with the application stopped, in a native part.`)}, v_excluded;`,
            '    end if;',
            ...(described ? typeIsThatOfTheOldColumn(what, from, described.type) : []),
            '    if v_new.number is null then',
            `        execute format('alter table %s add column %I %s%s', ${relation}, ${text(to)}, ${described ? text(described.type) : 'v_old.type'}, v_old.collation);`,
            '        if v_old.comment is not null then',
            `            execute format('comment on column %s.%I is %L', ${relation}, ${text(to)}, v_old.comment);`,
            '        end if;',
            // What hangs on the old column and no description names. The rename of PostgreSQL itself keeps all of it,
            // and the new version of the application needs it from its first statement: a user with rights on single
            // columns could read the old column and not the new one.
            `        for v_each in select case when g.grantee = 0 then 'public' else quote_ident(pg_get_userbyid(g.grantee)) end as role, g.is_grantable,`,
            `                string_agg(g.privilege_type || ' (' || quote_ident(${text(to)}) || ')', ', ' order by g.privilege_type) as rights`,
            '            from aclexplode(v_old.rights) g group by g.grantee, g.is_grantable loop',
            `            execute format('grant %s on table %s to %s%s', v_each.rights, ${relation}, v_each.role, case when v_each.is_grantable then ' with grant option' else '' end);`,
            '        end loop;',
            '        if v_old.target >= 0 then',
            `            execute format('alter table %s alter column %I set statistics %s', ${relation}, ${text(to)}, v_old.target);`,
            '        end if;',
            '        if cardinality(v_old.options) > 0 then',
            `            execute format('alter table %s alter column %I set (%s)', ${relation}, ${text(to)}, array_to_string(v_old.options, ', '));`,
            '        end if;',
            // How the values are stored and compressed, where it is not what the type gives: set before the first value arrives.
            '        if v_old.storage <> v_old.storage_of_the_type then',
            `            execute format('alter table %s alter column %I set storage %s', ${relation}, ${text(to)},`,
            `                case v_old.storage when 'p' then 'plain' when 'e' then 'external' when 'm' then 'main' else 'extended' end);`,
            '        end if;',
            `        if v_old.compression in ('p', 'l') then`,
            `            execute format('alter table %s alter column %I set compression %s', ${relation}, ${text(to)}, case v_old.compression when 'p' then 'pglz' else 'lz4' end);`,
            '        end if;',
            '        return;',
            '    end if;',
            '    -- A column with the new name that is there already is taken, as long as nothing can be lost in it.',
            '    if v_new.computed or v_new.type <> v_old.type || v_old.collation then',
            `        raise exception ${text(`${what}: the table has the column ${to.replace(/%/g, '%%')} already, as %. The rename takes a column that is there only when it has the type of ${from.replace(/%/g, '%%')}, %.`)}, v_new.type, v_old.type || v_old.collation;`,
            '    end if;',
            `    execute format('select exists (select 1 from %s where %I is not null)', ${relation}, ${text(to)}) into v_holds;`,
            '    if v_holds then',
            `        raise exception ${text(`${what}: the table has the column ${to.replace(/%/g, '%%')} already, and it holds values. The rename takes a column that is there only while it is empty.`)};`,
            '    end if;',
            'end',
        ])),
        {
            undo: `drop function if exists ${name(sync)}()`,
            sql: [
                `create function ${name(sync)}() returns trigger language plpgsql as $migace_sync$`,
                'begin',
                '    -- A row is written by one version of the application, which knows one of the two columns.',
                '    if tg_op = \'INSERT\' then',
                `        if new.${b} is not null then`,
                `            new.${a} := new.${b};`,
                '        else',
                `            new.${b} := new.${a};`,
                '        end if;',
                `    elsif ${writtenAgain(`new.${b}`, `old.${b}`)} then`,
                `        new.${a} := new.${b};`,
                `    elsif ${writtenAgain(`new.${a}`, `old.${a}`)} then`,
                `        new.${b} := new.${a};`,
                '    end if;',
                '    return new;',
                'end',
                '$migace_sync$',
            ].join('\n'),
        },
        {
            sql: `create trigger ${name(trigger)} before insert or update on ${name(table)} for each row execute function ${name(sync)}(${text(from)}, ${text(to)})`,
            undo: `drop trigger if exists ${name(trigger)} on ${name(table)}`,
        },
        // Which names of the description the table has now, on the old column: the phase finish has to know. A part of a
        // later release may drop one of them between the phases, and then the new column does not get it either. The
        // function of the trigger lives exactly that long, so its comment keeps the list.
        ...(objects.length > 0 ? [block([
            'begin',
            `    execute format('comment on function %I() is %L', ${text(sync)},`,
            `        (select coalesce(array_agg(n order by n), '{}')::text from unnest(array[${objects.map(each => text(each.name)).join(', ')}]::text[]) as n where ${onTheTable('n')}));`,
            'end',
        ])] : []),
        // What the description gives the new column, built while it is empty and while the application writes. The rows
        // of a check constraint are looked at behind the copy, under a lock that lets everybody write.
        ...objects.flatMap((each): Step[] => {
            switch (each.kind) {
                case 'index': return [indexWhileWriting(meanwhile(each.name), each.unique, 'if not exists ', each.definition)];
                case 'unique': return [
                    indexWhileWriting(meanwhile(each.name), true, 'if not exists ', `on ${name(table)} (${names(each.columns)})`),
                    { sql: `${alter} add constraint ${meanwhile(each.name)} unique using index ${meanwhile(each.name)}`, undo: dropConstraint(table, meanwhile(each.name)) },
                ];
                case 'check': return [{ sql: `${alter} add constraint ${meanwhile(each.name)} check (${each.condition}) not valid` }];
            }
        }),
        block([
            'declare',
            '    v_each record;',
            'begin',
            '    -- The foreign keys that name the old column, each again with the new one. The rows are checked later, under a lock that lets everybody write.',
            `    for v_each in ${foreignKeys} loop`,
            '        -- Before version 18 PostgreSQL takes no "not valid" for a foreign key of a partitioned table: there the key is checked at once.',
            `        execute format('alter table %s add constraint %I foreign key (%s)%s%s', ${relation}, ${copyName('v_each.conname')}, ${columnsOf('v_each.conkey')},`,
            `            substr(v_each.definition, strpos(v_each.definition, ') REFERENCES ') + 1),`,
            `            case when current_setting('server_version_num')::integer < 180000 and (select c.relkind from pg_class c where c.oid = ${relation}) = 'p' then '' else ' not valid' end);`,
            '    end loop;',
            'end',
        ]),
        {
            // The copy commits after every portion, so it is sent outside a transaction. It can be repeated: a row that is copied is left alone.
            outsideTransaction: true,
            sql: block([
                'declare',
                '    -- The tables that hold the rows: the table itself, or the partitions at the ends of its tree. A partitioned table has no blocks of its own.',
                // PostgreSQL lists the tree of a partitioned table, and nothing for a table that is none.
                `    v_leaves regclass[] := array(select c.oid::regclass from pg_class c where c.relkind = 'r'`,
                `        and (c.oid = ${relation} or c.oid in (select p.relid from pg_partition_tree(${relation}) p where p.isleaf)) order by c.oid::regclass::text);`,
                '    v_leaf integer := 1;',
                '    v_blocks bigint;',
                '    v_from bigint := 0;',
                '    -- A portion holds rows that the application may ask for while it holds a row of the portion. It waits for a row',
                '    -- for half of the time after which PostgreSQL looks for a deadlock, then gives way and tries again after a pause.',
                "    v_wait text := greatest((extract(epoch from current_setting('deadlock_timeout')::interval) * 500)::integer, 1) || 'ms';",
                `    v_pause interval := coalesce(nullif(current_setting('migace.lock_pause', true), ''), ${text(LOCK_PAUSE)})::interval;`,
                "    v_tries integer := coalesce(nullif(current_setting('migace.lock_attempts', true), ''), '0')::integer;",
                '    v_try integer := 0;',
                `    v_size bigint := ${COPY_BLOCKS};`,
                '    v_since timestamptz;',
                '    v_said timestamptz;',
                '    v_all boolean := false;',
                'begin',
                '    loop',
                '        begin',
                "            perform set_config('lock_timeout', v_wait, true);",
                '            if v_leaf <= cardinality(v_leaves) then',
                '                -- A portion is a range of blocks of one partition, which has blocks of its own.',
                "                v_blocks := coalesce(v_blocks, pg_relation_size(v_leaves[v_leaf]) / current_setting('block_size')::bigint);",
                `                execute format(${text(`update %s set ${b} = ${a} where ctid >= '(%s,0)'::tid and ctid < '(%s,0)'::tid and ${writtenAgain(b, a)}`.replace(/%(?!s)/g, '%%'))},`,
                '                    v_leaves[v_leaf], v_from, v_from + v_size);',
                '                v_from := v_from + v_size;',
                `                v_size := least(v_size * 2, ${COPY_BLOCKS});`,
                '                if v_from > v_blocks then',
                '                    v_leaf := v_leaf + 1;',
                '                    v_from := 0;',
                '                    v_blocks := null;',
                '                end if;',
                '            else',
                '                -- What the portions did not reach: the rows of a partition that came meanwhile, and those of a partition that is a foreign table.',
                `                update ${name(table)} set ${b} = ${a} where ${writtenAgain(b, a)};`,
                '                v_all := true;',
                '            end if;',
                '            v_try := 0;',
                '        exception when lock_not_available then',
                '            v_try := v_try + 1;',
                '            -- A smaller portion holds fewer rows for a shorter time, and meets the application less.',
                '            v_size := greatest(v_size / 2, 1);',
                '            if v_try = 1 then',
                '                -- The waiting began with the first try, which has just ended.',
                '                v_since := clock_timestamp() - v_wait::interval;',
                '                v_said := null;',
                '            end if;',
                '        end;',
                '        commit;',
                '        exit when v_all;',
                '        if v_try > 0 then',
                '            if v_try = v_tries then',
                `                raise exception using errcode = '55P03', message = format(${text(`${copyLabel} got no lock of a row in %s tries. Nothing is wrong with the database: start the same run again when the table is free.`)}, v_tries);`,
                '            end if;',
                "            if (v_said is null and clock_timestamp() - v_since >= interval '1 second') or clock_timestamp() - v_said >= interval '1 minute' then",
                '                v_said := clock_timestamp();',
                `                raise notice ${text(`${copyLabel}: another session holds a row of the portion. The copy gives way and tries again, for %s so far.`)},`,
                "                    date_trunc('second', clock_timestamp() - v_since + interval '1 second');",
                '            end if;',
                "            perform pg_sleep(extract(epoch from least(interval '50 milliseconds' * power(2, least(v_try, 20) - 1), v_pause)));",
                '        end if;',
                '    end loop;',
                'end',
            ]).sql,
        },
        block([
            'declare',
            '    v_each record;',
            'begin',
            '    -- A foreign key that the author left without a check of the rows stays so.',
            `    for v_each in ${foreignKeys} loop`,
            '        if v_each.convalidated then',
            `            execute format('alter table %s validate constraint %I', ${relation}, ${copyName('v_each.conname')});`,
            '        end if;',
            '    end loop;',
            'end',
        ]),
        ...checks.map(each => ({ sql: `${alter} validate constraint ${meanwhile(each.name)}` })),
        // The mandatory rule in the steps that hold no strong lock for long: where the description has it, or else where the old column has it.
        ...(described ? (described.notNull ? [
            { sql: `${alter} add constraint ${notNull} check (${b} is not null) not valid` },
            { sql: `${alter} validate constraint ${notNull}` },
            { sql: `${alter} alter column ${b} set not null` },
            { sql: `${alter} drop constraint ${notNull}` },
        ] : []) : [
            block(['begin', `    if ${mandatory} then`, `        ${alter} add constraint ${notNull} check (${b} is not null) not valid;`, '    end if;', 'end']),
            block(['begin', `    if ${hasCheck} then`, `        ${alter} validate constraint ${notNull};`, '    end if;', 'end']),
            block(['begin', `    if ${hasCheck} then`, `        ${alter} alter column ${b} set not null;`, '    end if;', 'end']),
            block(['begin', `    if ${hasCheck} then`, `        ${alter} drop constraint ${notNull};`, '    end if;', 'end']),
        ]),
        {
            phase: 'finish',
            renamed: { table, from, to, carried: objects.map(each => each.name) },
            sql: block([
                'declare',
                '    v_each record;',
                `    v_old smallint := ${attribute(from)};`,
                '    v_default text;',
                '    v_constraints text[];',
                '    v_name text;',
                '    v_marked record;',
                '    v_differ bigint;',
                ...(objects.length > 0 ? ['    v_dropped text[];'] : []),
                'begin',
                '    -- The old column goes for good in this step. What wrote between the phases without the trigger of the rename, as',
                '    -- replication does and a load with the triggers off, left rows in which the two columns differ: the value of the',
                '    -- old one would be lost without a word. Which of the two is right, the run cannot know, so it stops before it drops.',
                ...firesLast(what, relation, trigger, syncTrigger(`${prefix}sync_`), 'v_name'),
                `    select count(*) into v_differ from ${name(table)} where ${writtenAgain(b, a)};`,
                '    if v_differ > 0 then',
                `        raise exception ${text(`${what}: in % row% of the table the columns ${from.replace(/%/g, '%%')} and ${to.replace(/%/g, '%%')} differ. Something wrote between the phases without the trigger that keeps them the same, as replication does and a load with the triggers off. The old column stays, and this step changed nothing: which of the two values is the right one, only you know. Make them the same in those rows, with the triggers of the table off where one of them writes such a column again, and run the phase finish again.`)}, v_differ, case when v_differ = 1 then '' else 's' end;`,
                '    end if;',
                '    -- The index by which a replica finds a row of the table, and the one by which the table is clustered, where the old',
                '    -- column is in it: the mark goes with that index, and the index of the same name has it again at the end.',
                `    select (select c.relname::text from pg_index i join pg_class c on c.oid = i.indexrelid where i.indrelid = ${relation} and i.indisreplident and v_old = any(i.indkey::smallint[])) as identity,`,
                `        (select c.relname::text from pg_index i join pg_class c on c.oid = i.indexrelid where i.indrelid = ${relation} and i.indisclustered and v_old = any(i.indkey::smallint[])) as clustered`,
                '    into v_marked;',
                ...(objects.length > 0 ? [
                    '    -- What the old column had under a name of the description when the rename started, and the table has no more: a later part dropped it.',
                    `    v_dropped := array(select n from unnest(coalesce(obj_description(${text(`${name(sync)}()`)}::regprocedure, 'pg_proc'), '{}')::text[]) as n where not ${onTheTable('n')});`,
                ] : []),
                '    -- The foreign keys of the old column, which go with it. Their copies get their names afterwards.',
                `    v_constraints := array(select c.conname::text from pg_constraint c where c.conrelid = ${relation} and c.contype = 'f' and v_old = any(c.conkey) order by c.conname);`,
                // A rename that a build before M7.24 started left its objects under the form that the name had then. They get the name of today first.
                '    foreach v_name in array v_constraints loop',
                `        if exists (select 1 from pg_constraint c where c.conrelid = ${relation} and c.conname = ${beforeSql('v_name')}) then`,
                `            execute format('alter table %s rename constraint %I to %I', ${relation}, ${beforeSql('v_name')}, ${copyName('v_name')});`,
                '        end if;',
                '    end loop;',
                '    -- A foreign key that the old column got after the phase start has no copy: a part of the phase finish of a release',
                '    -- that this upgrade jumps over added it. It is made now, checked at once, under the lock that this step holds anyway.',
                `    for v_each in ${foreignKeys} loop`,
                `        if not exists (select 1 from pg_constraint c where c.conrelid = ${relation} and c.conname = ${copyName('v_each.conname')}) then`,
                `            execute format('alter table %s add constraint %I foreign key (%s)%s', ${relation}, ${copyName('v_each.conname')}, ${columnsOf('v_each.conkey')},`,
                `                substr(v_each.definition, strpos(v_each.definition, ') REFERENCES ') + 1));`,
                '        end if;',
                '    end loop;',
                ...objects.flatMap(each => each.kind === 'index' ? [
                    `    if to_regclass(${text(name(before(each.name)))}) is not null then`,
                    `        alter index ${name(before(each.name))} rename to ${meanwhile(each.name)};`,
                    '    end if;',
                ] : [
                    `    if exists (select 1 from pg_constraint c where c.conrelid = ${relation} and c.conname = ${text(before(each.name))}) then`,
                    `        ${alter} rename constraint ${name(before(each.name))} to ${meanwhile(each.name)};`,
                    '    end if;',
                ]),
                // The trigger under the name that sorts last, and under the name without the sign, which a start of a script before 2 January 2027 gave it.
                `    drop trigger if exists ${name(trigger)} on ${name(table)};`,
                `    drop trigger if exists ${name(sync)} on ${name(table)};`,
                `    drop function ${name(sync)}();`,
                ...(described?.default !== undefined ? [`    ${alter} alter column ${b} set default ${described.default};`] : [
                    `    select pg_get_expr(d.adbin, d.adrelid) into v_default from pg_attrdef d where d.adrelid = ${relation} and d.adnum = v_old;`,
                    '    if v_default is not null then',
                    `        execute format('alter table %s alter column %I set default %s', ${relation}, ${text(to)}, v_default);`,
                    '    end if;',
                ]),
                '    -- A sequence that belongs to the old column belongs to the new one from now on, and stays.',
                `    for v_each in select d.objid::regclass as sequence from pg_depend d join pg_class c on c.oid = d.objid and c.relkind = 'S'`,
                `            where d.refobjid = ${relation} and d.refobjsubid = v_old and d.deptype = 'a' loop`,
                `        execute format('alter sequence %s owned by %s.%I', v_each.sequence, ${relation}, ${text(to)});`,
                '    end loop;',
                `    ${alter} drop column ${a};`,
                '    foreach v_name in array v_constraints loop',
                '        -- PostgreSQL does not carry the new name of a foreign key to the partitions of the table: each keeps the',
                '        -- name that it got with the copy, so each is renamed first, as long as the key of the table still has that name.',
                '        for v_each in with recursive below (oid) as (',
                `                select c.oid from pg_constraint c where c.conrelid = ${relation} and c.conname = ${copyName('v_name')}`,
                '                union all select c.oid from pg_constraint c join below b on c.conparentid = b.oid)',
                `            select c.conrelid::regclass as partition, c.conname from pg_constraint c join below b on b.oid = c.oid`,
                `            where c.conrelid <> ${relation} and c.conname = ${copyName('v_name')} loop`,
                `            execute format('alter table %s rename constraint %I to %I', v_each.partition, v_each.conname, v_name);`,
                '        end loop;',
                `        execute format('alter table %s rename constraint %I to %I', ${relation}, ${copyName('v_name')}, v_name);`,
                '    end loop;',
                // What the old column had went with it, so the names of the description are free. A database that jumps over
                // releases runs the snippets behind the rename too: what a later part has dropped of the old column is not
                // given to the new one, and what a later part has made under a name of the description is kept, and the own one goes.
                ...objects.flatMap(each => each.kind === 'index' ? [
                    `    if ${text(each.name)} = any(v_dropped) or to_regclass(${text(name(each.name))}) is not null then`,
                    `        drop index ${meanwhile(each.name)};`,
                    '    else',
                    `        alter index ${meanwhile(each.name)} rename to ${name(each.name)};`,
                    '    end if;',
                ] : [
                    `    if ${text(each.name)} = any(v_dropped) or exists (select 1 from pg_constraint c where c.conrelid = ${relation} and c.conname = ${text(each.name)}) then`,
                    `        ${alter} drop constraint ${meanwhile(each.name)};`,
                    '    else',
                    `        ${alter} rename constraint ${meanwhile(each.name)} to ${name(each.name)};`,
                    '    end if;',
                ]),
                `    if exists (select 1 from pg_index i join pg_class c on c.oid = i.indexrelid where i.indrelid = ${relation} and c.relname = v_marked.identity) then`,
                `        execute format('alter table %s replica identity using index %I', ${relation}, v_marked.identity);`,
                '    elsif v_marked.identity is not null then',
                `        raise notice ${text(`${what}: the index %, by which a replica found a row of the table, went with the old column, and the table has no index of that name now. Until it has a replica identity again, a table that publishes its changes takes no update and no delete.`)}, v_marked.identity;`,
                '    end if;',
                `    if exists (select 1 from pg_index i join pg_class c on c.oid = i.indexrelid where i.indrelid = ${relation} and c.relname = v_marked.clustered) then`,
                `        execute format('alter table %s cluster on %I', ${relation}, v_marked.clustered);`,
                '    end if;',
                'end',
            ]).sql,
        },
    ];
}

/** The bytes that PostgreSQL takes of a name. */
const NAME_BYTES = 63;

/**
 * Whether two values are not the same as they are stored, as an expression of SQL. The equality of a type calls `1.0`
 * and `1.00` equal, and `anna` and `Anna` under a collation that ignores case, and `json` has no equality at all. A
 * rename carries what was written, so it compares the stored values, which every type has; two empty values are the same.
 */
export function writtenAgain(one: string, other: string): string {
    // Two row constructors side by side are compared column by column, with an operator of the type: as records they are compared as they are stored.
    return `row(${one})::record *<> row(${other})::record`;
}

/**
 * The name that an index or a constraint of a renamed column has between the two phases, when the old column may
 * still hold the name that is wanted: the prefix of MIG-Ace, by which the reader of a schema knows what is not the
 * application's; a short digest of the wanted name, which tells two long names apart; and the wanted name, so that
 * a person who meets it in an error of the database knows what it is. The wanted name is shortened to what
 * PostgreSQL takes, counted in bytes and never in the middle of a letter.
 */
export function nameBetweenThePhases(prefix: string, wanted: string): string {
    const start = `${prefix}n_${createHash('md5').update(wanted).digest('hex').slice(0, 8)}_`;
    let kept = '';
    for (const letter of wanted) {
        if (Buffer.byteLength(start + kept + letter, 'utf8') > NAME_BYTES) {
            break;
        }
        kept += letter;
    }
    return start + kept;
}

/** The same name as an expression of SQL, for a wanted name that only the database knows. PostgreSQL shortens a name as the function above does. */
export function nameBetweenThePhasesSql(prefix: string, wanted: string): string {
    return `(${text(`${prefix}n_`)} || substr(md5(${wanted}), 1, 8) || '_' || ${wanted})::name::text`;
}

/** The form of that name before M7.24: the prefix and a longer digest. A rename that an older build started has it. */
export function nameBetweenThePhasesBefore(prefix: string, wanted: string): string {
    return `${prefix}n_${createHash('md5').update(wanted).digest('hex').slice(0, 24)}`;
}

/**
 * The lines of a block that stop a rename whose description gives another type than the old column has. PostgreSQL
 * says how it writes a type only for a column that exists, so the type of the description becomes the one column of
 * a type of the session for a moment. `v_old.type` and `v_described` are variables of the block.
 */
function typeIsThatOfTheOldColumn(what: string, from: string, type: string): string[] {
    return [
        `    execute ${text(`create type pg_temp.migace_described as (described ${type})`)};`,
        "    select format_type(a.atttypid, a.atttypmod) into v_described from pg_attribute a where a.attrelid = 'pg_temp.migace_described'::regclass and a.attname = 'described';",
        '    drop type pg_temp.migace_described;',
        '    if v_described <> v_old.type then',
        `        raise exception ${text(`${what}: "new-column" gives the column the type %, and ${from.replace(/%/g, '%%')} has the type %. `
            + 'A rename copies the values as they are. Give the new column the type of the old one, and change the type in a part of its own.')}, v_described, v_old.type;`,
        '    end if;',
    ];
}

/**
 * A rename with a description where no older version of the application runs: the one statement of PostgreSQL, and a
 * second one that leaves the column with what the description says. What the column has and the description does not
 * name goes, and what the description names and the column lacks is made. So the part means the same in a project
 * without rolling upgrades, in the plan that brings a database to a release, and in the two phases.
 */
export function renameColumnAsDescribed(table: string, from: string, to: string, described: NewColumn): Step[] {
    const relation = `${text(name(table))}::regclass`;
    const alter = `alter table ${name(table)}`;
    const what = `column-rename ${table}.${from} to ${to}`.replace(/%/g, '%%');
    const namesOf = (kinds: string[]) => `array[${described.objects.filter(each => kinds.includes(each.kind)).map(each => text(each.name)).join(', ')}]::name[]`;
    // An index whose statement names the table as this code writes it can be made on a copy of the table: the statement is not taken apart.
    const onACopy = (definition: string) => definition.toLowerCase().startsWith(`on ${name(table).toLowerCase()} `) || definition.toLowerCase().startsWith(`on ${name(table).toLowerCase()}(`);
    const wantedIndexes = described.objects.flatMap(each => (each.kind === 'index' && onACopy(each.definition) ? [each] : []));
    const wantedChecks = described.objects.flatMap(each => (each.kind === 'check' ? [each] : []));
    const wantedUniques = described.objects.flatMap(each => (each.kind === 'unique' ? [each] : []));
    const ofTheColumn = `(v_old.number = any(i.indkey) or ${computesWith('v_old.number')})`;
    const ownIndex = 'not exists (select 1 from pg_constraint k where k.conindid = i.indexrelid)';
    return [
        {
            sql: `${alter} rename column ${name(from)} to ${name(to)}`,
            // The column gets its old name again, where the rename was made and the old name is free.
            undo: block([
                'begin',
                `    if exists (select 1 from pg_attribute a where a.attrelid = ${relation} and a.attname = ${text(to)} and a.attnum > 0 and not a.attisdropped)`,
                `            and not exists (select 1 from pg_attribute a where a.attrelid = ${relation} and a.attname = ${text(from)} and a.attnum > 0 and not a.attisdropped) then`,
                `        ${alter} rename column ${name(to)} to ${name(from)};`,
                '    end if;',
                'end',
            ]).sql,
        },
        block([
            'declare',
            '    v_old record;',
            '    v_described text;',
            '    v_each record;',
            `    v_table regclass := ${relation};`,
            '    v_same name;',
            '    v_wanted jsonb := \'{}\';',
            'begin',
            '    select a.attnum as number, format_type(a.atttypid, a.atttypmod) as type, a.attidentity <> \'\' as identity into v_old',
            `    from pg_attribute a where a.attrelid = ${relation} and a.attname = ${text(to)} and a.attnum > 0 and not a.attisdropped;`,
            ...typeIsThatOfTheOldColumn(what, from, described.type),
            // What the description wants under a name that the table lacks may be there under another name. How PostgreSQL
            // writes the definition of an index or a check is known only for one that exists, so each is made for a
            // moment on an empty copy of the table, a temporary table of the same name, which this session sees first.
            ...(wantedIndexes.length + wantedChecks.length > 0 ? [
                `    execute format('create temporary table %I (like %s)', ${text(table)}, v_table);`,
                ...wantedIndexes.flatMap(each => [
                    `    if to_regclass(${text(name(each.name))}) is null then`,
                    `        create ${each.unique ? 'unique ' : ''}index migace_described ${each.definition};`,
                    `        v_wanted := v_wanted || jsonb_build_object(${text(`index ${each.name}`)}, (select i.indisunique::text || substring(pg_get_indexdef(i.indexrelid) from ' USING .*$') from pg_index i where i.indexrelid = 'pg_temp.migace_described'::regclass));`,
                    '        drop index pg_temp.migace_described;',
                    '    end if;',
                ]),
                ...wantedChecks.flatMap(each => [
                    `    if not exists (select 1 from pg_constraint c where c.conrelid = v_table and c.conname = ${text(each.name)}) then`,
                    `        ${alter} add constraint migace_described check (${each.condition});`,
                    `        v_wanted := v_wanted || jsonb_build_object(${text(`check ${each.name}`)}, (select pg_get_constraintdef(c.oid) from pg_constraint c where c.conrelid = ${relation} and c.conname = 'migace_described'));`,
                    `        ${alter} drop constraint migace_described;`,
                    '    end if;',
                ]),
                `    execute format('drop table pg_temp.%I', ${text(table)});`,
            ] : []),
            '    -- What the column has under another name, the same but for the name, gets the name that the description wants. Nothing is built again for a name.',
            ...wantedIndexes.flatMap(each => [
                `    select c.relname into v_same from pg_index i join pg_class c on c.oid = i.indexrelid where i.indrelid = v_table and not i.indisprimary and ${ofTheColumn} and ${ownIndex}`,
                `        and c.relname <> all(${namesOf(['index'])}) and i.indisunique::text || substring(pg_get_indexdef(i.indexrelid) from ' USING .*$') = v_wanted ->> ${text(`index ${each.name}`)} order by c.relname limit 1;`,
                '    if v_same is not null then',
                `        execute format('alter index %I rename to %I', v_same, ${text(each.name)});`,
                '    end if;',
            ]),
            ...wantedChecks.flatMap(each => [
                `    select c.conname into v_same from pg_constraint c where c.conrelid = v_table and c.contype = 'c' and v_old.number = any(c.conkey) and c.conname <> all(${namesOf(['unique', 'check'])})`,
                `        and regexp_replace(pg_get_constraintdef(c.oid), ' NOT VALID$', '') = v_wanted ->> ${text(`check ${each.name}`)} order by c.conname limit 1;`,
                '    if v_same is not null then',
                `        execute format('alter table %s rename constraint %I to %I', v_table, v_same, ${text(each.name)});`,
                '    end if;',
            ]),
            ...wantedUniques.flatMap(each => [
                `    select c.conname into v_same from pg_constraint c where c.conrelid = v_table and c.contype = 'u' and c.conname <> all(${namesOf(['unique', 'check'])})`,
                `        and not exists (select 1 from pg_constraint k where k.conrelid = v_table and k.conname = ${text(each.name)})`,
                `        and (select array_agg(a.attname::text order by k.position) from unnest(c.conkey) with ordinality as k (attnum, position) join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum)`,
                `            = array[${each.columns.map(column => text(column)).join(', ')}]::text[] order by c.conname limit 1;`,
                '    if v_same is not null then',
                `        execute format('alter table %s rename constraint %I to %I', v_table, v_same, ${text(each.name)});`,
                '    end if;',
            ]),
            '    -- What the column has and the description does not name goes.',
            `    for v_each in select c.conname from pg_constraint c where c.conrelid = ${relation} and c.contype in ('u', 'c') and v_old.number = any(c.conkey)`,
            `            and c.conname <> all(${namesOf(['unique', 'check'])}) order by c.conname loop`,
            `        execute format('alter table %s drop constraint %I', ${relation}, v_each.conname);`,
            '    end loop;',
            `    for v_each in select i.indexrelid::regclass as index from pg_index i join pg_class c on c.oid = i.indexrelid where i.indrelid = ${relation} and not i.indisprimary`,
            `            and (v_old.number = any(i.indkey) or ${computesWith('v_old.number')})`,
            '            and not exists (select 1 from pg_constraint k where k.conindid = i.indexrelid)',
            `            and c.relname <> all(${namesOf(['index'])}) order by c.relname loop`,
            `        execute format('drop index %s', v_each.index);`,
            '    end loop;',
            '    -- What the description names and the column lacks is made.',
            ...described.objects.flatMap(each => each.kind === 'index' ? [
                `    if to_regclass(${text(name(each.name))}) is null then`,
                `        create ${each.unique ? 'unique ' : ''}index ${name(each.name)} ${each.definition};`,
                '    end if;',
            ] : [
                `    if not exists (select 1 from pg_constraint c where c.conrelid = ${relation} and c.conname = ${text(each.name)}) then`,
                `        ${alter} add constraint ${name(each.name)} ${each.kind === 'unique' ? `unique (${names(each.columns)})` : `check (${each.condition})`};`,
                '    end if;',
            ]),
            ...(described.default !== undefined ? [`    ${alter} alter column ${name(to)} set default ${described.default};`] : []),
            ...(described.notNull ? [`    ${alter} alter column ${name(to)} set not null;`] : [
                '    -- A column of the primary key and an identity column are mandatory whatever is said of them.',
                `    if not v_old.identity and not exists (select 1 from pg_constraint c where c.conrelid = ${relation} and c.contype = 'p' and v_old.number = any(c.conkey)) then`,
                `        ${alter} alter column ${name(to)} drop not null;`,
                '    end if;',
            ]),
            'end',
        ]),
    ];
}

/** An index that computes something from the column, in an expression or in its condition. The catalog keeps both as trees that name the number of the column. */
const computesWith = (column: string) => `(coalesce(i.indexprs::text, '') || coalesce(i.indpred::text, '')) like '%:varattno ' || ${column} || ' %'`;

/** The pause of a run between two tries for a lock, where the session does not say another one: the default of the script. */
const LOCK_PAUSE = '5s';

/** The number of blocks of the table that one portion of the copy reads: half a megabyte with blocks of 8 kB, some thousands of rows. A row of a portion is locked until the portion ends. */
const COPY_BLOCKS = 64;

/**
 * The name of the trigger of a rename: that of its function behind a sign that sorts behind every letter and digit.
 * PostgreSQL fires the `before` triggers of a row in the order of their names, as bytes, and this one has to see the
 * row as the triggers of the application leave it: what one of them writes into one of the two columns reaches the other.
 */
export function syncTrigger(sync: string): string {
    return `~${sync}`;
}

/**
 * The look of a step of the rename for a trigger of the application that would fire behind the trigger of the rename
 * all the same: a `before` trigger for rows whose name sorts later. The step stops before it changes anything. `own`
 * is how the names of the triggers of MIG-Ace begin, and `into` a variable of the block for a text.
 */
function firesLast(what: string, relation: string, trigger: string, own: string, into: string): string[] {
    return [
        // A trigger of the table or of one of its partitions, at any depth: the trigger of the rename fires for the rows of each.
        // One that is switched off, or fires for the rows of a replication alone, or only when a row is deleted, writes no
        // column of a row that the rename carries over. The trigger of another rename of the same table is one of MIG-Ace too.
        `    with recursive parts (oid) as (select ${relation}::oid union all select i.inhrelid from pg_inherits i join parts p on i.inhparent = p.oid)`,
        `    select g.tgname::text || case when g.tgrelid = ${relation} then ' of the table' else ' of the partition ' || c.relname::text end into ${into}`,
        `    from pg_trigger g join pg_class c on c.oid = g.tgrelid where g.tgrelid in (select oid from parts) and not g.tgisinternal and (g.tgtype & 3) = 3`,
        `        and (g.tgtype & 20) <> 0 and g.tgenabled in ('O', 'A') and left(g.tgname::text, ${own.length}) <> ${text(own)}`,
        `        and g.tgname::text collate "C" > ${text(trigger)} collate "C" order by g.tgname::text collate "C", c.relname limit 1;`,
        `    if ${into} is not null then`,
        `        raise exception ${text(`${what}: the trigger % fires behind the trigger with which the rename keeps its two columns the same, because PostgreSQL fires the triggers of a row in the order of their names. What it writes into one of the two columns would not reach the other. Give it a name that sorts before ${trigger.replace(/%/g, '%%')}.`)}, ${into};`,
        '    end if;',
    ];
}

/**
 * The name of the function of the trigger that keeps the two columns of a rename the same: the prefix of the
 * ledger, the table and the old column. PostgreSQL takes 63 characters of a name, so a longer one ends with a digest.
 */
export function syncName(prefix: string, table: string, from: string): string {
    const full = `${prefix}sync_${table}_${from}`;
    return full.length <= 56 ? full : `${full.slice(0, 47)}_${digest(full)}`;
}

/** Eight characters that tell two long names apart. The same on every computer. */
function digest(written: string): string {
    let hash = 0x811c9dc5;
    for (const character of written) {
        hash = Math.imul(hash ^ character.codePointAt(0)!, 0x01000193) >>> 0;
    }
    return hash.toString(16).padStart(8, '0');
}

/** A block of code as one statement. Its delimiter is one that the code does not contain. */
/** A step with what takes it away again, for a part that starts again. */
function withUndo(undo: string, step: Step): Step {
    return { ...step, undo };
}

export function block(lines: string[]): Step {
    const body = lines.join('\n');
    let quote = '$migace$';
    for (let number = 1; body.includes(quote); number++) {
        quote = `$migace${number}$`;
    }
    return { sql: `do ${quote}\n${body}\n${quote}` };
}
