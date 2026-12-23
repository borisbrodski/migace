import { name, text } from './names.js';
import type { Step } from './statements.js';

/**
 * The rename of a column in a rolling upgrade. Between the two phases the older version of the application reads and
 * writes the old name and the new version the new one, so for that time the table has both columns:
 *
 * - `start`: the new column with the type of the old one; a trigger of MIG-Ace that fills the one from the other for
 *   every row that is written; a copy of the values, in portions; the mandatory rule, where the old column has it;
 *   the indexes and constraints of the old column again on the new one.
 * - `finish`: the trigger and its function go, the default moves, the old column goes, and the copies of the indexes
 *   and constraints get the names that the originals had.
 *
 * After `finish` the table is what a plain rename leaves, apart from the place of the column among the others.
 *
 * The type, the constraints and the indexes of the column are known to the database only, so every step asks its
 * catalog. The trigger and everything that exists only between the phases carry the prefix of the ledger in their
 * names: they belong to MIG-Ace, and no `schema/` has them.
 */
export function renameColumnInPhases(table: string, from: string, to: string, prefix: string): Step[] {
    const sync = syncName(prefix, table, from);
    const relation = `${text(name(table))}::regclass`;
    const alter = `alter table ${name(table)}`;
    const [a, b] = [name(from), name(to)];
    const what = `column-rename ${table}.${from} to ${to}`.replace(/%/g, '%%');
    const attribute = (column: string) => `(select a.attnum from pg_attribute a where a.attrelid = ${relation} and a.attname = ${text(column)} and a.attnum > 0 and not a.attisdropped)`;
    const mandatory = `(select a.attnotnull from pg_attribute a where a.attrelid = ${relation} and a.attname = ${text(from)} and a.attnum > 0 and not a.attisdropped)`;
    const notNull = name(`${sync}_set`);
    const hasCheck = `exists (select 1 from pg_constraint c where c.conrelid = ${relation} and c.conname = ${text(`${sync}_set`)})`;
    /** The name that a copy of an index or a constraint has between the phases: the prefix, and a digest of the name of its original. */
    const copyName = (original: string) => `${text(`${prefix}n_`)} || substr(md5(${original}), 1, 24)`;
    /** The name of the old column in a text of the catalog, as a pattern, and what stands in its place. */
    const inText = (source: string) =>
        `regexp_replace(${source}, '(^|[^[:alnum:]_"$])' || regexp_replace(quote_ident(${text(from)}), '([][\\\\.^$*+?(){}|-])', '\\\\\\1', 'g') || '($|[^[:alnum:]_"$])', '\\1' || quote_ident(${text(to)}) || '\\2', 'g')`;
    // An index of the author uses a column as one of its columns, inside an expression or in its condition: the catalog records each
    // as a dependency of the index. The index behind a constraint has none: there the constraint depends on the column.
    const usesOldColumn = `exists (select 1 from pg_depend d where d.classid = 'pg_class'::regclass and d.objid = i.indexrelid `
        + `and d.refclassid = 'pg_class'::regclass and d.refobjid = ${relation} and d.refobjsubid = v_old)`;
    const columnsOf = (keys: string) =>
        `(select string_agg(quote_ident(case when a.attname = ${text(from)} then ${text(to)} else a.attname end), ', ' order by k.position) `
        + `from unnest(${keys}) with ordinality as k (attnum, position) join pg_attribute a on a.attrelid = ${relation} and a.attnum = k.attnum)`;

    return [
        block([
            'declare',
            '    v_old record;',
            'begin',
            '    select format_type(a.atttypid, a.atttypmod) as type, a.attidentity <> \'\' as identity, a.attgenerated <> \'\' as generated,',
            '        case when a.attcollation <> 0 and a.attcollation <> t.typcollation then',
            '            (select \' collate \' || quote_ident(n.nspname) || \'.\' || quote_ident(c.collname) from pg_collation c join pg_namespace n on n.oid = c.collnamespace where c.oid = a.attcollation)',
            '        else \'\' end as collation,',
            `        col_description(a.attrelid, a.attnum) as comment into v_old`,
            `    from pg_attribute a join pg_type t on t.oid = a.atttypid`,
            `    where a.attrelid = ${relation} and a.attname = ${text(from)} and a.attnum > 0 and not a.attisdropped;`,
            '    if not found then',
            `        raise exception ${text(`${what}: the table has no column ${from.replace(/%/g, '%%')}.`)};`,
            '    end if;',
            `    if ${attribute(to)} is not null then`,
            `        raise exception ${text(`${what}: the table has the column ${to.replace(/%/g, '%%')} already.`)};`,
            '    end if;',
            '    if v_old.identity or v_old.generated then',
            `        raise exception ${text(`${what}: the column is an identity column or one that the database computes. A rolling upgrade renames a column by way of a second one, which such a column cannot have. Rename it with the application stopped, in a native part.`)};`,
            '    end if;',
            `    if exists (select 1 from pg_constraint c where c.conrelid = ${relation} and c.contype = 'p' and ${attribute(from)} = any(c.conkey)) then`,
            `        raise exception ${text(`${what}: the column is in the primary key of the table. A rolling upgrade cannot rename it by way of a second column. Rename it with the application stopped, in a native part.`)};`,
            '    end if;',
            `    if exists (select 1 from pg_constraint c where c.confrelid = ${relation} and c.contype = 'f' and ${attribute(from)} = any(c.confkey)) then`,
            `        raise exception ${text(`${what}: a foreign key of another table refers to the column. A rolling upgrade cannot rename it by way of a second column. Rename it with the application stopped, in a native part.`)};`,
            '    end if;',
            `    execute format('alter table %s add column %I %s%s', ${relation}, ${text(to)}, v_old.type, v_old.collation);`,
            '    if v_old.comment is not null then',
            `        execute format('comment on column %s.%I is %L', ${relation}, ${text(to)}, v_old.comment);`,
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
        // The mandatory rule in the steps that hold no strong lock for long, where the old column has the rule.
        block(['begin', `    if ${mandatory} then`, `        ${alter} add constraint ${notNull} check (${b} is not null) not valid;`, '    end if;', 'end']),
        block(['begin', `    if ${hasCheck} then`, `        ${alter} validate constraint ${notNull};`, '    end if;', 'end']),
        block(['begin', `    if ${hasCheck} then`, `        ${alter} alter column ${b} set not null;`, '    end if;', 'end']),
        block(['begin', `    if ${hasCheck} then`, `        ${alter} drop constraint ${notNull};`, '    end if;', 'end']),
        block([
            'declare',
            '    v_each record;',
            `    v_old smallint := ${attribute(from)};`,
            'begin',
            '    -- The unique constraints, the foreign keys and the check constraints that name the old column, each again with the new one.',
            `    for v_each in select c.conname, c.contype, c.conkey, pg_get_constraintdef(c.oid) as definition from pg_constraint c`,
            `            where c.conrelid = ${relation} and c.contype in ('u', 'f', 'c') and v_old = any(c.conkey) order by c.conname loop`,
            `        execute format('alter table %s add constraint %I %s', ${relation}, ${copyName('v_each.conname')}, case v_each.contype`,
            `            when 'u' then 'unique (' || ${columnsOf('v_each.conkey')} || ')'`,
            `            when 'f' then 'foreign key (' || ${columnsOf('v_each.conkey')} || ')' || substr(v_each.definition, strpos(v_each.definition, ') REFERENCES ') + 1)`,
            `            else ${inText('v_each.definition')} end);`,
            '    end loop;',
            '    -- The indexes of the author that use the old column. The index behind a constraint came with its constraint.',
            `    for v_each in select c.relname, i.indisunique, pg_get_indexdef(i.indexrelid) as definition from pg_index i join pg_class c on c.oid = i.indexrelid`,
            `            where i.indrelid = ${relation} and ${usesOldColumn} order by c.relname loop`,
            `        execute format('create %sindex %I on %s%s', case when v_each.indisunique then 'unique ' else '' end, ${copyName('v_each.relname')}, ${relation},`,
            `            ${inText("substr(v_each.definition, strpos(v_each.definition, ' USING '))")});`,
            '    end loop;',
            'end',
        ]),
        {
            phase: 'finish',
            sql: block([
                'declare',
                '    v_each record;',
                `    v_old smallint := ${attribute(from)};`,
                '    v_default text;',
                '    v_constraints text[];',
                '    v_indexes text[];',
                '    v_name text;',
                'begin',
                '    -- The originals, which go with the old column. Their copies get their names afterwards.',
                `    v_constraints := array(select c.conname::text from pg_constraint c where c.conrelid = ${relation} and c.contype in ('u', 'f', 'c') and v_old = any(c.conkey) order by c.conname);`,
                `    v_indexes := array(select c.relname::text from pg_index i join pg_class c on c.oid = i.indexrelid where i.indrelid = ${relation} and ${usesOldColumn} order by c.relname);`,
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
                '    foreach v_name in array v_indexes loop',
                `        execute format('alter index %I rename to %I', ${copyName('v_name')}, v_name);`,
                '    end loop;',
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
