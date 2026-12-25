import { createHash } from 'node:crypto';
import type { ColumnIndexes } from './column-indexes.js';
import { name, text } from './names.js';
import { indexWhileWriting, type Step } from './statements.js';

/**
 * The rename of a column in a rolling upgrade. Between the two phases the older version of the application reads and
 * writes the old name and the new version the new one, so for that time the table has both columns:
 *
 * - `start`: the new column with the type of the old one; a trigger of MIG-Ace that fills the one from the other for
 *   every row that is written; the indexes, the unique constraints and the foreign keys of the new column, while it
 *   is empty; a copy of the values, in portions; the mandatory rule, where the old column has it.
 * - `finish`: the trigger and its function go, the default moves, the old column goes, and what `start` built for
 *   the new column gets its name.
 *
 * After `finish` the table is what a plain rename leaves, apart from the place of the column among the others.
 *
 * The type and the foreign keys of the column are known to the database only, so the steps for them ask its catalog.
 * The indexes and the unique constraints are those that `schema/` gives the new column: an index is built without
 * blocking writes, by a statement of its own that no code in the database can put together. The trigger and
 * everything that exists only between the phases carry the prefix of the ledger in their names: they belong to
 * MIG-Ace, and no `schema/` has them.
 *
 * A check constraint and an index that computes something from the column are not made again: that would mean to
 * write their text with another name in it. The rename stops at such a column, unless the author has added the new
 * column and what it needs before: then the rename takes the column that is there.
 */
export function renameColumnInPhases(table: string, from: string, to: string, prefix: string, wanted: ColumnIndexes = { indexes: [], uniques: [], byHand: [] }): Step[] {
    const sync = syncName(prefix, table, from);
    const relation = `${text(name(table))}::regclass`;
    const alter = `alter table ${name(table)}`;
    const [a, b] = [name(from), name(to)];
    const what = `column-rename ${table}.${from} to ${to}`.replace(/%/g, '%%');
    const attribute = (column: string) => `(select a.attnum from pg_attribute a where a.attrelid = ${relation} and a.attname = ${text(column)} and a.attnum > 0 and not a.attisdropped)`;
    const mandatory = `(select a.attnotnull from pg_attribute a where a.attrelid = ${relation} and a.attname = ${text(from)} and a.attnum > 0 and not a.attisdropped)`;
    /** The collation of a column where it is not that of its type, as the words that a definition of the column takes. */
    const collation = `case when a.attcollation <> 0 and a.attcollation <> t.typcollation then`
        + ` (select ' collate ' || quote_ident(n.nspname) || '.' || quote_ident(c.collname) from pg_collation c join pg_namespace n on n.oid = c.collnamespace where c.oid = a.attcollation)`
        + ` else '' end`;
    const notNull = name(`${sync}_set`);
    const hasCheck = `exists (select 1 from pg_constraint c where c.conrelid = ${relation} and c.conname = ${text(`${sync}_set`)})`;
    /** The name that a copy of a foreign key has between the phases: the prefix, and a digest of the name of its original. */
    const copyName = (original: string) => `${text(`${prefix}n_`)} || substr(md5(${original}), 1, 24)`;
    /** The name that an index or a unique constraint of `schema/` has between the phases: the old column may still hold its name. */
    const meanwhile = (final: string) => name(`${prefix}n_${createHash('md5').update(final).digest('hex').slice(0, 24)}`);
    /** An index that computes something from the column, in an expression or in its condition. The catalog keeps both as trees that name the number of the column. */
    const computesWith = (column: string) => `(coalesce(i.indexprs::text, '') || coalesce(i.indpred::text, '')) like '%:varattno ' || ${column} || ' %'`;
    const checksOf = (column: string) => `c.conrelid = ${relation} and c.contype = 'c' and ${column} = any(c.conkey)`;
    const byHand = (what: string) => `By hand: a part before this one adds the column ${to.replace(/%/g, '%%')} with the type of ${from.replace(/%/g, '%%')}, `
        + `another one ${what} for it, and this rename takes the column that is there.`;
    /** The foreign keys that name the old column. */
    const foreignKeys = `select c.conname, c.conkey, c.convalidated, regexp_replace(pg_get_constraintdef(c.oid), ' NOT VALID$', '') as definition from pg_constraint c`
        + ` where c.conrelid = ${relation} and c.contype = 'f' and ${attribute(from)} = any(c.conkey) order by c.conname`;
    const columnsOf = (keys: string) =>
        `(select string_agg(quote_ident(case when a.attname = ${text(from)} then ${text(to)} else a.attname end), ', ' order by k.position) `
        + `from unnest(${keys}) with ordinality as k (attnum, position) join pg_attribute a on a.attrelid = ${relation} and a.attnum = k.attnum)`;

    return [
        block([
            'declare',
            '    v_old record;',
            '    v_new record;',
            '    v_uses text;',
            '    v_holds boolean;',
            'begin',
            '    select a.attnum as number, format_type(a.atttypid, a.atttypmod) as type, a.attidentity <> \'\' as identity, a.attgenerated <> \'\' as generated,',
            `        ${collation} as collation,`,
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
            '    -- What computes something from the old column is not made again for the new one. The author did that, or the rename stops.',
            `    select string_agg(c.conname, ', ' order by c.conname) into v_uses from pg_constraint c where ${checksOf('v_old.number')};`,
            `    if v_uses is not null and not exists (select 1 from pg_constraint c where ${checksOf('v_new.number')}) then`,
            `        raise exception ${text(`${what}: a check constraint uses the column: %. MIG-Ace does not write its condition again with another name in it. ${byHand('adds the constraint')}`)}, v_uses;`,
            '    end if;',
            `    select string_agg(c.relname, ', ' order by c.relname) into v_uses from pg_index i join pg_class c on c.oid = i.indexrelid where i.indrelid = ${relation} and ${computesWith('v_old.number')};`,
            `    if v_uses is not null and not exists (select 1 from pg_index i where i.indrelid = ${relation} and ${computesWith('v_new.number')}) then`,
            `        raise exception ${text(`${what}: an index uses the column in an expression or in its condition: %. MIG-Ace does not write that again with another name in it. ${byHand('creates the index')}`)}, v_uses;`,
            '    end if;',
            '    if v_new.number is null then',
            `        execute format('alter table %s add column %I %s%s', ${relation}, ${text(to)}, v_old.type, v_old.collation);`,
            '        if v_old.comment is not null then',
            `            execute format('comment on column %s.%I is %L', ${relation}, ${text(to)}, v_old.comment);`,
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
        ]),
        {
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
                `    elsif new.${b} is distinct from old.${b} then`,
                `        new.${a} := new.${b};`,
                `    elsif new.${a} is distinct from old.${a} then`,
                `        new.${b} := new.${a};`,
                '    end if;',
                '    return new;',
                'end',
                '$migace_sync$',
            ].join('\n'),
        },
        { sql: `create trigger ${name(sync)} before insert or update on ${name(table)} for each row execute function ${name(sync)}(${text(from)}, ${text(to)})` },
        // The indexes and the unique constraints of the new column, built while it is empty and while the application writes.
        ...wanted.indexes.map(index => indexWhileWriting(meanwhile(index.name), index.unique, 'if not exists ', index.definition)),
        ...wanted.uniques.flatMap(unique => [
            indexWhileWriting(meanwhile(unique.name), true, 'if not exists ', `on ${name(table)} (${unique.columns.map(name).join(', ')})`),
            { sql: `${alter} add constraint ${meanwhile(unique.name)} unique using index ${meanwhile(unique.name)}` },
        ]),
        block([
            'declare',
            '    v_each record;',
            'begin',
            '    -- The foreign keys that name the old column, each again with the new one. The rows are checked later, under a lock that lets everybody write.',
            `    for v_each in ${foreignKeys} loop`,
            `        execute format('alter table %s add constraint %I foreign key (%s)%s not valid', ${relation}, ${copyName('v_each.conname')}, ${columnsOf('v_each.conkey')},`,
            `            substr(v_each.definition, strpos(v_each.definition, ') REFERENCES ') + 1));`,
            '    end loop;',
            'end',
        ]),
        {
            // The copy commits after every portion, so it is sent outside a transaction. It can be repeated: a row that is copied is left alone.
            outsideTransaction: true,
            sql: block([
                'declare',
                `    v_blocks bigint := pg_relation_size(${relation}) / current_setting('block_size')::bigint;`,
                '    v_from bigint := 0;',
                'begin',
                '    while v_from <= v_blocks loop',
                `        update ${name(table)} set ${b} = ${a}`,
                `        where ctid >= format('(%s,0)', v_from)::tid and ctid < format('(%s,0)', v_from + ${COPY_BLOCKS})::tid and ${b} is distinct from ${a};`,
                '        commit;',
                `        v_from := v_from + ${COPY_BLOCKS};`,
                '    end loop;',
                '    -- What the portions did not reach, such as the rows of a partition.',
                `    update ${name(table)} set ${b} = ${a} where ${b} is distinct from ${a};`,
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
        // The mandatory rule in the steps that hold no strong lock for long, where the old column has the rule.
        block(['begin', `    if ${mandatory} then`, `        ${alter} add constraint ${notNull} check (${b} is not null) not valid;`, '    end if;', 'end']),
        block(['begin', `    if ${hasCheck} then`, `        ${alter} validate constraint ${notNull};`, '    end if;', 'end']),
        block(['begin', `    if ${hasCheck} then`, `        ${alter} alter column ${b} set not null;`, '    end if;', 'end']),
        block(['begin', `    if ${hasCheck} then`, `        ${alter} drop constraint ${notNull};`, '    end if;', 'end']),
        {
            phase: 'finish',
            sql: block([
                'declare',
                '    v_each record;',
                `    v_old smallint := ${attribute(from)};`,
                '    v_default text;',
                '    v_constraints text[];',
                '    v_name text;',
                'begin',
                '    -- The foreign keys of the old column, which go with it. Their copies get their names afterwards.',
                `    v_constraints := array(select c.conname::text from pg_constraint c where c.conrelid = ${relation} and c.contype = 'f' and v_old = any(c.conkey) order by c.conname);`,
                `    drop trigger ${name(sync)} on ${name(table)};`,
                `    drop function ${name(sync)}();`,
                `    select pg_get_expr(d.adbin, d.adrelid) into v_default from pg_attrdef d where d.adrelid = ${relation} and d.adnum = v_old;`,
                '    if v_default is not null then',
                `        execute format('alter table %s alter column %I set default %s', ${relation}, ${text(to)}, v_default);`,
                '    end if;',
                '    -- A sequence that belongs to the old column belongs to the new one from now on, and stays.',
                `    for v_each in select d.objid::regclass as sequence from pg_depend d join pg_class c on c.oid = d.objid and c.relkind = 'S'`,
                `            where d.refobjid = ${relation} and d.refobjsubid = v_old and d.deptype = 'a' loop`,
                `        execute format('alter sequence %s owned by %s.%I', v_each.sequence, ${relation}, ${text(to)});`,
                '    end loop;',
                `    ${alter} drop column ${a};`,
                '    foreach v_name in array v_constraints loop',
                `        execute format('alter table %s rename constraint %I to %I', ${relation}, ${copyName('v_name')}, v_name);`,
                '    end loop;',
                // The indexes of the old column went with it, so the names of schema/ are free, unless a later part has made
                // the same index or constraint already: a database that jumps over releases runs the snippets that led to schema/ too.
                ...wanted.indexes.flatMap(index => [
                    `    if to_regclass(${text(name(index.name))}) is null then`,
                    `        alter index ${meanwhile(index.name)} rename to ${name(index.name)};`,
                    '    else',
                    `        drop index ${meanwhile(index.name)};`,
                    '    end if;',
                ]),
                ...wanted.uniques.flatMap(unique => [
                    `    if not exists (select 1 from pg_constraint c where c.conrelid = ${relation} and c.conname = ${text(unique.name)}) then`,
                    `        ${alter} rename constraint ${meanwhile(unique.name)} to ${name(unique.name)};`,
                    '    else',
                    `        ${alter} drop constraint ${meanwhile(unique.name)};`,
                    '    end if;',
                ]),
                'end',
            ]).sql,
        },
    ];
}

/** The number of blocks of the table that one portion of the copy reads: half a megabyte with blocks of 8 kB, some thousands of rows. A row of a portion is locked until the portion ends. */
const COPY_BLOCKS = 64;

/**
 * The name of the trigger that keeps the two columns of a rename the same, and of its function: the prefix of the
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
function block(lines: string[]): Step {
    const body = lines.join('\n');
    let quote = '$migace$';
    for (let number = 1; body.includes(quote); number++) {
        quote = `$migace${number}$`;
    }
    return { sql: `do ${quote}\n${body}\n${quote}` };
}
