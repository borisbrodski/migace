import { createHash } from 'node:crypto';
import type { Plan, PlanHa, PlanCondition, PlanObject, PlanPart, PlanSnippet, PlanStep } from '@openbrod/migace-core';
import { psqlLiteral, psqlProblem } from './psql-text.js';

/**
 * The version of the format of the script: a file that psql runs, whose statements end with a line that holds `;`
 * alone and whose control lines are those of psql, and what a runner has to do with them. The formats 1 and 2 had
 * marker lines of MIG-Ace in their place.
 */
export const SCRIPT_FORMAT = 3;
/** The version of the format of the ledger tables. */
export const LEDGER_FORMAT = 5;
/** The way the fingerprint of a script is computed: SHA-256 over the script without its fingerprint line. */
const FINGERPRINT_RULE = 's1';

const MARKER = '-- @migace';
/** The part of the guide for hosts about a database that reads a backslash in a text the way of PostgreSQL before 9.1. */
const STRINGS_PAGE = 'https://migace.openbrod.org/docs/host/#a-database-that-reads-a-backslash-the-old-way';
/** What psql needs to run the script as a runner does: it stops at the first error, and every statement is a transaction of its own. */
const SETTINGS_OF_PSQL = ['\\set ON_ERROR_STOP on', '\\set AUTOCOMMIT on'];
/** The variable of psql that the query of a guard sets, and that the `\if` around the guarded statement reads. */
const GUARD = 'migace_guard';
/** The variable of the statements that take back: false for psql, and the place where a runner asks its caller. */
const VETO = 'migace_veto';

/**
 * The limits of a run and their defaults. Each is a parameter of the run; `0` means no limit.
 * One wait for a lock is short, because every statement of the application queues behind a waiting migration.
 * By default a step asks again without an end: waiting is no failure. A statement has no time limit.
 */
export const LIMITS = {
    /** How long one wait for a lock may take. */
    lock_timeout: '500ms',
    /** How often a step is tried when it got no lock, before the run gives up. Without a limit by default. */
    lock_attempts: '0',
    /** The pause between two attempts. */
    lock_pause: '5s',
    /** How often a step that waits for a lock says so. */
    lock_report: '1min',
    /** How long one statement of the script may take, its waits for locks included. */
    statement_timeout: '0',
};

/**
 * The parameter of a dry run: with \`yes\` the script walks through all its conditions, says what a run would do, and
 * changes nothing. It holds its session read-only from the moment its functions exist, so that the database itself
 * refuses a write.
 */
export const DRY_RUN_PARAMETER = 'dry_run';
/** Whether the run is a dry run, as the first statements of the script have decided it. */
const DRY = "current_setting('migace.dry') = 'yes'";
/** The first words of a dry run. */
const DRY_FIRST_LINE = 'A dry run: it says what a run of this script would do here, and changes nothing.';

/** The parameters that a run accepts. A name that is not here stops the run. */
/** The run parameter with which a person lets a run ask once more the conditions of the parts that a run of this script left out. */
export const DECIDE_AGAIN_PARAMETER = 'decide_again';
export const PARAMETERS = ['schema', 'extra_schemas', ...Object.keys(LIMITS), 'replace_objects', 'install', DRY_RUN_PARAMETER, DECIDE_AGAIN_PARAMETER];

/**
 * Every session setting that a run sets: the parameters, and what the script keeps for itself.
 * The last statements of the script set each of them back to empty.
 */
export const RUN_SETTINGS = [
    'schema', 'extra_schemas', 'lock_timeout', 'lock_attempts', 'lock_pause', 'lock_report', 'statement_timeout', 'parameters',
    'run_schema', 'session_saved', 'session_search_path', 'session_lock_timeout', 'session_statement_timeout', 'session_client_check', 'session_strings', 'session_escape_warning', 'session_read_only', 'session_time_zone', 'session_client_messages', 'nothing_sent', 'triggers_away',
    'again', DECIDE_AGAIN_PARAMETER, 'dry', 'dry_stop', 'dry_changed', 'dry_said', 'dry_start', 'dry_finish', 'dry_created', 'dry_replaced', 'dry_dropped', 'dry_taken', 'taken_away',
    'failed', 'failed_at', 'refused', 'further', 'gave_up', 'other_session', 'lock_taken', 'session_pid', 'lock_since', 'lock_said', 'executed', 'skip', 'run', 'try', 'cleanup', 'error_code', 'error_message', 'undo', 'waited_since', 'replace_objects', 'install', DRY_RUN_PARAMETER, 'mode', 'views', 'routines', 'part_doc', 'fingerprint',
] as const;

/** The states of a row of the ledger that is a try of a step: every state but that of a part which its condition left out and of a retired one. */
const TRIES = "'done', 'failed', 'started', 'abandoned', 'no lock'";

/** The snippet under which the statements of an install are recorded in the ledger. */
const INSTALL = '@install';
/** The snippet under which the replacement of an object is recorded in the ledger. */
const OBJECTS = '@objects';

/** The plan cannot be written as a script. */
export class ScriptError extends Error { }

interface Section {
    kind: 'statement' | 'guard';
    sql: string;
    /** The statement takes back what the run did before it. psql never sends it, and a runner only when its caller refuses to go on. */
    veto?: boolean;
    /** Names what the statement belongs to, for the error of a runner. */
    label?: string;
    /** Comment lines before the statement: the name and the description of a snippet or a part. */
    comment?: string[];
}

/**
 * Writes a plan as one PostgreSQL script. The script holds all logic of the migration: it creates its ledger,
 * runs what is missing, records every step and stops after a failure. A runner only sends it, statement by statement.
 *
 * The same plan gives the same text, with LF line endings.
 */
export function writeScript(plan: Plan): string {
    if (!/^[a-z_][a-z0-9_]*$/.test(plan.ledgerPrefix)) {
        throw new ScriptError(`The prefix of the ledger tables is made of lower-case letters, digits and underscores: "${plan.ledgerPrefix}".`);
    }
    const ha = plan.ha !== undefined;
    const sections: Section[] = [
        ...start(plan),
        ...archivedSections(plan),
        ...installSections(plan),
        ...goneObjectSections(plan),
        ...plan.snippets.flatMap(snippet => snippetSections(snippet, ha)),
        ...objectSections(plan),
        ...finish(),
    ];
    // The fingerprint line stands inside a text in dollar quotes: a comment for a reader and a runner, a value for the run.
    const before = [`${MARKER} script format=${SCRIPT_FORMAT}`, ...SETTINGS_OF_PSQL, "select set_config('migace.fingerprint', $migace_fingerprint$", ''].join('\n');
    const after = [
        '$migace_fingerprint$, false)', END,
        // A comment for psql, which never asks it, and one line for a runner.
        `${MARKER} stored-fingerprint ${storedFingerprint(plan.ledgerPrefix, ha).split('\n').map(line => line.trim()).join(' ')}`,
        ...sectionLines(sections), `${MARKER} finally`, ...sectionLines(cleanUp(ha, name => `${SCHEMA}.${plan.ledgerPrefix}${name}`)), '',
    ].join('\n');
    return `${before}${FINGERPRINT_LINE}${digestOf(before + after)}\n${after}`;
}

/**
 * What a script says about itself, beside its fingerprint: nothing of this is part of what the script does, so the
 * fingerprint leaves it out. Two builds of the same sources have one fingerprint and may differ in every line here.
 */
export interface ScriptAbout {
    /** The release whose script it is, or `after <release>` for a script that no release has. */
    release?: string;
    /** The revision of the project in its version control, with a word when the working tree had changes. */
    revision?: string;
    /** The time of the build. */
    built?: string;
    /** The version of MIG-Ace that wrote the script. */
    version?: string;
    /** The releases that the project has before this script, the oldest first, each with the fingerprint of its script. */
    releases?: Array<{ release: string, fingerprint: string }>;
    /** The name of the project, its setting `name`: a database keeps it, so that a script of another product is told what the database belongs to. */
    name?: string;
}

/** The lines of the block, in their order: the word behind the marker, and what a script says under it. */
const ABOUT_LINES: Array<[word: string, what: string, of: (about: ScriptAbout) => string | undefined]> = [
    ['name', 'name of the project', about => about.name],
    ['release', 'release', about => about.release],
    ['revision', 'revision', about => about.revision],
    ['built', 'time of the build', about => about.built],
    ['migace', 'version of MIG-Ace', about => about.version],
    ['releases', 'list of the releases', about => (about.releases?.length ? about.releases.map(each => `${each.release} ${each.fingerprint}`).join(', ') : undefined)],
];

/**
 * The script with the block that says what it is: lines behind the fingerprint line, inside the same text, which a
 * reader and a runner take as comments and a run reads as values. A block that is there already is replaced.
 */
export function describeScript(script: string, about: ScriptAbout): string {
    const block = ABOUT_LINES.flatMap(([word, what, of]) => {
        const value = of(about);
        if (value === undefined) {
            return [];
        }
        if (/[\r\n]/.test(value)) {
            throw new ScriptError(`The ${what} of a script is one line: ${JSON.stringify(value)}.`);
        }
        if (value.includes('$migace_fingerprint$')) {
            throw new ScriptError(`The ${what} of a script cannot hold the text $migace_fingerprint$.`);
        }
        return [`${MARKER} ${word} ${value}`];
    });
    const lines = script.split('\n').filter(line => !ABOUT_LINES.some(([word]) => line.startsWith(`${MARKER} ${word} `)));
    const at = lines.findIndex(line => line.startsWith(FINGERPRINT_LINE));
    return [...lines.slice(0, at + 1), ...block, ...lines.slice(at + 1)].join('\n');
}

/** What the script that runs says about itself under a word of its block: nothing where it has no such line. */
const aboutOfRun = (word: string) => `nullif(substring(current_setting('migace.fingerprint') from '${MARKER} ${word} ([^\\n]*)'), '')`;

/** What a run that ends without a failure writes into the meta table beside the fingerprint, each under its key. A key whose value is unknown goes. */
const stateOfTheDatabase = (t: (name: string) => string) => `    delete from ${t('meta')} where key in ('release', 'revision', 'built', 'migace', 'releases', 'migrated-at', 'migrated-by');
    -- The name of the product stays when a script has none: a name that is missing once does not make the database nameless.
    delete from ${t('meta')} where key = 'name' and ${aboutOfRun('name')} is not null;
    insert into ${t('meta')} (key, value) select 'name', ${aboutOfRun('name')} where ${aboutOfRun('name')} is not null;
    insert into ${t('meta')} (key, value) select key, value from (values ('release', ${aboutOfRun('release')}), ('revision', ${aboutOfRun('revision')}), ('built', ${aboutOfRun('built')}),
        ('migace', ${aboutOfRun('migace')}), ('releases', ${aboutOfRun('releases')}),
        ('migrated-at', to_char(clock_timestamp() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')), ('migrated-by', session_user::text)) as said (key, value) where value is not null;
`;

/** The fingerprint of the script that runs, as its first statement has set it: the word behind `fingerprint` in the fingerprint line. */
const FINGERPRINT_OF_RUN = "substring(current_setting('migace.fingerprint') from 'fingerprint (\\S+)')";

/**
 * The key of the meta table under which a run writes its state: `running`, `done` or `failed`, and behind `: ` the
 * snippet and the part where it is or where it failed, as `<snippet>, part <part>`. A run that ended in the middle
 * stays `running`.
 */
export const RUN_STATE = 'run';

/**
 * The key of the meta table under which a script with phases writes how far an upgrade is: `started <fingerprint>`,
 * `finishing <fingerprint>` or `finished <fingerprint>`. A database that a script without phases brought up to date
 * has no such row and counts as finished at the fingerprint it holds.
 */
export const PHASE_STATE = 'phase';

/** The parameter of a run that names its phase: `start`, `finish` or `all`, which is the default. Only a script with phases knows it. */
export const PHASE_PARAMETER = 'phase';

/** What a run of a script with phases keeps for itself in the session, besides the settings of every run. */
const PHASE_SETTINGS = [PHASE_PARAMETER, 'part_phase', 'phase_done', 'marked'];

/** True in a run that does everything: without a phase, and on a new database, where nothing older runs. */
const WHOLE_RUN = "(current_setting('migace.phase') = 'all' or current_setting('migace.mode') = 'install')";

/** Whether this run of the phase finish marks the database as finished: it is a run of that phase, and the database was not finished at this script before. */
const MARKS_FINISHED = `(not ${WHOLE_RUN} and current_setting('migace.phase') = 'finish' and current_setting('migace.phase_done') <> 'yes')`;

/**
 * The key under which a run of one phase writes its state, in the forms of \`RUN_STATE\`. It is a key of its own:
 * an older release of the application reads \`RUN_STATE\` at its start and must go on while the phase \`start\` of
 * the next release runs, and after a part of it failed. Its schema is whole then.
 */
export const PHASE_RUN_STATE = 'phase-run';

/** In a script with phases: the key of the state of this run. */
const RUN_STATE_KEY = `case when ${WHOLE_RUN} then '${RUN_STATE}' else '${PHASE_RUN_STATE}' end`;

/**
 * The query with which a launcher asks, before it sends the script, which fingerprint the database holds: the one in
 * the meta table of the ledger, in the schema of the run. It is one plain query that only reads. A schema without a
 * ledger gives no row, and a ledger without a fingerprint gives a row without a value; neither is an error.
 * The table is named at run time, because a statement that names a table which does not exist is refused as a whole.
 *
 * The answer is a fingerprint only for a database that is at rest: its last run that tried a part ended well, a whole
 * run and a run of one phase alike, in whichever script it was. In every other state the launcher sends the script,
 * and the script says what is to do. At rest, the fingerprint is the one at which nothing is left for the phase of
 * the run: for \`start\` the one that the database is started, finishing or finished at; for \`finish\`, for a run
 * without a phase and for a script without phases the one that it is finished at. A database without a state of the
 * phases is one that a script without phases brought up to date: it is finished at the fingerprint it holds.
 */
function storedFingerprint(prefix: string, ha: boolean): string {
    const meta = `'${prefix}meta'`;
    const table = '%1$I.%2$I';
    const inner = `select case
    when exists (select 1 from ${table} r where r.key in ('${RUN_STATE}', '${PHASE_RUN_STATE}') and r.value <> 'done') then null
    when exists (select 1 from ${table} p where p.key = '${PHASE_STATE}') then
        (select case when p.value like 'finished %%' or (%3$L = 'start' and (p.value like 'started %%' or p.value like 'finishing %%')) then split_part(p.value, ' ', 2) end
            from ${table} p where p.key = '${PHASE_STATE}')
    else (select f.value from ${table} f where f.key = 'fingerprint') end as value`;
    const phase = ha
        ? `case when '${PHASE_PARAMETER}' = any (string_to_array(replace(coalesce(current_setting('migace.parameters', true), ''), ' ', ''), ','))
        then coalesce(nullif(current_setting('migace.${PHASE_PARAMETER}', true), ''), 'all') else 'all' end`
        : "'all'";
    return `select (xpath('/table/row/value/text()', query_to_xml(format($migace_question$${inner}$migace_question$, run_schema, ${meta}, phase), false, false, '')))[1]::text as fingerprint
from (select coalesce(nullif(current_setting('migace.schema', true), ''), current_schema()) as run_schema,
    ${phase} as phase) as run
where to_regclass(format('%I.%I', run_schema, ${meta})) is not null`;
}

/** The line of a script that carries its fingerprint. Without it the script is what the fingerprint is the digest of. */
const FINGERPRINT_LINE = `${MARKER} fingerprint `;

/** The fingerprint that a script carries: the state that a run of it without a failure leaves. Nothing for a text without one. */
export function fingerprintOf(script: string): string | undefined {
    return script.split('\n').find(line => line.startsWith(FINGERPRINT_LINE))?.slice(FINGERPRINT_LINE.length).trim();
}

function digestOf(text: string): string {
    return `${FINGERPRINT_RULE}:${createHash('sha256').update(text).digest('hex')}`;
}

/** The line that ends a statement, for psql and for a runner. */
const END = ';';

/**
 * The sections as lines of the script. A statement ends with a line that holds `;` alone. A guard is a query whose
 * answer psql keeps as a variable, with `\gset`, and an `\if` around the statement that it guards. The statements
 * that take back stand in an `\if` of their own, on a variable that the script sets to false.
 */
function sectionLines(sections: Section[]): string[] {
    const lines: string[] = [];
    let closing: string[] = [];
    sections.forEach((section, index) => {
        const label = section.kind === 'guard' ? sections[index + 1]?.label : section.label;
        const about = [...(label ? [`${MARKER} label="${label.replace(/"/g, "'")}"`] : []), ...(section.comment ?? [])];
        const problem = section.sql.trimStart().startsWith(MARKER) ? `its first line starts with "${MARKER}", which is a line of the script itself` : psqlProblem(section.sql);
        if (problem) {
            throw new ScriptError(`${label ?? 'A statement'}: ${problem}. The script is a file that psql runs, and this statement cannot stand in it as it is. Write it another way.`);
        }
        if (section.kind === 'guard') {
            lines.push(...about, `${section.sql} as ${GUARD}`, '\\gset', `\\if :${GUARD}`);
            closing.push('\\endif');
            return;
        }
        if (section.veto) {
            lines.push(`\\set ${VETO} false`, `\\if :${VETO}`);
            closing.push('\\endif');
        }
        lines.push(...about, section.sql, END, ...closing);
        closing = [];
    });
    return lines;
}

/**
 * The comment of a snippet or a part: `-- snippet <name>` or `-- part <name>`, then each line of the doc indented,
 * so that no line can look like a marker. PostgreSQL ends a comment at a carriage return as well, so every kind of line
 * break starts a comment line of its own.
 */
function described(what: 'snippet' | 'part', name: string, doc: string | undefined): string[] {
    const lines = linesOf(doc);
    return [`-- ${what} ${name}`, ...lines.map(line => (line.length > 0 ? `--   ${line}` : '--'))];
}

/**
 * What the script says about a part: its doc, then the text for administrators of its statement. A doc that has
 * that text already, as a full doc of mig make does, stands alone; line breaks in it do not count.
 */
function aboutPart(part: PlanPart): string | undefined {
    const text = part.administratorText;
    const words = (each: string) => each.split(/\s+/).join(' ');
    if (text === undefined || (part.doc !== undefined && words(part.doc).includes(words(text)))) {
        return part.doc;
    }
    return part.doc === undefined ? text : `${part.doc}\n${text}`;
}

/** The lines of a text, for every kind of line break. */
function linesOf(text: string | undefined): string[] {
    return text === undefined ? [] : text.split(/\r\n|\r|\n/);
}

/** A text of several lines as an expression that keeps each line on one line of the script: no line of it can look like a marker. */
function textOfLines(text: string | undefined): string {
    const lines = linesOf(text);
    return lines.length <= 1 ? literal(text) : `array_to_string(${list(lines)}, chr(10))`;
}

/** The first section with the comment that describes what it belongs to. */
function withComment([first, ...rest]: Section[], comment: string[]): Section[] {
    return [{ ...first, comment }, ...rest];
}

const statement = (sql: string): Section => ({ kind: 'statement', sql });

/** A text as a literal: no text of a snippet can end the literal, and none can stand for a line of the script. */
const literal = psqlLiteral;

function list(values: string[]): string {
    return values.length === 0 ? 'null::text[]' : `array[${values.map(literal).join(', ')}]::text[]`;
}

/** Every name of a part, the present one first. */
function namesOf(part: PlanPart): string[] {
    return [part.name, ...(part.formerNames ?? [])];
}

/** The parts that can still run, each as its names separated by spaces. A name has no space. */
function activeParts(snippet: PlanSnippet): string {
    return list(snippet.parts.filter(part => part.retired === undefined).map(part => namesOf(part).join(' ')));
}

function snippetSections(snippet: PlanSnippet, ha: boolean): Section[] {
    return withComment(snippetStatements(snippet, ha), described('snippet', snippet.name, snippet.doc));
}

/** Says of which phase the parts are that follow. The start parts of a snippet come first, so a snippet says it twice at most. */
const partsOfPhase = (phase: 'start' | 'finish') => statement(`select set_config('migace.part_phase', '${phase}', false)`);

function snippetStatements(snippet: PlanSnippet, ha: boolean): Section[] {
    if (snippet.retired) {
        return [statement(`select pg_temp.migace_snippet(${literal(snippet.uid)}, ${literal(snippet.name)}, ${activeParts(snippet)}, ${literal(snippet.retired)})`)];
    }
    return [
        // A ledger row of a part that the script does not know is named in one line. Nothing stops: a part that the ledger
        // does not have under its name or one of its former names is a new part and runs.
        statement(`select pg_temp.migace_known(${literal(snippet.uid)}, ${literal(snippet.name)}, ${list(snippet.parts.flatMap(namesOf))})`),
        ...snippet.parts.flatMap((part, index) => [
            ...(ha && part.phase === 'finish' && snippet.parts[index - 1]?.phase !== 'finish' ? [partsOfPhase('finish')] : []),
            // Before every part that can run: is this still the session in which the run began?
            ...(part.retired === undefined ? sessionCheck(`${snippet.name}, part ${part.name}`) : []),
            ...withComment(partSections(snippet, part), described('part', part.name, aboutPart(part))),
        ]),
        ...(ha && snippet.parts.some(part => part.phase === 'finish') ? [partsOfPhase('start')] : []),
        // A retired part does not count: the snippet is done when the others are.
        statement(`select pg_temp.migace_snippet(${literal(snippet.uid)}, ${literal(snippet.name)}, ${activeParts(snippet)}, null)`),
    ];
}

/**
 * The snippets that left the script, because their files are in the archive. Every database that the project supports
 * has run them. So a run refuses a database whose ledger lacks one of them, before the first part and without a
 * change: that database is older than the oldest version that this script can upgrade, and the message says which
 * version of the application to install first. An install records them as
 * included, like the snippets of the script. A plan without archived snippets has no such section.
 */
function archivedSections(plan: Plan): Section[] {
    const archived = plan.archived ?? [];
    if (archived.length === 0) {
        return [];
    }
    // Which version to install first: the release at which the baseline stands, where the release files say it.
    const oldest = plan.oldestReleases ?? [];
    const first = oldest.length === 0 ? 'one that still has this snippet' : `the release ${oldest.join(' or ')}`;
    return [
        statement(`select pg_temp.migace_archived(${list(archived.map(each => each.uid))}, ${list(archived.map(each => each.name))}, ${literal(first)})`),
    ];
}

/**
 * The function of the section of the archived snippets. It is made with the other functions of the script, before the
 * session of a dry run becomes read-only; a plan without archived snippets has none.
 */
function archivedFunctions(plan: Plan): Section[] {
    if ((plan.archived ?? []).length === 0) {
        return [];
    }
    const t = (name: string) => `${SCHEMA}.${plan.ledgerPrefix}${name}`;
    return [
        inSchema(`create or replace function pg_temp.migace_archived(p_uids text[], p_names text[], p_first text) returns void language plpgsql as $migace$
declare
    v_missing text;
    v_message text;
begin
    -- A dry run has no run of its own and asks all the same: somebody who looks before an upgrade learns here, and not
    -- in the evening of the upgrade, that there is a release to install in between. The dry run of an install ends
    -- before this point.
    if current_setting('migace.failed') <> '' or (not ${DRY} and nullif(current_setting('migace.run'), '') is null) then
        return;
    end if;
    if current_setting('migace.mode') = 'install' then
        insert into ${t('snippet')} (uid, name, state, updated_at)
        select uid, name, 'included', clock_timestamp() from unnest(p_uids, p_names) as archived (uid, name)
        on conflict (uid) do nothing;
        return;
    end if;
    select archived.name into v_missing from unnest(p_uids, p_names) with ordinality as archived (uid, name, position)
    where not exists (select 1 from ${t('snippet')} s where s.uid = archived.uid and s.state in ('done', 'included', 'skipped', 'retired'))
    order by archived.position limit 1;
    if v_missing is null then
        return;
    end if;
    v_message := format('This database is older than the oldest version that this version of the application can upgrade: its ledger does not have the snippet %s, which is archived. '
        || 'Install an older version of the application first, %s, and upgrade the database with it. Then install this version again.', v_missing, p_first);
    -- refusal: a database that is too old
    perform pg_temp.migace_refuse(v_message);
end
$migace$`),
    ];
}

/**
 * What a new database gets instead of the snippets: every statement of the schema folder that is no replaceable object.
 * Each is a step of its own, so that an install that fails continues at the statement that failed.
 */
function installSections(plan: Plan): Section[] {
    const files = [...new Set(plan.install.map(each => each.file))];
    return files.flatMap(file => {
        const statements = plan.install.filter(each => each.file === file);
        return statements.flatMap((each, index): Section[] => {
            const identity = `${literal(INSTALL)}, 'install', ${literal(file)}, ${literal(each.checksum)}`;
            const position = `${index + 1}, ${statements.length}`;
            const label = `install, schema/${file}:${each.line}`;
            const none = 'null::text[], null::text[]';
            return [
                { kind: 'statement', label, sql: `select pg_temp.migace_begin(${identity}, ${position},\n    ${literal(each.sql)},\n    ${none}, ${none},\n    null, null::text[], null)` },
                { kind: 'statement', label, sql: `select pg_temp.migace_step(${identity}, ${position},\n    ${literal(each.sql)},\n    ${none},\n    null, null::text[], null, null, null)` },
            ];
        });
    });
}

/**
 * After the snippets: every view, function, procedure and trigger of the schema folder, in the order of the files.
 * The ledger knows the checksum of what it installed; only what changed or is missing is replaced. Then the objects
 * that the ledger has and the script no longer has are dropped. The script of a project that never had an object
 * leaves them all alone; where a release had one, a script without objects still drops what the ledger records.
 */
function objectSections(plan: Plan): Section[] {
    if (plan.objects.length === 0 && !plan.shippedObjects) {
        return [];
    }
    return [
        ...plan.objects.map(object => ({
            kind: 'statement' as const,
            label: `${object.kind} ${object.identity}`,
            // A script with phases says for every object whether it waits for the phase finish.
            sql: `select pg_temp.migace_object(${literal(object.kind)}, ${literal(object.name)}, ${literal(object.identity)}, ${literal(object.table)}, ${literal(object.checksum)},\n    ${literal(object.sql)},\n    ${literal(orReplace(object))},\n    ${list(object.extras)}${plan.ha ? `, ${literal(object.phase ?? 'start')}` : ''})`,
        })),
        statement(`select pg_temp.migace_objects_end(${objectList(plan)})`),
    ];
}

/**
 * The statements of a function of the script that drop what the ledger installed and the script no longer has: triggers,
 * then views, then functions and procedures. `p_script` names the objects of the script.
 */
function dropGone(t: (name: string) => string): string {
    return `        for v_row in select o.identity from ${t('object')} o where o.kind = 'trigger' and ('trigger ' || o.identity) <> all(p_script) order by o.identity loop
            execute format('drop trigger if exists %I on %s', split_part(v_row.identity, ' on ', 1), pg_temp.migace_qualified(split_part(v_row.identity, ' on ', 2)));
            perform pg_temp.migace_dropped('trigger', v_row.identity);
        end loop;
        -- A routine that returns the rows of a view or takes one hangs on the row type of the view, and the view cannot go
        -- before it. One that a view of the list uses in its turn waits for the loop of the routines.
        for v_row in select o.kind, o.identity from ${t('object')} o where o.kind in ('function', 'procedure') and (o.kind || ' ' || o.identity) <> all(p_script)
                and pg_temp.migace_object_exists(o.kind, split_part(o.identity, '(', 1), o.identity, null)
                and exists (select 1 from pg_depend d join pg_type y on d.refobjid in (y.oid, y.typarray) join pg_class c on c.oid = y.typrelid and c.relkind = 'v'
                    where d.classid = 'pg_proc'::regclass and d.refclassid = 'pg_type'::regclass
                        and d.objid = pg_temp.migace_routine(split_part(o.identity, '(', 1), o.identity)::regprocedure)
                order by o.identity loop
            begin
                execute format('drop %s %s', v_row.kind, pg_temp.migace_routine(split_part(v_row.identity, '(', 1), v_row.identity));
                perform pg_temp.migace_dropped(v_row.kind, v_row.identity);
            exception when dependent_objects_still_exist then
                null;
            end;
        end loop;
        -- A view that another view of the list is built on goes after it.
        v_views := array(select o.identity from ${t('object')} o where o.kind = 'view' and ('view ' || o.identity) <> all(p_script) order by o.identity);
        while cardinality(v_views) > 0 loop
            v_left := array[]::text[];
            foreach v_name in array v_views loop
                begin
                    -- What went before a part, or by hand, is only taken out of the ledger.
                    if pg_temp.migace_object_exists('view', v_name, v_name, null) then
                        execute format('drop view %s', pg_temp.migace_qualified(v_name));
                    end if;
                    perform pg_temp.migace_dropped('view', v_name);
                exception when dependent_objects_still_exist then
                    get stacked diagnostics v_message = message_text, v_detail = pg_exception_detail;
                    v_left := v_left || v_name;
                end;
            end loop;
            if cardinality(v_left) = cardinality(v_views) then
                raise exception using message = v_message || ': ' || replace(v_detail, E'\\n', '; '), errcode = '2BP01';
            end if;
            v_views := v_left;
        end loop;
        for v_row in select o.kind, o.identity from ${t('object')} o where o.kind in ('function', 'procedure') and (o.kind || ' ' || o.identity) <> all(p_script)
                order by o.identity loop
            if pg_temp.migace_object_exists(v_row.kind, split_part(v_row.identity, '(', 1), v_row.identity, null) then
                execute format('drop %s %s', v_row.kind, pg_temp.migace_routine(split_part(v_row.identity, '(', 1), v_row.identity));
            end if;
            perform pg_temp.migace_dropped(v_row.kind, v_row.identity);
        end loop;
`;
}

/**
 * In a script with phases, before the snippets: the phase finish drops the views, functions, procedures and triggers
 * that the script no longer has before its parts run. One of them may use a column that a finish part drops, and
 * PostgreSQL refuses to drop a column that a view or a function with a body in SQL uses. The script of a project
 * that never had an object leaves them all alone, here as at its end.
 */
function goneObjectSections(plan: Plan): Section[] {
    if (!plan.ha || (plan.objects.length === 0 && !plan.shippedObjects)) {
        return [];
    }
    return [statement(`select pg_temp.migace_objects_gone(${objectList(plan)})`)];
}

/** The objects of the script, as the ledger names them. A list without any is an empty array: null would compare with nothing. */
function objectList(plan: Plan): string {
    return plan.objects.length === 0 ? 'array[]::text[]' : list(plan.objects.map(object => `${object.kind} ${object.identity}`));
}

/**
 * In a dry run of a script with phases, every line about a part ends with the phase of the part: a program that reads
 * the lines, such as the command status of a runner, sorts the parts by it. A run says nothing of the kind.
 */
function inPhaseOfADryRun(ha: boolean): string {
    return ha ? `case when ${DRY} then format(' (phase %s)', current_setting('migace.part_phase')) else '' end` : "''";
}

/** What an install would do, for the words of a dry run: the statements of `schema/` and its objects, each with its number. */
function dryInstall(plan: Plan): string {
    const count = (number: number, one: string, many: string) => `${number} ${number === 1 ? one : many}`;
    return `${count(plan.install.length, 'statement', 'statements')} of schema/, create ${count(plan.objects.length, 'view, function, procedure or trigger', 'views, functions, procedures and triggers')}`;
}

/** A function or a procedure gets its new body without being dropped: `create` becomes `create or replace`. */
function orReplace(object: PlanObject): string | undefined {
    if (object.kind !== 'function' && object.kind !== 'procedure') {
        return undefined;
    }
    return object.sql.replace(/^((?:\s*--[^\n]*\n)*\s*create)(?!\s+or\s+replace\b)/i, '$1 or replace');
}

/** The functions and procedures of the script, as a JSON text: one that had to go before a part comes back at the end of the run. */
function routinesOf(plan: Plan): string {
    return JSON.stringify(plan.objects.filter(object => object.kind === 'function' || object.kind === 'procedure').map(object => `${object.kind} ${object.identity}`));
}

/** The views of the script, as a JSON text: a view that had to go for another reason is created again from it. */
function viewsOf(plan: Plan): string {
    const views = plan.objects.filter(object => object.kind === 'view');
    return JSON.stringify(Object.fromEntries(views.map(view => [view.name, { sql: view.sql, checksum: view.checksum, extras: view.extras }])));
}

function partSections(snippet: PlanSnippet, part: PlanPart): Section[] {
    const when = part.when ? [part.when] : [];
    const identity = `${literal(snippet.uid)}, ${literal(snippet.name)}, ${literal(part.name)}, ${literal(part.checksum)}`;
    if (part.retired !== undefined) {
        return [statement(`select pg_temp.migace_retired(${identity}, ${literal(part.retired)}, ${list(part.formerNames ?? [])})`)];
    }
    const conditions = (checks: PlanCondition[]) => `${list(checks.map(check => check.sql))}, ${list(checks.map(check => check.text))}`;
    const label = `${snippet.name}, part ${part.name}`;
    const former = list(part.formerNames ?? []);
    const doc = textOfLines(aboutPart(part));
    // A part that stops the run has no statement. It is one step that fails with the message of the author.
    const steps: Array<PlanStep | undefined> = part.stop === undefined ? part.steps : [undefined];
    // A part of the phase start can end with steps of the phase finish: the script says so around them.
    const ownPhase = part.phase ?? 'start';
    const phaseOf = (index: number) => steps[index]?.phase ?? ownPhase;
    // The first step of a part knows how each of its steps is undone: a part that starts again begins with that.
    const undo = steps.some(step => step?.undo !== undefined) ? `, array[${steps.map(step => literal(step?.undo)).join(', ')}]::text[]` : '';
    return steps.flatMap((step, index): Section[] => [
        ...(index > 0 && phaseOf(index) !== phaseOf(index - 1) ? [partsOfPhase(phaseOf(index))] : []),
        ...stepSections(step, index),
        ...(index === steps.length - 1 && phaseOf(index) !== ownPhase ? [partsOfPhase(ownPhase)] : []),
    ]);

    function stepSections(step: PlanStep | undefined, index: number): Section[] {
        const position = `${index + 1}, ${steps.length}`;
        const undone = index === 0 ? undo : '';
        const before = `${conditions(when)},\n    ${conditions(part.verifyBefore)}`;
        const after = conditions(part.verifyAfter);
        const range = part.expectRows ? `${part.expectRows.min}, ${part.expectRows.max ?? 'null'}, ${literal(part.expectRows.text)}` : 'null, null, null';
        if (part.batch && step) {
            const batch = part.batch;
            // The start of the try is committed on its own; the batch commits after every portion, so it is sent outside a transaction.
            return [
                { kind: 'statement', label, sql: `select pg_temp.migace_begin(${identity}, ${position},\n    ${literal(step.sql)},\n    ${before},\n    null, ${former}, ${doc}${undone})` },
                {
                    kind: 'statement', label,
                    sql: `call pg_temp.migace_batch(${identity}, ${position},\n    ${literal(step.sql)},\n    ${literal(batch.before)}, ${literal(batch.after)},\n    ` +
                        `${literal(batch.table)}, ${literal(batch.column)}, ${literal(batch.key)}, ${batch.size},\n    ${after})`,
                },
            ];
        }
        if (step?.outsideTransaction) {
            return [
                { kind: 'guard', sql: `select pg_temp.migace_begin(${identity}, ${position},\n    ${literal(step.sql)},\n    ${before},\n    ${literal(step.cleanup)}, ${former}, ${doc}${undone === '' ? ', null' : undone}, true)` },
                { kind: 'statement', sql: step.sql, label },
                statement(`select pg_temp.migace_outside_end(${identity}, ${position},\n    ${after})`),
            ];
        }
        // A dry run says what the old column of a rename would take with it. It stands behind the step, which says first whether the part would run.
        const renamed = step?.renamed === undefined ? [] : [{
            kind: 'statement' as const, label,
            sql: `select pg_temp.migace_would_lose(${identity}, ${literal(step.renamed.table)}, ${literal(step.renamed.from)}, ${literal(step.renamed.to)}, ${list(step.renamed.carried)})\nwhere ${DRY}`,
        }];
        // The start of the try is committed on its own, before the statement runs: a try that never ends still leaves its row.
        return [
            { kind: 'statement', label, sql: `select pg_temp.migace_begin(${identity}, ${position},\n    ${literal(step?.sql)},\n    ${before},\n    null, ${former}, ${doc}${undone})` },
            { kind: 'statement', label, sql: `select pg_temp.migace_step(${identity}, ${position},\n    ${literal(step?.sql)},\n    ${after},\n    ${literal(part.stop)}, ${list([...(step?.columns ?? []), ...(step?.tables ?? []), ...(step?.creates ?? []).map(created => `+${created}`)])}, ${range}${step?.strings ? `, ${literal(step.strings)}` : ''})` },
            ...renamed,
        ];
    }
}

/** The time zone that a run sets for its session: UTC, unless the project names another one. */
export const RUN_TIME_ZONE = 'UTC';
const timeZoneOf = (plan: Plan) => plan.timeZone ?? RUN_TIME_ZONE;

/** What a run says on a server that only reads. */
const REPLICA = 'This server only reads: it is a replica, and a migration needs the primary, the server that takes writes. Nothing was changed and nothing was locked. Connect to the primary and start the run again. Its address is often the service whose name ends in -rw, or the port of the primary where a proxy has two.';
/** What a run says when a statement finds itself in another session than the one in which the run began. */
const ANOTHER_SESSION = 'This statement reached another session of the database than the statements before it: a pooler or a proxy stands between this run and the server. What the run did before is recorded, and nothing is half done by this. Connect to the server itself and start the run again.';

/**
 * True in a statement that is in the session in which the run began: the first statements of a script note the process
 * number of that session in it, and a session of a pool that the run strays into has no such note, or another one.
 */
const HERE = "coalesce(current_setting('migace.session_pid', true), '') = pg_backend_pid()::text";

/** True in a session that holds a lock of a run at this moment, as the server says. */
const HOLDS_A_LOCK = `exists (select 1 from pg_locks l where l.locktype = 'advisory' and l.granted and l.pid = pg_backend_pid()
        and l.classid = 1296648001 and l.objsubid = 1 and l.database = (select oid from pg_database where datname = current_database()))`;

/**
 * True where the session is the one of the run, the run took its lock there, and the session holds a lock of a run at
 * this moment, as the server says: a note in the session can be one that an earlier run left there, when its last
 * statements went elsewhere, and a lock that the session held before the run belongs to another run. Everything that a
 * run sets for its session and that could harm another client of it is set under this condition, in the same
 * statement: so a session with such a setting always holds a lock of a run, which every other session can see.
 */
const OWN_SESSION = `${HERE} and coalesce(current_setting('migace.lock_taken', true), '') = 'yes' and ${HOLDS_A_LOCK}`;

/**
 * The sessions in which the settings of a run can have stayed, as a text of their process numbers, for a statement that
 * finds itself in another session than the one of its run: those that hold a lock of a run in this database and do
 * nothing at this moment, and the session of the statement itself where it holds one. Nothing where there is none.
 */
const LEFT_BEHIND = `(select string_agg(distinct l.pid::text, ', ') from pg_locks l left join pg_stat_activity a on a.pid = l.pid
        where l.locktype = 'advisory' and l.granted and l.classid = 1296648001 and l.objsubid = 1
            and l.database = (select oid from pg_database where datname = current_database())
            and (l.pid = pg_backend_pid() or coalesce(a.state, 'idle') <> 'active'))`;

/** The words about the sessions in which the settings of a run stayed; `%s` stands for their process numbers. */
const STAYED = 'The settings of this run stayed in a session of the server that a pooler may hand to an application: the session with the process number %s, which holds the lock of the run. End that session (select pg_terminate_backend(<number>)), and take the address of the server itself for every command of MIG-Ace but check.';

/** What a run says about such sessions, behind its message: an expression of SQL over the text of their numbers. */
const stayedIn = (numbers: string) => `case when ${numbers} is null then '' else format(' ${STAYED}', ${numbers}) end`;

/** The code of the error with which a run ends whose last statements are in another session than the one with its settings. */
const SETTINGS_STAYED = 'MA007';

/**
 * The question whether the session is still the one in which the run began, and the end of the run where it is not.
 * A pooler in transaction mode gives every statement a session that it has free; there the settings of the run are
 * unknown, and so are its functions, which live in the session. A statement of the script cannot say that in words
 * by itself: PostgreSQL refuses it before it runs. So the question is a statement of its own, before every part.
 */
function sessionCheck(label?: string): Section[] {
    return [
        { kind: 'guard', sql: "select coalesce(current_setting('migace.session_pid', true), '') <> pg_backend_pid()::text" },
        { kind: 'statement', label, sql: `do $migace$
declare
    v_left text := ${LEFT_BEHIND};
begin
    -- refusal: another session
    raise exception '%', '${ANOTHER_SESSION}' || ${stayedIn('v_left')};
end
$migace$` },
    ];
}

/** What a run says when a server that only reads refused one of its statements in the middle. */
const READ_ONLY_SERVER = 'This statement reached a server that only reads, a replica: a proxy that sends statements to several servers stands between this run and the primary. What the run did before is recorded, and nothing is half done by this. Connect to the primary itself and start the run again.';
/** The outcome of a run whose statement reached another session or server than its own. As a run that gave up at a lock, it breaks no installation. */
const OTHER_SESSION_OUTCOME = 'another session';

/**
 * The outcome of a run that was refused behind its start: the database is too old for the script, or the phase is not
 * allowed here. Such a run tries no part and no object, and leaves the meta table as it was: what the run before
 * left under the keys of the run, of the phase and of the fingerprint still stands, so the application that is
 * installed starts as before and every move that was allowed is allowed. A refusal before the row of the run exists
 * leaves no row at all.
 */
export const REFUSED_OUTCOME = 'refused';

/**
 * M7.32-AC-02: every way in which a script ends without trying a part or an object, each with what it is. The script
 * has the line `-- refusal: <name>` before the statement of each. A refusal changes nothing in the schema and nothing
 * in the meta table; a test on a server plays every one of them and holds that. A refusal that is added without a
 * line here fails a test of the script.
 */
export const REFUSALS = {
    'another session': 'A statement of the run reached another session than the one in which the run began: a pooler or a proxy stands between.',
    'a replica': 'The server only reads.',
    'a session that a pooler shares': 'The session holds the lock of a run before the run asked for it.',
    'a parameter that is not known': 'The caller gave a parameter that the script does not have.',
    'a setting that migace.parameters does not name': 'A setting of MIG-Ace has a value, and the list of the parameters does not name it.',
    'a parameter without a value': 'The list of the parameters names a parameter that has no value.',
    'a value that a parameter does not take': 'A parameter that takes yes or no, or a phase, has another value.',
    'a dry run without the right for temporary objects': 'A dry run makes temporary functions, and the user may not.',
    'a dry run while a run goes on': 'A dry run waits for nothing.',
    'a dry run on a ledger of an older format': 'A dry run says that a run would bring the ledger to the format of the script first.',
    'a dry run of an install': 'A dry run on an empty schema says what an install would do.',
    'an older script': 'The database has been further than this script.',
    'a database of another history': 'The database is at a release that the script does not know and that does not know the script, or it names another product.',
    'an extension that the database does not have': 'The schema needs an extension that an administrator creates.',
    'a ledger of a newer format': 'A newer version of MIG-Ace has written the ledger.',
    'a script without phases in the middle of a rolling upgrade': 'The database is started at a release and not finished.',
    'a schema with objects and no ledger': 'The schema is not one of MIG-Ace.',
    'an empty schema without install': 'A run installs only with the permission of its caller.',
    'a database that is too old': 'The ledger lacks a snippet that the script has archived.',
    'a phase that is not allowed': 'The phase start or finish does not fit the state of the upgrade.',
    'an upgrade that failed and was not repaired': 'No rolling upgrade starts from what a failed run left.',
} as const;

/** A number of seconds in words, as an expression of SQL: whole seconds below a minute, whole minutes from there on. */
function countedTime(seconds: string): string {
    return `case when (${seconds}) >= 120 then floor((${seconds}) / 60)::bigint::text || ' minutes' when (${seconds}) >= 60 then '1 minute' `
        + `when floor(${seconds})::bigint = 1 then '1 second' else floor(${seconds})::bigint::text || ' seconds' end`;
}

/**
 * What a run or an instance that waits for the lock of a run says about the session that holds it, as an expression
 * of SQL over the state of that session, the seconds since its state changed, and its process: how long it has been
 * idle, and from five minutes on what that may mean. A session that works, and one whose state the user may not
 * read, get no word.
 */
export function holderOfTheLock(state: string, idleSeconds: string, pid: string): string {
    return `case when (${state}) like 'idle%' then format(' The session that holds the lock (process %s) has been idle for %s%s', ${pid}, ${countedTime(idleSeconds)}, `
        + `case when (${idleSeconds}) >= 300 then ': the run may be over, and its lock left behind in a pooler, which keeps a session open when its client has gone. `
        + `This wait goes on. Look at that session, and end it if no run belongs to it.' else '.' end) else '' end`;
}

/** What a run says in a session that holds the lock of a run before the run asked for it. */
const SHARED_SESSION = 'Another run of a migration script works in this same session of the database: the session held the lock of a run before this run asked for it. That happens behind a pooler in transaction mode, which gives every transaction a session that others use too. This run changed nothing. Connect to the server itself, or through a pooler in session mode, and start the run again.';

/** Stands for the schema of the run in the text of a statement, until the statement puts the name in. */
const SCHEMA = '@migace_schema@';
/** The schema of the run, as the first statement of the script stores it. */
const RUN_SCHEMA = "current_setting('migace.run_schema')";
/**
 * The key of the lock of a run: "MIGA" in the upper half, the number of the schema in the lower half.
 * Two schemas of one database never share it.
 */
const LOCK_KEY = `(1296648001::bigint << 32) | quote_ident(${RUN_SCHEMA})::regnamespace::oid::bigint`;

/**
 * A statement that names the tables of the ledger. Their schema is known only when the script runs,
 * so the statement is the text of an `execute`, and the name of the schema is put in first.
 */
function inSchema(sql: string): Section {
    return statement(`do $migace_in_schema$
begin
    execute replace($migace_body$${sql}$migace_body$, '${SCHEMA}', quote_ident(${RUN_SCHEMA}));
end
$migace_in_schema$`);
}

/**
 * For a script with phases, after its functions exist: may this phase run here, and is anything left for it?
 * The caller of the runner may refuse the phase finish right after its mark, such as after a look at the instances
 * that still run. Then the last statement takes the mark back, and the older instances pass their check again.
 */
function phaseSections(): Section[] {
    return [
        statement('select pg_temp.migace_phases()'),
        { kind: 'guard', sql: 'select pg_temp.migace_marked_now()' },
        { kind: 'statement', veto: true, sql: 'select pg_temp.migace_take_back()' },
    ];
}

/** The code of the error with which a run ends on a database that has been further than its script: a runner knows the refusal by it. */
export const FURTHER_CODE = 'MA005';

/**
 * Before a run changes or stores anything: has this database been further than this script? MIG-Ace has no way back,
 * and an older script that ran here would replace the views of the newer release by its own, drop those that only
 * the newer release has, and store its own fingerprint. So the run ends here, for every phase and for a dry run.
 */
function furtherSection(plan: Plan, t: (name: string) => string, ledger: string): Section {
    const uids = [...plan.snippets, ...(plan.archived ?? [])].map(snippet => snippet.uid);
    const fingerprintOfEntry = "substring(each from ' (\\S+)$')";
    const releaseOfEntry = "substring(each from '^(.*) \\S+$')";
    return inSchema(`do $migace$
declare
    v_script text := ${FINGERPRINT_OF_RUN};
    v_release text := ${aboutOfRun('release')};
    -- Every snippet that this script ever had, the archived ones too.
    v_uids text[] := ${uids.length === 0 ? 'array[]::text[]' : list(uids)};
    v_meta jsonb;
    v_phase text;
    v_at text;
    v_database text;
    v_this text;
    v_known text;
    v_snippet text;
    v_message text;
    v_stranger text;
begin
    if current_setting('migace.failed') <> '' or ${ledger} is null then
        return;
    end if;
    select coalesce(jsonb_object_agg(key, value), '{}') into v_meta from ${t('meta')}
    where key in ('format', 'fingerprint', 'fingerprint-before', '${PHASE_STATE}', 'release', 'releases', 'migrated-at', 'name');
    -- The ledger of a newer format is refused by the statement behind this one, with words of its own.
    if (v_meta ->> 'format')::integer > ${LEDGER_FORMAT} then
        return;
    end if;
    v_phase := v_meta ->> '${PHASE_STATE}';
    -- The release that the database is finished at: while a phase finish is on its way, the fingerprint is that of the new release already.
    v_at := case when v_phase like 'finishing %' then v_meta ->> 'fingerprint-before' else v_meta ->> 'fingerprint' end;
    select ${releaseOfEntry} into v_known from unnest(string_to_array(v_meta ->> 'releases', ', ')) as each
    where ${fingerprintOfEntry} = v_script or ${releaseOfEntry} = v_release limit 1;
    -- A release is named with its fingerprint, never alone.
    v_database := coalesce('This database is at ' || ${kindOfBuild("v_meta ->> 'release'")} || ' (' || v_at || coalesce('), migrated on ' || left(v_meta ->> 'migrated-at', 10), ')'),
        'This database holds no fingerprint');
    v_this := '. This script is ' || ${kindOfBuild('coalesce(v_release, v_known)')} || ' (' || v_script;
    if (v_meta ->> 'name') is distinct from ${aboutOfRun('name')} and (v_meta ->> 'name') is not null and ${aboutOfRun('name')} is not null then
        -- The database names another product than the script. A name can change and be missing, so it proves nothing
        -- alone; where both have one, it makes the message plain.
        v_stranger := 'This database belongs to ' || (v_meta ->> 'name') || ': it is at ' || substring(v_database from 21) || v_this || ') of ' || ${aboutOfRun('name')}
            || '. This run changed nothing. Send the script to the database of ' || ${aboutOfRun('name')} || '.';
    elsif v_at = v_script and v_phase like 'started %' then
        -- A rolling upgrade from the release of this script to another one has started. Its phase start leaves what the
        -- database says about its release as it was, so that the instances of this release go on: they check, and do not migrate.
        v_message := v_database || '. An upgrade to a later release has started on it: ' || split_part(v_phase, ' ', 2) || v_this
            || '), the one that the upgrade started from, which is older. This run changed nothing: MIG-Ace has no way back to an older release. '
            || 'Until the phase finish of that upgrade has run, the version of the application that this script belongs to still works on this database: it checks the database and does not migrate it.';
    elsif v_at = v_script and v_phase like 'finishing %' then
        v_message := 'The upgrade of this database to a later release is being finished: ' || split_part(v_phase, ' ', 2) || v_this
            || '), the one that the upgrade started from, which is older. ${NO_WAY_BACK}';
    elsif v_at is distinct from v_script and v_known is not null
            and not exists (select 1 from unnest(string_to_array(${aboutOfRun('releases')}, ', ')) as each where ${fingerprintOfEntry} = v_at) then
        -- The database names the releases that its script knew as older, each with its fingerprint: this script is one of
        -- them, by its fingerprint or by its release. A script that names the fingerprint of the database among the releases
        -- before its own is the newer of the two all the same: a release that took a change of a view back has the script
        -- that an older release had.
        v_message := v_database || v_this || '), which is older. ${NO_WAY_BACK}';
    elsif v_at is distinct from v_script and v_release like 'after %' and (v_meta ->> 'release') not like 'after %'
            and exists (select 1 from unnest(string_to_array(v_meta ->> 'releases', ', ')) as each where ${releaseOfEntry} = substring(v_release from 7))
            and not exists (select 1 from unnest(string_to_array(${aboutOfRun('releases')}, ', ')) as each where ${fingerprintOfEntry} = v_at or ${releaseOfEntry} = v_meta ->> 'release') then
        -- A build after a release, which no release file names: the database is at a release that the build does not know,
        -- and that release names the newest release of the build among those before its own. The release files say it.
        v_message := v_database || v_this || '), which does not know release ' || (v_meta ->> 'release') || ': the database names ' || substring(v_release from 7)
            || ' among the releases before its own, so this build is older, or of a branch that does not have release ' || (v_meta ->> 'release') || '. ${NO_WAY_BACK}';
    else
        -- The ledger has a part done, or a snippet that came with an install, which this script never had: a script
        -- of another line ran here, or a later build of this one.
        select coalesce(
            (select r.snippet_name from ${t('part_run')} r where r.state = 'done' and r.snippet_uid not in ('${INSTALL}', '${OBJECTS}') and r.snippet_uid <> all (v_uids) order by r.id limit 1),
            (select s.name from ${t('snippet')} s where s.state = 'included' and s.uid <> all (v_uids) order by s.name limit 1)) into v_snippet;
        v_message := v_database || v_this || '). This database has run the snippet ' || v_snippet
            || ', which this script does not have. That happens when a later build than this one migrated the database, or when a release of another branch was installed that was not merged into this one. ${NO_WAY_BACK}';
    end if;
    if v_message is null and v_stranger is null and v_at is distinct from v_script and v_release is not null and v_known is null
            and (v_meta ->> 'release') not like 'after %' and (v_meta ->> 'release') is distinct from v_release and v_release is distinct from 'after ' || (v_meta ->> 'release')
            and not exists (select 1 from unnest(string_to_array(${aboutOfRun('releases')}, ', ')) as each where ${releaseOfEntry} = v_meta ->> 'release' or ${fingerprintOfEntry} = v_at) then
        -- Two histories that do not meet: the database is at a release, the script says what it is, neither knows the
        -- other, and the ledger has no snippet that would say more. A script that is sent to the database of another
        -- product says so, and does not say "Nothing to do".
        v_stranger := v_database || v_this || '). The histories of the two do not meet: the script knows no release ' || (v_meta ->> 'release')
            || ', and the database does not name ' || ${kindOfBuild('v_release')} || ' among the releases before its own. '
            || 'So this is the database of another product, or of a line of releases that this script does not come from. This run changed nothing. Send the script to the database that it belongs to.';
    end if;
    if v_stranger is not null then
        -- refusal: a database of another history
        perform set_config('migace.failed', v_stranger, false);
    elsif v_message is not null then
        -- refusal: an older script
        perform set_config('migace.failed', v_message, false), set_config('migace.further', 'yes', false);
    end if;
end
$migace$`);
}

/** What a refused run says to do on a database that has been further than its script. */
const NO_WAY_BACK = 'Start the version of the application that this database is at, or a later one: MIG-Ace has no way back to an older release. This run changed nothing.';

/** What a message calls the build behind a release line, as an expression of SQL over that line: a release, a build after one, or a build that says nothing of the kind. */
function kindOfBuild(release: string): string {
    return `case when (${release}) is null then 'a build without a release' when (${release}) like 'after %' then 'a build after release ' || substring((${release}) from 7) else 'release ' || (${release}) end`;
}

/** What every run does first: the schema, the lock, the ledger, the functions of this session and the row of the run. */
function start(plan: Plan): Section[] {
    const prefix = plan.ledgerPrefix;
    const t = (name: string) => `${SCHEMA}.${prefix}${name}`;
    const ledger = `to_regclass(quote_ident(${RUN_SCHEMA}) || '.${prefix}meta')`;
    const ha = plan.ha !== undefined;
    const parameters = ha ? [...PARAMETERS, PHASE_PARAMETER] : PARAMETERS;
    return [
        // First the primary, then the lock: a replica takes no write, and a run that learned that from its first write
        // would have asked for a lock and made its functions before. So this is asked before anything else.
        statement(`do $migace$
begin
    if pg_is_in_recovery() then
        -- refusal: a replica
        raise exception '${REPLICA}';
    end if;
end
$migace$`),
        // What the run changes in the session, so that the last statements can set it back.
        statement(`select set_config('migace.session_search_path', current_setting('search_path'), false),
    set_config('migace.session_lock_timeout', current_setting('lock_timeout'), false),
    set_config('migace.session_statement_timeout', current_setting('statement_timeout'), false),
    set_config('migace.session_client_check', current_setting('client_connection_check_interval'), false),
    set_config('migace.session_strings', current_setting('standard_conforming_strings'), false),
    set_config('migace.session_time_zone', current_setting('timezone'), false),
    set_config('migace.session_escape_warning', current_setting('escape_string_warning'), false),
    set_config('migace.session_read_only', current_setting('default_transaction_read_only'), false),
    set_config('migace.session_client_messages', current_setting('client_min_messages'), false),
    set_config('migace.session_pid', pg_backend_pid()::text, false),
    set_config('migace.session_saved', 'yes', false)`),
        ...sessionCheck(),
        // The native SQL of a project is read as the project says, whatever the database is set to. A host is told once, where the two differ.
        statement(`do $migace$
begin
    if ${HERE} and current_setting('migace.session_strings') <> '${plan.nativeStrings ?? 'on'}' then
        raise notice 'This database reads a backslash in an ordinary text another way than the project of this script: standard_conforming_strings is % here, and ${plan.nativeStrings ?? 'on'} for the native SQL of the project. The native SQL of the script is read as the project says, not as this database does, and everything else of the run the standard way. No other session of the database is touched. See ${STRINGS_PAGE}', current_setting('migace.session_strings');
    end if;
end
$migace$`),
        // A mistyped parameter is never ignored. The runner names the parameters it sent in migace.parameters, and an
        // administrator with psql does the same: a name must stand in the list and have a value, so a slip in either is found.
        statement(`do $migace$
declare
    v_named text[];
    v_unknown text;
    v_unnamed text[];
    v_empty text;
begin
    select coalesce(array_agg(trim(name)), '{}') into v_named
    from unnest(string_to_array(coalesce(current_setting('migace.parameters', true), ''), ',')) as name where trim(name) <> '';
    select string_agg(format('"%s"', name), ', ') into v_unknown from unnest(v_named) as name where name <> all (${list(parameters)});
    if v_unknown is not null then
        -- refusal: a parameter that is not known
        raise exception 'The parameter % is unknown. The parameters of this script are: ${parameters.join(', ')}.', v_unknown;
    end if;
    select array_agg(name order by position) into v_unnamed from unnest(${list(parameters)}) with ordinality as known (name, position)
    where coalesce(current_setting('migace.' || name, true), '') <> '' and name <> all (v_named);
    if cardinality(v_unnamed) = 1 then
        -- refusal: a setting that migace.parameters does not name
        raise exception 'The setting migace.% has a value, and migace.parameters does not name it. A run takes the parameters that migace.parameters names, separated by commas: add % there, or take the value away. With psql both are given the same way, such as PGOPTIONS="-c migace.parameters=install -c migace.install=yes".', v_unnamed[1], v_unnamed[1];
    elsif v_unnamed is not null then
        -- refusal: a setting that migace.parameters does not name
        raise exception 'The settings % have a value, and migace.parameters does not name them. A run takes the parameters that migace.parameters names, separated by commas: add % there, or take the values away. With psql both are given the same way, such as PGOPTIONS="-c migace.parameters=install -c migace.install=yes".',
            (select string_agg('migace.' || name, case when position = cardinality(v_unnamed) then ' and ' else ', ' end order by position) from unnest(v_unnamed) with ordinality as each (name, position)),
            (select string_agg(name, case when position = cardinality(v_unnamed) then ' and ' else ', ' end order by position) from unnest(v_unnamed) with ordinality as each (name, position));
    end if;
    select name into v_empty from unnest(v_named) as name where coalesce(current_setting('migace.' || name, true), '') = '' limit 1;
    if v_empty is not null then
        -- refusal: a parameter without a value
        raise exception 'The parameter % is named in migace.parameters, and the setting migace.% has no value. Give it one, or take the name out of migace.parameters.', v_empty, v_empty;
    end if;
end
$migace$`),
        // A dry run says so first. It needs what every run needs to make its functions, and says which of the two is missing.
        statement(`do $migace$
declare
    v_given text := coalesce(current_setting('migace.${DRY_RUN_PARAMETER}', true), '');
    v_again text := coalesce(current_setting('migace.${DECIDE_AGAIN_PARAMETER}', true), '');
begin
    if v_given not in ('', 'yes', 'no') then
        -- refusal: a value that a parameter does not take
        raise exception 'The parameter ${DRY_RUN_PARAMETER} is "%". It takes yes or no.', v_given;
    end if;
    if v_again not in ('', 'yes', 'no') then
        -- refusal: a value that a parameter does not take
        raise exception 'The parameter ${DECIDE_AGAIN_PARAMETER} is "%". It takes yes or no.', v_again;
    end if;
    if coalesce(current_setting('migace.install', true), '') not in ('', 'yes', 'no') then
        -- refusal: a value that a parameter does not take
        raise exception 'The parameter install is "%". It takes yes or no.', current_setting('migace.install');
    end if;
    if coalesce(current_setting('migace.replace_objects', true), '') not in ('', 'all') then
        -- refusal: a value that a parameter does not take
        raise exception 'The parameter replace_objects is "%". It takes all.', current_setting('migace.replace_objects');
    end if;
    if coalesce(current_setting('migace.lock_attempts', true), '') !~ '^[0-9]*$' then
        -- refusal: a value that a parameter does not take
        raise exception 'The parameter lock_attempts is "%". It takes a whole number; 0 means that the tries have no limit.', current_setting('migace.lock_attempts');
    end if;
    perform set_config('migace.again', case when v_again = 'yes' then 'yes' else '' end, false);
    perform set_config('migace.dry', case when v_given = 'yes' then 'yes' else '' end, false);
    if v_given <> 'yes' then
        return;
    end if;
    raise notice '${DRY_FIRST_LINE}';
    if not has_database_privilege(current_database(), 'TEMPORARY') then
        -- refusal: a dry run without the right for temporary objects
        raise exception 'A dry run cannot be made with the user %: it has no right for temporary objects in the database %, and a dry run makes temporary functions for its session, as every run does. The owner of the database gives the right with: grant temporary on database % to %', current_user, current_database(), quote_ident(current_database()), quote_ident(current_user);
    end if;
end
$migace$`),
        // A script with phases: the phase of the run, which is all without the parameter.
        ...(ha ? [statement(`do $migace$
declare
    -- The parameter counts when the runner names it. A value that an earlier run left in the session does not.
    v_phase text := case when '${PHASE_PARAMETER}' = any (string_to_array(replace(coalesce(current_setting('migace.parameters', true), ''), ' ', ''), ','))
        then coalesce(nullif(current_setting('migace.${PHASE_PARAMETER}', true), ''), 'all') else 'all' end;
begin
    if v_phase not in ('start', 'finish', 'all') then
        -- refusal: a value that a parameter does not take
        raise exception 'The parameter ${PHASE_PARAMETER} is "%". It takes start, finish or all.', v_phase;
    end if;
    perform set_config('migace.${PHASE_PARAMETER}', v_phase, false), set_config('migace.part_phase', 'start', false), set_config('migace.phase_done', '', false),
        set_config('migace.marked', '', false);
end
$migace$`)] : []),
        // The schema of the run. Its search path is set behind the lock, with the other settings of the session.
        statement("select set_config('migace.run_schema', coalesce(nullif(current_setting('migace.schema', true), ''), current_schema()), false)"),
        statement(`select set_config('migace.failed', '', false), set_config('migace.failed_at', '', false), set_config('migace.refused', '', false), set_config('migace.further', '', false), set_config('migace.gave_up', '', false), set_config('migace.other_session', '', false), set_config('migace.executed', '0', false), set_config('migace.skip', '', false),
    set_config('migace.run', '', false), set_config('migace.try', '', false), set_config('migace.cleanup', '', false), set_config('migace.waited_since', '', false), set_config('migace.mode', '', false),
    set_config('migace.error_code', '', false), set_config('migace.error_message', '', false),
    set_config('migace.dry_stop', '', false), set_config('migace.dry_changed', '', false), set_config('migace.dry_said', '', false),
    set_config('migace.dry_start', '0', false), set_config('migace.dry_finish', '0', false),
    set_config('migace.dry_created', '0', false), set_config('migace.dry_replaced', '0', false), set_config('migace.dry_dropped', '0', false),
    set_config('migace.dry_taken', '0', false), set_config('migace.taken_away', '', false)`),
        ...sessionCheck(),
        // One run at a time. A run that waits here must not hold a transaction open: "create index concurrently" of the run
        // that has the lock waits for every older transaction, and the two would wait for each other. So the wait is a loop
        // that ends its transaction before every pause.
        statement(`do $migace$
declare
    v_said timestamptz;
    v_holder text;
begin
    -- The lock belongs to the session of the run. In a session of a pool it would stay when the run has gone.
    if not (${HERE}) then
        -- refusal: another session
        raise exception '%', '${ANOTHER_SESSION}' || ${stayedIn(LEFT_BEHIND)};
    end if;
    -- A session of its own never holds the lock of a run at this moment. One that a pooler shares with another run
    -- does, and PostgreSQL would give the lock to it a second time. The lock stays with the run that took it. A dry run
    -- is asked too: it says what the run would say.
    if exists (select 1 from pg_locks l where l.locktype = 'advisory' and l.pid = pg_backend_pid() and l.database = (select oid from pg_database where datname = current_database())
            and l.classid = 1296648001 and l.objid = quote_ident(${RUN_SCHEMA})::regnamespace::oid and l.objsubid = 1) then
        -- refusal: a session that a pooler shares
        perform set_config('migace.failed', '${SHARED_SESSION}', false);
        return;
    end if;
    -- A dry run changes nothing, so it does not keep a run away: it takes the lock in the shared form, which a run
    -- that goes on refuses, and then it says so and ends.
    if ${DRY} then
        if not pg_try_advisory_lock_shared(${LOCK_KEY}) then
            -- refusal: a dry run while a run goes on
            perform set_config('migace.failed', format('A run of the migration script is going on in the schema %s. A dry run waits for nothing: start it again when that run has ended.', ${RUN_SCHEMA}), false);
        else
            perform set_config('migace.lock_taken', 'yes', false);
        end if;
        return;
    end if;
    while not pg_try_advisory_lock(${LOCK_KEY}) loop
        if current_setting('migace.waited_since') = '' then
            perform set_config('migace.waited_since', clock_timestamp()::text, false);
            v_said := clock_timestamp();
        elsif clock_timestamp() - v_said >= coalesce(nullif(current_setting('migace.lock_report', true), ''), '${LIMITS.lock_report}')::interval then
            -- The owner's rule is to wait without a limit. So the wait says what it can see of the session that holds the lock.
            v_said := clock_timestamp();
            select coalesce(max(${holderOfTheLock('a.state', 'extract(epoch from clock_timestamp() - a.state_change)', 'l.pid')}), '') into v_holder
            from pg_locks l left join pg_stat_activity a on a.pid = l.pid
            where l.locktype = 'advisory' and l.granted and l.mode = 'ExclusiveLock' and l.database = (select oid from pg_database where datname = current_database())
                and l.classid = 1296648001 and l.objid = quote_ident(${RUN_SCHEMA})::regnamespace::oid and l.objsubid = 1;
            raise notice 'Still waiting for the end of another run of the migration script in the schema %, for %.%', ${RUN_SCHEMA},
                (select ${countedTime("extract(epoch from clock_timestamp() - current_setting('migace.waited_since')::timestamptz)")}), v_holder;
        end if;
        commit;
        perform pg_sleep(0.2);
        commit;
    end loop;
    perform set_config('migace.lock_taken', 'yes', false);
end
$migace$`),
        // What the run sets for its session stands here, behind the lock, and each statement sets it only where it is
        // in the session of the run that holds that lock: a session of a pool that the run strays into gets nothing.
        //
        // A database can be set to read a backslash in an ordinary text as an escape, as PostgreSQL did before 9.1. The
        // script is written the standard way, so its session reads it that way: this statement comes before the first
        // statement with a backslash in a text, and psql follows the value that the server reports. The sessions of
        // the application are not touched.
        statement(`select set_config('standard_conforming_strings', 'on', false) where ${OWN_SESSION}`),
        // A script speaks by notices, and a database or a role can be set to send none: then a dry run would say nothing
        // and end well, and a run would show no part. The session takes notices for the time of the run; one that asks
        // for more than notices keeps what it asked for.
        statement(`select set_config('client_min_messages', 'notice', false)
where ${OWN_SESSION} and current_setting('client_min_messages') in ('warning', 'error')`),
        // PostgreSQL converts a time without a zone with the zone of the session, which a driver sets to that of its
        // computer and psql leaves as the server has it. A run has a zone of its own, so that a statement means the same
        // whoever sends the script: UTC, or the one that the project names. A host is told once, where the session came with another.
        statement(`do $migace$
begin
    if not (${OWN_SESSION}) then
        return;
    end if;
    -- Another zone is one that gives another time: GMT and UTC are two names of one, and so are many others. Two days
    -- of a year, one in each half, tell zones with summer time apart.
    if exists (select 1 from unnest(array[timestamp '2026-01-15 12:00:00', timestamp '2026-07-15 12:00:00']) as day
            where day at time zone current_setting('migace.session_time_zone') <> day at time zone ${literal(timeZoneOf(plan))}) then
        raise notice 'This session came with the time zone %. A run has a time zone of its own, ${timeZoneOf(plan).replace(/'/g, "''")}, so that a statement means the same whoever sends the script; the session has its own again after the run.',
            current_setting('migace.session_time_zone');
    end if;
    perform set_config('timezone', ${literal(timeZoneOf(plan))}, false);
end
$migace$`),
        // The first statement with a backslash in a text: what the plan knows of the views and routines of schema/.
        statement(`select set_config('migace.views', ${literal(viewsOf(plan))}, false), set_config('migace.routines', ${literal(routinesOf(plan))}, false)`),
        // A runner that is killed says nothing, and a server that works on a long statement does not look at its client
        // until the statement ends: the run would hold its lock all that time, and everybody who waits for it would wait.
        // So the server is asked to look once a second. Not every system can: where it cannot, the setting stays.
        statement(`do $migace$
begin
    if ${OWN_SESSION} then
        perform set_config('client_connection_check_interval', '1s', false);
    end if;
exception when others then
    null;
end
$migace$`),
        // The run works in its schema. It sees no other schema except those that the parameter extra_schemas names.
        statement(`select set_config('search_path', (select string_agg(quote_ident(trim(name)), ', ' order by position)
    from unnest(array[${RUN_SCHEMA}] || string_to_array(coalesce(current_setting('migace.extra_schemas', true), ''), ','))
        with ordinality as schemas (name, position)
    where trim(name) <> ''), false)
where ${OWN_SESSION}`),
        // The limits hold for every statement after this one, also for a statement outside a transaction.
        statement(`select set_config('lock_timeout', lock_limit, false), set_config('statement_timeout', statement_limit, false)
from (select coalesce(nullif(current_setting('migace.lock_timeout', true), ''), '${LIMITS.lock_timeout}') as lock_limit,
    coalesce(nullif(current_setting('migace.statement_timeout', true), ''), '${LIMITS.statement_timeout}') as statement_limit) as limits
where ${OWN_SESSION}`),
        furtherSection(plan, t, ledger),
        inSchema(`do $migace$
declare
    v_format integer;
    v_run bigint;
    v_died integer;
    v_missing text;
    v_objects text[];
    v_mode text := 'migrate';${ha ? '' : `
    v_phase text;`}
begin
    if current_setting('migace.failed') <> '' then
        return;
    end if;
    -- A run never creates an extension: that needs rights that the owner of a schema need not have.
    select string_agg(name, ', ' order by position) into v_missing from unnest(${list(plan.extensions)}) with ordinality as extensions (name, position)
    where not exists (select 1 from pg_extension e where e.extname = name);
    if v_missing is not null then
        -- refusal: an extension that the database does not have
        perform set_config('migace.failed', format('The schema needs the extension %s, which this database does not have. ' ||
            'A user who may create extensions creates it once; then run again. This run changes nothing.', v_missing), false);
        return;
    end if;
    if ${ledger} is not null then
        select value::integer into v_format from ${t('meta')} where key = 'format';
        if v_format > ${LEDGER_FORMAT} then
            -- refusal: a ledger of a newer format
            perform set_config('migace.failed', format('The ledger of this database has the format %s. This script knows the format %s and changes nothing. Use the script of a newer version.', v_format, ${LEDGER_FORMAT}), false);
            return;
        end if;
${ha ? '' : `        -- A project can switch rolling upgrades off. A database that the script with phases started and did not finish
        -- holds what only its phase finish takes away, such as the old column of a rename and the trigger of MIG-Ace.
        select value into v_phase from ${t('meta')} where key = 'phase';
        if v_phase like 'started %' or v_phase like 'finishing %' then
            -- refusal: a script without phases in the middle of a rolling upgrade
            perform set_config('migace.failed', format('This database is in the middle of a rolling upgrade: it is started at %s, and the phase finish of that script has not run. ' ||
                'This script has no phases, because the project has no ha.enabled, and it changes nothing here. ' ||
                'Run the phase finish of that script first, which is the script of the project with ha.enabled; then run this one.', split_part(v_phase, ' ', 2)), false);
            return;
        end if;
`}        -- A dry run reads the ledger as it is. A run would bring it to the format of this script first.
        if ${DRY} and v_format < ${LEDGER_FORMAT} then
            perform set_config('migace.dry_stop', 'yes', false);
            -- refusal: a dry run on a ledger of an older format
            perform set_config('migace.failed', format('Dry run: the ledger of this database has the format %s, and a run of this script brings it to the format ${LEDGER_FORMAT} first. What the run would do after that, a dry run cannot say from the ledger as it is. Nothing was changed.', v_format), false);
            return;
        end if;
        -- Format 2 adds the table of the replaceable objects.
        if v_format < 2 then
            create table ${t('object')} (
                kind text not null, identity text not null, checksum text, run_id bigint, installed_at timestamptz, saved_grants text,
                primary key (kind, identity));
            update ${t('meta')} set value = '2' where key = 'format';
        end if;
        -- Format 3 records the rows that a data part changed, and the progress of a batch.
        if v_format < 3 then
            alter table ${t('part_run')} add column rows_changed bigint;
            create table ${t('batch')} (
                snippet_uid text not null, part text not null, last_key text, portions integer not null, rows_changed bigint not null,
                started_at timestamptz not null, ended_at timestamptz, primary key (snippet_uid, part));
            update ${t('meta')} set value = '3' where key = 'format';
        end if;
        -- Format 4 records for every run which script it was.
        if v_format < 4 then
            alter table ${t('run')} add column fingerprint text;
            update ${t('meta')} set value = '4' where key = 'format';
        end if;
        -- Format 5 records for every run which release it was, of which revision and build, and who ran it: the table of runs is the history of the database.
        if v_format < 5 then
            alter table ${t('run')} add column if not exists release text, add column if not exists revision text, add column if not exists built text,
                add column if not exists migace text, add column if not exists db_user text;
            update ${t('meta')} set value = '5' where key = 'format';
        end if;
        if exists (select 1 from ${t('meta')} where key = 'install' and value = 'started') then
            v_mode := 'install';
        end if;
    else
        -- No ledger: an empty schema is installed; a schema with objects is not taken over.
        select array_agg(listed order by listed) into v_objects from (
            select case c.relkind when 'v' then 'view ' when 'm' then 'materialized view ' when 'S' then 'sequence ' else 'table ' end || c.relname as listed
            from pg_class c
            where c.relnamespace = quote_ident(${RUN_SCHEMA})::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'S', 'f')
                and not exists (select 1 from pg_depend d where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype = 'e')
            union all
            select case p.prokind when 'p' then 'procedure ' else 'function ' end || p.proname
            from pg_proc p
            where p.pronamespace = quote_ident(${RUN_SCHEMA})::regnamespace
                and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
            union all
            select 'type ' || y.typname
            from pg_type y
            where y.typnamespace = quote_ident(${RUN_SCHEMA})::regnamespace and y.typtype in ('e', 'd', 'r')
                and not exists (select 1 from pg_depend d where d.classid = 'pg_type'::regclass and d.objid = y.oid and d.deptype = 'e')
        ) as objects;
        if v_objects is not null then
            -- refusal: a schema with objects and no ledger
            perform set_config('migace.failed', format('This schema has objects and no ledger of MIG-Ace: %s%s. ' ||
                'Adopting such a database is not available yet. This run changes nothing.',
                array_to_string(v_objects[1:10], ', '), case when cardinality(v_objects) > 10 then format(' and %s more', cardinality(v_objects) - 10) else '' end), false);
            return;
        end if;
        -- An empty schema is installed only when the caller allows it. An upgrade that is pointed at a wrong, empty
        -- database must not quietly build a new schema, on which the application would start without its data.
        if coalesce(current_setting('migace.install', true), '') <> 'yes' then
            -- refusal: an empty schema without install
            perform set_config('migace.failed', format('The schema %s of the database %s is empty: it has no ledger of MIG-Ace and no table. ' ||
                'This run does not install a new schema there, and changes nothing. ' ||
                'If this is the database that the application is to start on, allow the install: the parameter install=yes, which a runner takes as --install and the Java API as installIfEmpty().',
                ${RUN_SCHEMA}, current_database()), false);
            return;
        end if;
        if ${DRY} then
            perform set_config('migace.dry_stop', 'yes', false);
            -- refusal: a dry run of an install
            perform set_config('migace.failed', format('Dry run: the schema %s is empty, and this run may install. It would run the ${dryInstall(plan)}, and record every snippet as included: no part would run. Nothing was changed.', ${RUN_SCHEMA}), false);
            return;
        end if;
        v_mode := 'install';
        create table ${t('meta')} (key text primary key, value text not null);
        create table ${t('run')} (
            id bigint generated always as identity primary key,
            started_at timestamptz not null, ended_at timestamptz, outcome text not null, fingerprint text,
            release text, revision text, built text, migace text, db_user text);
        create table ${t('snippet')} (uid text primary key, name text not null, state text not null, updated_at timestamptz not null);
        create table ${t('part_run')} (
            id bigint generated always as identity primary key,
            run_id bigint not null, snippet_uid text not null, snippet_name text not null, part text not null,
            step integer not null, steps integer not null, state text not null, sql text, checksum text not null,
            started_at timestamptz not null, ended_at timestamptz,
            error_code text, error_message text, error_detail text, error_context text, rows_changed bigint);
        create index ${prefix}part_run_step on ${t('part_run')} (snippet_uid, part, step);
        create table ${t('log')} (
            id bigint generated always as identity primary key, run_id bigint, at timestamptz not null,
            event text not null, snippet_name text, part text, step integer, message text);
        create table ${t('object')} (
            kind text not null, identity text not null, checksum text, run_id bigint, installed_at timestamptz, saved_grants text,
            primary key (kind, identity));
        create table ${t('batch')} (
            snippet_uid text not null, part text not null, last_key text, portions integer not null, rows_changed bigint not null,
            started_at timestamptz not null, ended_at timestamptz, primary key (snippet_uid, part));
        insert into ${t('meta')} (key, value) values ('install', 'started');
    end if;
    perform set_config('migace.mode', v_mode, false);
    -- A dry run has no run of its own in the ledger: every function of the script that writes knows it by that.
    if ${DRY} then
        return;
    end if;
    insert into ${t('meta')} (key, value) values ('format', '${LEDGER_FORMAT}') on conflict (key) do nothing;
    -- This run holds the lock of the schema, so a run that still says running is over: its session was lost or its
    -- process was stopped. The lock says whether a run is going on; the rows and the marks say where it was.
    update ${t('run')} set outcome = 'interrupted', ended_at = clock_timestamp() where outcome = 'running';
    get diagnostics v_died = row_count;
    insert into ${t('run')} (started_at, outcome, fingerprint, release, revision, built, migace, db_user)
    values (clock_timestamp(), 'running', ${FINGERPRINT_OF_RUN}, ${aboutOfRun('release')}, ${aboutOfRun('revision')}, ${aboutOfRun('built')}, ${aboutOfRun('migace')}, session_user::text) returning id into v_run;
    perform set_config('migace.run', v_run::text, false);
    insert into ${t('log')} (run_id, at, event) values (v_run, clock_timestamp(), 'run started');
    if v_died > 0 then
        insert into ${t('log')} (run_id, at, event, message) values (v_run, clock_timestamp(), 'run before did not end',
            'The run before this one ended without a word: its session was lost, its process was stopped, or it failed where it could record nothing.');
        raise notice 'The run before this one ended without a word: its session was lost, its process was stopped, or it failed where it could record nothing. This run goes on where it stopped.';
    end if;
    if current_setting('migace.waited_since') <> '' then
        insert into ${t('log')} (run_id, at, event, message) values (v_run, clock_timestamp(), 'waited',
            format('waited %s for the lock of another run', clock_timestamp() - current_setting('migace.waited_since')::timestamptz));
    end if;
end
$migace$`),
        ...functions(t, plan.ha, reasonOfChange(plan.snippets), plan.ledgerPrefix).map(sql => sql.includes(SCHEMA) ? inSchema(sql) : statement(sql)),
        ...archivedFunctions(plan),
        // The functions exist: from here on a dry run can write nothing, whatever a mistake of this script would try.
        // PostgreSQL refuses every write of a read-only session; reading, settings of the session and the lock stay possible.
        statement(`select set_config('default_transaction_read_only', 'on', false) where ${DRY} and ${OWN_SESSION}`),
        // A script with phases: is this phase allowed on this database, and is anything left for it?
        ...(ha ? phaseSections() : []),
    ];
}

/** The functions of the script. They exist for this session only, so nothing of MIG-Ace stays in the database but the ledger. */
/**
 * The functions of the script that the questions of MigQL call, which need no ledger. `table … has rows` reads the table
 * with a statement built when it is asked, so that a table that does not exist gives false.
 */
export const QUESTION_FUNCTIONS = [
    `create or replace function pg_temp.migace_has_rows(p_table text) returns boolean language plpgsql as $migace$
declare
    v_found boolean;
begin
    if not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                   where n.nspname = current_schema() and c.relname = p_table and c.relkind in ('r', 'p')) then
        return false;
    end if;
    execute format('select exists (select 1 from %I.%I)', current_schema(), p_table) into v_found;
    return v_found;
end
$migace$`,
];

/** The reasons of the snippets that say why they changed, by `uid`, as a value of the script; nothing for a plan without one. */
function reasonOfChange(snippets: PlanSnippet[]): string {
    const reasons = Object.fromEntries(snippets.filter(each => each.changed !== undefined).map(each => [each.uid, each.changed]));
    return Object.keys(reasons).length === 0 ? '' : `coalesce(', and not run again. Changed: ' || (${literal(JSON.stringify(reasons))}::jsonb ->> p_uid), '')`;
}

function functions(t: (name: string) => string, ha: PlanHa | undefined, changed: string, prefix: string): string[] {
    /** Whether the database holds the fingerprint of the script that runs: by its last run without a failure, and in a script with phases as the release that it is finished at. */
    const HOLDS = `exists (select 1 from ${t('meta')} m where m.key = 'fingerprint' and m.value = ${FINGERPRINT_OF_RUN})`;
    const HOLDS_AS_FINISHED = `exists (select 1 from ${t('meta')} m where m.key = '${PHASE_STATE}' and m.value = 'finished ' || ${FINGERPRINT_OF_RUN})`;
    const identity = 'p_uid text, p_snippet text, p_part text, p_checksum text, p_step integer, p_steps integer';
    const conditions = 'p_when text[], p_when_text text[], p_before text[], p_before_text text[]';
    return [
        ...QUESTION_FUNCTIONS,
        `create or replace function pg_temp.migace_ran(p_uid text, p_names text[]) returns boolean language plpgsql as $migace$
begin
    -- The part may have run under a name it had before.
    return exists (select 1 from ${t('part_run')} r where r.snippet_uid = p_uid and r.part = any(p_names) and r.state = 'done' and r.step = r.steps);
end
$migace$`,
        `create or replace function pg_temp.migace_first_untrue(p_conditions text[]) returns integer language plpgsql as $migace$
declare
    v_true boolean;
begin
    for v_index in 1 .. coalesce(array_length(p_conditions, 1), 0) loop
        execute 'select (' || p_conditions[v_index] || ')' into v_true;
        if v_true is not true then
            return v_index;
        end if;
    end loop;
    return 0;
end
$migace$`,
        // A condition of a part that an earlier script left out can ask for a column or a table that a later release took
        // away. It cannot be asked any more, and what it asked for is gone: the first such condition, with the words of
        // PostgreSQL. Every other error of a condition stays an error.
        `create or replace function pg_temp.migace_gone(p_conditions text[], p_texts text[]) returns text language plpgsql as $migace$
declare
    v_true boolean;
    v_message text;
begin
    for v_index in 1 .. coalesce(array_length(p_conditions, 1), 0) loop
        begin
            execute 'select (' || p_conditions[v_index] || ')' into v_true;
        exception when undefined_column or undefined_table then
            get stacked diagnostics v_message = message_text;
            return 'asks for something that is gone (' || v_message || '): ' || p_texts[v_index];
        end;
    end loop;
    return null;
end
$migace$`,
        `create or replace function pg_temp.migace_log(p_event text, p_snippet text, p_part text, p_step integer, p_message text) returns void language plpgsql as $migace$
begin
    if ${DRY} then
        return;
    end if;
    insert into ${t('log')} (run_id, at, event, snippet_name, part, step, message)
    values (current_setting('migace.run')::bigint, clock_timestamp(), p_event, p_snippet, p_part, p_step, p_message);
end
$migace$`,
        `create or replace function pg_temp.migace_refuse(p_message text) returns void language plpgsql as $migace$
begin
    -- A refusal is no failure of a part: nothing was tried. It ends the run as a failed part does, with its own word in
    -- the log and its own outcome of the run, and without a mark in the meta table.
    perform set_config('migace.failed', p_message, false), set_config('migace.refused', 'yes', false);
    perform pg_temp.migace_log('${REFUSED_OUTCOME}', null, null, null, p_message);
    raise notice 'FAILED: %', p_message;
end
$migace$`,
        `create or replace function pg_temp.migace_record(${identity}, p_state text, p_sql text, p_started timestamptz,
    p_code text, p_message text, p_detail text, p_context text) returns bigint language plpgsql as $migace$
declare
    v_id bigint;
begin
    if ${DRY} then
        return null;
    end if;
    insert into ${t('part_run')} (run_id, snippet_uid, snippet_name, part, step, steps, state, sql, checksum, started_at, ended_at,
        error_code, error_message, error_detail, error_context)
    values (current_setting('migace.run')::bigint, p_uid, p_snippet, p_part, p_step, p_steps, p_state, p_sql, p_checksum, p_started,
        case when p_state = 'started' then null else clock_timestamp() end, p_code, p_message, p_detail, p_context)
    returning id into v_id;
    return v_id;
end
$migace$`,
        // The state of the run, for a reader of the meta table alone, such as the start check of an application. It is
        // written when a part or an object starts, never at the start of the run: a run that finds nothing to do marks
        // nothing. Whether a run is going on is said by its lock; this says where it is, for the messages.
        `create or replace function pg_temp.migace_running(p_snippet text, p_part text) returns void language plpgsql as $migace$
begin
    if ${DRY} then
        return;
    end if;
    insert into ${t('meta')} (key, value) values (${ha ? RUN_STATE_KEY : `'${RUN_STATE}'`}, format('running: %s, part %s', p_snippet, p_part))
    on conflict (key) do update set value = excluded.value;
end
$migace$`,
        `create or replace function pg_temp.migace_start_try(${identity}, p_sql text) returns void language plpgsql as $migace$
begin
    perform set_config('migace.try', pg_temp.migace_record(p_uid, p_snippet, p_part, p_checksum, p_step, p_steps, 'started', p_sql, clock_timestamp(),
        null, null, null, null)::text, false);
    perform pg_temp.migace_log('started', p_snippet, p_part, p_step, null);
    perform pg_temp.migace_running(p_snippet, p_part);
end
$migace$`,
        `create or replace function pg_temp.migace_end_try(p_state text, p_code text, p_message text, p_detail text, p_context text) returns void language plpgsql as $migace$
begin
    if ${DRY} then
        return;
    end if;
    update ${t('part_run')} set state = p_state, ended_at = clock_timestamp(),
        error_code = p_code, error_message = p_message, error_detail = p_detail, error_context = p_context
    where id = current_setting('migace.try')::bigint;
end
$migace$`,
        // A step that fails leaves nothing of its part behind: what the steps before it made goes, the last one first, by
        // the undo that each step names, and the part starts again at its first step. The trigger of a rename that stayed
        // while its copy had stopped made the older version write through it for as long as nobody came back. Not so in
        // the phase finish: there the new version writes what the steps of the phase start made.
        `create or replace function pg_temp.migace_undo_before(p_uid text, p_snippet text, p_part text, p_step integer) returns void language plpgsql as $migace$
declare
    v_undo text[];
    v_message text;
begin
    if ${DRY} or p_step < 2 or coalesce(current_setting('migace.undo', true), '') = ''${ha ? `
            or current_setting('migace.part_phase') = 'finish'` : ''} then
        return;
    end if;
    v_undo := array(select each.value from jsonb_array_elements_text(current_setting('migace.undo')::jsonb) with ordinality as each (value, position) order by each.position);
    begin
        for v_index in reverse least(p_step - 1, cardinality(v_undo)) .. 1 loop
            if v_undo[v_index] is not null then
                execute v_undo[v_index];
            end if;
        end loop;
    exception when others then
        get stacked diagnostics v_message = message_text;
        perform pg_temp.migace_log('not undone', p_snippet, p_part, p_step, v_message);
        raise notice '%, part %: what its steps before had made could not be taken away (%). It stays, and the part goes on at this step when it runs again.', p_snippet, p_part, v_message;
        return;
    end;
    -- The tries up to this one count for nothing from now on: the message names the part and the last of them.
    perform pg_temp.migace_log('undone', p_snippet, p_part, p_step,
        p_uid || ' ' || (select max(r.id) from ${t('part_run')} r where r.snippet_uid = p_uid and r.part = p_part));
    raise notice '%, part %: what its steps before had made is taken away again. The part starts at its first step when it runs again.', p_snippet, p_part;
end
$migace$`,
        `create or replace function pg_temp.migace_fail(${identity}, p_sql text, p_started timestamptz,
    p_code text, p_message text, p_detail text, p_context text) returns void language plpgsql as $migace$
begin
    if current_setting('migace.try') <> '' then
        perform pg_temp.migace_end_try('failed', p_code, p_message, p_detail, p_context);
    else
        perform pg_temp.migace_record(p_uid, p_snippet, p_part, p_checksum, p_step, p_steps, 'failed', p_sql, p_started, p_code, p_message, p_detail, p_context);
    end if;
    -- A server that only reads refused the statement (the error 25006), on a run that began on the primary: the
    -- statement went to a replica. The database is not broken by that, and the run says what stands in its way.
    if p_code = '25006' and not ${DRY} then
        perform set_config('migace.other_session', 'yes', false);
        p_message := '${READ_ONLY_SERVER} PostgreSQL said: ' || p_message;
    end if;
    perform set_config('migace.failed', format('%s, part %s: %s', p_snippet, p_part, p_message), false);
    perform set_config('migace.failed_at', format('%s, part %s', p_snippet, p_part), false);
    perform pg_temp.migace_log('failed', p_snippet, p_part, p_step, p_message);
    raise notice '%, part %: FAILED: %', p_snippet, p_part, p_message ||
        case when current_setting('migace.part_doc') <> '' then chr(10) || 'About this part:' || chr(10) || current_setting('migace.part_doc') else '' end;
    perform pg_temp.migace_undo_before(p_uid, p_snippet, p_part, p_step);
end
$migace$`,
        // A dry run: one line for a part in a phase, at the first of its steps that is left. The condition of a part is
        // asked as the database is now, and only as long as no part before it would run: behind such a part the
        // database would be another one, and what the condition would say then is not known.
        `create or replace function pg_temp.migace_would_run(p_uid text, p_snippet text, p_part text, p_step integer, p_former text[], p_when text[], p_when_text text[])
    returns void language plpgsql as $migace$
declare
    v_phase text := ${ha ? "current_setting('migace.part_phase')" : "''"};
    v_in_phase text := ${inPhaseOfADryRun(ha !== undefined)};
    -- The parts that would run are counted for each phase; a script without phases counts them as those of the phase start.
    v_count text := case when v_phase = 'finish' then 'migace.dry_finish' else 'migace.dry_start' end;
    v_untrue integer;
    v_last text;
begin
    if current_setting('migace.dry_said') = p_uid || '/' || p_part || '/' || v_phase then
        return;
    end if;
    perform set_config('migace.dry_said', p_uid || '/' || p_part || '/' || v_phase, false);
    if p_step = 1 and cardinality(p_when) > 0 then
        if current_setting('migace.dry_changed') = 'yes' then
            perform set_config(v_count, (current_setting(v_count)::integer + 1)::text, false);
            raise notice '%, part %: would be tried: a part before it has not run, so its condition is asked when it runs%', p_snippet, p_part, v_in_phase;
            return;
        end if;
        v_untrue := pg_temp.migace_first_untrue(p_when);
        if v_untrue > 0 then
            -- Not a part to run. The steps behind this one say nothing.
            perform set_config('migace.skip', p_uid || '/' || p_part, false);
            raise notice '%, part %: would be left out as the database is now, because this is not true: %', p_snippet, p_part, p_when_text[v_untrue];
            return;
        end if;
    end if;
    perform set_config('migace.dry_changed', 'yes', false);
    perform set_config(v_count, (current_setting(v_count)::integer + 1)::text, false);
    select r.state into v_last from ${t('part_run')} r where r.snippet_uid = p_uid and r.part = any(array[p_part] || p_former) order by r.id desc limit 1;
    raise notice '%, part %: %', p_snippet, p_part,
        case v_last when 'failed' then 'would run again: it failed at its last try' when 'started' then 'would run again: its last try did not end' else 'would run' end || v_in_phase;
end
$migace$`,
        `create or replace function pg_temp.migace_begin(${identity}, p_sql text, ${conditions}, p_cleanup text, p_former text[], p_doc text, p_undo text[] default null,
    p_outside boolean default false) returns boolean language plpgsql as $migace$
declare
    v_done text;
    v_other bigint;
    v_last text;
    v_decided timestamptz;
    v_by text;
    v_gone text;
    v_portions boolean := false;
    v_undone integer;
    v_taken_away bigint;
    v_untrue integer;
    v_abandoned integer;
    v_started timestamptz := clock_timestamp();
    v_code text;
    v_message text;
    v_detail text;
    v_context text;
begin
    perform set_config('migace.try', '', false);
    -- The notice of a failure of this part repeats its description.
    perform set_config('migace.part_doc', coalesce(p_doc, ''), false);
    -- How each step of this part is undone: a step that fails takes away what the steps before it made. Every part says it with its first step.
    if p_step = 1 then
        perform set_config('migace.undo', coalesce(to_jsonb(p_undo)::text, ''), false);
    end if;
    if current_setting('migace.failed') <> '' then
        return false;
    end if;
    -- An install runs the statements of the schema folder and no snippet; a migration runs no statement of an install.
    if (p_uid = '${INSTALL}') <> (current_setting('migace.mode') = 'install') then
        return false;
    end if;
    -- A snippet that came with the install never runs: its schema is there already.
    if exists (select 1 from ${t('snippet')} s where s.uid = p_uid and s.state = 'included') then
        return false;
    end if;
${ha ? `    -- A run of one phase leaves the parts of the other out.
    if not ${WHOLE_RUN} and current_setting('migace.part_phase') <> current_setting('migace.phase') then
        return false;
    end if;
` : ''}    -- The rows of a part that was renamed keep the name they were written with. The first run that meets them says so once.
    if p_step = 1 and not ${DRY} then
        insert into ${t('log')} (run_id, at, event, snippet_name, part, message)
        select current_setting('migace.run')::bigint, clock_timestamp(), 'renamed', p_snippet, p_part, old
        from unnest(p_former) as old
        where exists (select 1 from ${t('part_run')} r where r.snippet_uid = p_uid and r.part = old)
            and not exists (select 1 from ${t('log')} l where l.event = 'renamed' and l.snippet_name = p_snippet and l.part = p_part and l.message = old);
    end if;
    -- A part whose last step is done is done, whatever number that step had: a part that was edited after it ran, such
    -- as a rename that got the description of its new column later, may have more steps than it had, or fewer.
    select r.checksum into v_done from ${t('part_run')} r
    where r.snippet_uid = p_uid and r.part = any(array[p_part] || p_former) and r.step = r.steps and r.state = 'done' order by r.id desc limit 1;
    if found then
        if p_step = p_steps and v_done <> p_checksum then
            raise notice '%, part %: already done, in another version than this script has (ran %, now %)%', p_snippet, p_part, v_done, p_checksum,
                ${changed === '' ? '' : `(${changed}) || `}${inPhaseOfADryRun(ha !== undefined)};
        elsif p_step = p_steps then
            raise notice '%, part %: already done%', p_snippet, p_part, ${inPhaseOfADryRun(ha !== undefined)};
        end if;
        return false;
    end if;
    -- A part that stopped before its end, and whose text was changed since: what a step of the other text did counts
    -- for nothing, because the same step of this text may do another thing. The part starts again at its first step,
    -- behind the last try that the other text made. Not so an install: there a step is a statement of a file of
    -- schema/, each with a checksum of its own, and an install goes on at the statement that failed.
    select max(r.id) into v_other from ${t('part_run')} r
    where p_uid <> '${INSTALL}' and r.snippet_uid = p_uid and r.part = any(array[p_part] || p_former) and r.checksum <> p_checksum and r.state in (${TRIES});
    -- A step that failed took away what the steps before it had made: the tries up to it count for nothing either.
    select max(substring(l.message from ' (\\d+)$')::bigint) into v_taken_away from ${t('log')} l
    where l.event = 'undone' and l.part = any(array[p_part] || p_former) and l.message like p_uid || ' %';
    if exists (select 1 from ${t('part_run')} r where r.id > coalesce(v_taken_away, 0)
            and r.snippet_uid = p_uid and r.part = any(array[p_part] || p_former) and r.step = p_step and r.state = 'done' and r.id > coalesce(v_other, 0)) then
        return false;
    end if;
    if current_setting('migace.skip') = p_uid || '/' || p_part then
        return false;
    end if;
    -- A script decides a condition once for a database. A part that a run of a script with this fingerprint left out
    -- stays left out, whatever the condition says today: a runner sends nothing to a database that holds the fingerprint
    -- of its script, and psql and the library must not come to another result than the runner. A script with another
    -- fingerprint decides again, and so does a run with the parameter ${DECIDE_AGAIN_PARAMETER}, the word of a person.
    if p_step = 1 and cardinality(p_when) > 0 then
        select r.state, coalesce(r.ended_at, r.started_at), u.fingerprint into v_last, v_decided, v_by from ${t('part_run')} r
        left join ${t('run')} u on u.id = r.run_id
        where r.snippet_uid = p_uid and r.part = any(array[p_part] || p_former) order by r.id desc limit 1;
        if v_last = 'skipped' and v_by = ${FINGERPRINT_OF_RUN} and current_setting('migace.again') <> 'yes' then
            perform set_config('migace.skip', p_uid || '/' || p_part, false);
            raise notice '%, part %: left out by its condition, decided on %', p_snippet, p_part, to_char(v_decided, 'YYYY-MM-DD') || ${inPhaseOfADryRun(ha !== undefined)};
            return false;
        end if;
        -- A part that an earlier script left out, and whose condition asks for a column or a table that is gone since:
        -- the condition counts as not true, and the part stays left out. A part that no script has decided yet gets the
        -- error of PostgreSQL, so that a typing mistake is seen. A dry run asks only as long as no part before it would run.
        if v_last = 'skipped' and not (${DRY} and current_setting('migace.dry_changed') = 'yes') then
            v_gone := pg_temp.migace_gone(p_when, p_when_text);
        end if;
        if v_gone is not null then
            perform set_config('migace.skip', p_uid || '/' || p_part, false);
            if ${DRY} then
                raise notice '%, part %: would be left out as before: its condition %', p_snippet, p_part, v_gone;
                return false;
            end if;
            perform pg_temp.migace_record(p_uid, p_snippet, p_part, p_checksum, p_step, p_steps, 'skipped', null, v_started, null, 'when ' || v_gone, null, null);
            perform pg_temp.migace_log('skipped', p_snippet, p_part, p_step, 'when ' || v_gone);
            raise notice '%, part %: left out as before: its condition %', p_snippet, p_part, v_gone;
            return false;
        end if;
    end if;
    -- A dry run says what this step would do, and starts no try: the statement behind it finds none and does nothing.
    if ${DRY} then
        perform pg_temp.migace_would_run(p_uid, p_snippet, p_part, p_step, p_former, p_when, p_when_text);
        return false;
    end if;
    -- The portions that another text of the part made: the text of the script starts at the first row.
    if p_step = 1 and v_other is not null and not exists (select 1 from ${t('part_run')} r
            where r.snippet_uid = p_uid and r.part = any(array[p_part] || p_former) and r.id > v_other and r.state in (${TRIES})) then
        delete from ${t('batch')} b where b.snippet_uid = p_uid and b.part = any(array[p_part] || p_former) and b.portions > 0;
        v_portions := found;
    end if;
    -- The conditions are decided before the first step only. A part that has started has to end, and so has a batch:
    -- its portions have changed what the conditions look at.
    if p_step = 1 and not exists (select 1 from ${t('batch')} b where b.snippet_uid = p_uid and b.part = p_part) then
        begin
            v_untrue := pg_temp.migace_first_untrue(p_when);
            if v_untrue > 0 then
                perform set_config('migace.skip', p_uid || '/' || p_part, false);
                perform pg_temp.migace_record(p_uid, p_snippet, p_part, p_checksum, p_step, p_steps, 'skipped', null, v_started,
                    null, 'when is not true: ' || p_when_text[v_untrue], null, null);
                perform pg_temp.migace_log('skipped', p_snippet, p_part, p_step, 'when is not true: ' || p_when_text[v_untrue]);
                raise notice '%, part %: skipped, because this is not true: %', p_snippet, p_part, p_when_text[v_untrue];
                return false;
            end if;
            v_untrue := pg_temp.migace_first_untrue(p_before);
            if v_untrue > 0 then
                raise exception using message = 'verify-before is not true: ' || p_before_text[v_untrue], errcode = 'MA002';
            end if;
        exception when others then
            get stacked diagnostics v_code = returned_sqlstate, v_message = message_text, v_detail = pg_exception_detail, v_context = pg_exception_context;
            perform pg_temp.migace_fail(p_uid, p_snippet, p_part, p_checksum, p_step, p_steps, p_sql, v_started, v_code, v_message, v_detail, v_context);
            return false;
        end;
    end if;
    -- A try that started and never ended: its session, the server or the computer ended in the middle.
    update ${t('part_run')} r set state = 'abandoned', ended_at = clock_timestamp()
    where r.snippet_uid = p_uid and r.part = any(array[p_part] || p_former) and r.step = p_step and r.state = 'started';
    get diagnostics v_abandoned = row_count;
    if v_abandoned > 0 then
        perform pg_temp.migace_log('abandoned', p_snippet, p_part, p_step, format('%s earlier try did not end', v_abandoned));
    end if;
    -- Before a statement outside a transaction is tried again, what the try before left goes: a try that did not end,
    -- and one that failed, where what it left could not go at once, because another session held the table.
    if p_cleanup is not null and exists (select 1 from ${t('part_run')} r
            where r.snippet_uid = p_uid and r.part = any(array[p_part] || p_former) and r.step = p_step and r.state in ('abandoned', 'failed')) then
        execute p_cleanup;
    end if;
    -- The part starts again with another text than it had. What the steps of the other text did is undone first, the
    -- last step first: a constraint goes before the index that it took, a trigger before its function. A step is
    -- undone by what the step of that number says in this script, which names the same things where a repair kept the names.
    select max(r.step) into v_undone from ${t('part_run')} r
    where r.snippet_uid = p_uid and r.part = any(array[p_part] || p_former) and r.state = 'done' and r.id <= v_other and r.id > coalesce(v_taken_away, 0);
    if p_step = 1 and (v_portions or v_undone is not null) then
        select format('ran %s, now %s', r.checksum, p_checksum) into v_message from ${t('part_run')} r where r.id = v_other;
        perform pg_temp.migace_log('starts again', p_snippet, p_part, p_step, v_message);
        raise notice '%, part %: starts again at its first step: it stopped before its end in another version than this script has (%)', p_snippet, p_part, v_message;
        begin
            for v_index in reverse least(coalesce(v_undone, 0), coalesce(cardinality(p_undo), 0)) .. 1 loop
                if p_undo[v_index] is not null then
                    execute p_undo[v_index];
                end if;
            end loop;
        exception when others then
            get stacked diagnostics v_code = returned_sqlstate, v_message = message_text, v_detail = pg_exception_detail, v_context = pg_exception_context;
            perform pg_temp.migace_fail(p_uid, p_snippet, p_part, p_checksum, p_step, p_steps, p_sql, v_started, v_code,
                'what the text of before left cannot be taken away: ' || v_message, v_detail, v_context);
            return false;
        end;
    end if;
    perform pg_temp.migace_start_try(p_uid, p_snippet, p_part, p_checksum, p_step, p_steps, p_sql);
    if p_outside then
        perform pg_temp.migace_outside_begin(p_snippet, p_part, p_step, p_cleanup);
    end if;
    return true;
end
$migace$`,
        // A statement outside a transaction is a statement of the script itself: no function can try it again, and a
        // script that psql runs has no loop. So it waits once, with the patience of all the tries: without a limit by
        // default, because waiting is no failure. An index that is built while the application writes waits at its end
        // for every transaction of the database that began before it, and its lock lets everybody read and write, so
        // the wait holds nobody up; a new try would build the whole index again. Who it waits for can only be said
        // before it starts: a session that waits in one statement says nothing.
        `create or replace function pg_temp.migace_outside_begin(p_snippet text, p_part text, p_step integer, p_cleanup text) returns void language plpgsql as $migace$
declare
    v_attempts integer := pg_temp.migace_setting('lock_attempts', '${LIMITS.lock_attempts}')::integer;
    v_patience interval := v_attempts * pg_temp.migace_setting('lock_timeout', '${LIMITS.lock_timeout}')::interval
        + greatest(v_attempts - 1, 0) * pg_temp.migace_setting('lock_pause', '${LIMITS.lock_pause}')::interval;
    v_older text := pg_temp.migace_older();
begin
    perform set_config('migace.cleanup', coalesce(p_cleanup, ''), false),
        set_config('lock_timeout', case when v_attempts = 0 then '0' else (extract(epoch from v_patience) * 1000)::bigint || 'ms' end, false);
    if v_older is not null then
        perform pg_temp.migace_log('waits for', p_snippet, p_part, p_step, v_older);
        raise notice '%, part %: this statement runs outside a transaction and waits for every transaction of this database that began before it, also for one that never touches the table. Open now: %. It waits %.',
            p_snippet, p_part, v_older, case when v_attempts = 0 then 'without a limit' else 'for at most ' || current_setting('lock_timeout') end;
    end if;
end
$migace$`,
        // The sessions of the database that have a transaction open, as far as the user of the run may see them. The
        // text of their statements is not read: it can hold data of persons.
        `create or replace function pg_temp.migace_older() returns text language sql as $migace$
    select string_agg(format('process %s, user %s, application %s, since %s', a.pid, coalesce(a.usename::text, 'unknown'), coalesce(nullif(a.application_name, ''), 'unknown'),
        coalesce(to_char(a.xact_start at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS "UTC"'), 'unknown')), '; ' order by a.xact_start, a.pid)
    from pg_stat_activity a
    where a.datname = current_database() and a.pid <> pg_backend_pid() and (a.backend_xmin is not null or a.backend_xid is not null)
$migace$`,
        `create or replace function pg_temp.migace_setting(p_name text, p_default text) returns text language plpgsql as $migace$
begin
    return coalesce(nullif(current_setting('migace.' || p_name, true), ''), p_default);
end
$migace$`,
        `create or replace function pg_temp.migace_blockers() returns text language plpgsql as $migace$
declare
    v_blockers text;
begin
    -- Who holds a lock on a table of the schema. The text of their statements is not read: it can hold data of persons.
    select string_agg(format('%s: process %s, user %s, application %s, %s since %s', c.relname, l.pid, coalesce(a.usename::text, 'unknown'),
            coalesce(nullif(a.application_name, ''), 'unknown'), l.mode, coalesce(a.xact_start::text, 'unknown')), '; ' order by c.relname, l.pid, l.mode)
    into v_blockers
    from pg_locks l join pg_class c on c.oid = l.relation join pg_namespace n on n.oid = c.relnamespace
    left join pg_stat_activity a on a.pid = l.pid
    where l.granted and l.pid <> pg_backend_pid() and l.locktype = 'relation' and c.relkind in ('r', 'p') and n.nspname = ${RUN_SCHEMA}
        -- pg_locks shows every database of the server, and a copy of a database has the same numbers for its tables.
        and l.database = (select d.oid from pg_database d where d.datname = current_database());
    return v_blockers;
end
$migace$`,
        // How long a portion waits for a row: half of the time after which PostgreSQL looks for a deadlock, whatever the
        // lock limit of the run is, so that a portion is gone before the server ends one of the two sessions.
        `create or replace function pg_temp.migace_portion_wait() returns text language sql as $migace$
    select greatest((extract(epoch from current_setting('deadlock_timeout')::interval) * 500)::integer, 1) || 'ms'
$migace$`,
        // The pause after a portion that gave way: short, and longer with each try in a row, up to the pause of the run.
        `create or replace function pg_temp.migace_portion_pause(p_attempt integer) returns interval language sql as $migace$
    select least(interval '50 milliseconds' * power(2, least(p_attempt, 20) - 1), pg_temp.migace_setting('lock_pause', '${LIMITS.lock_pause}')::interval)
$migace$`,
        `create or replace procedure pg_temp.migace_batch(${identity}, p_sql text, p_head text, p_tail text, p_table text, p_column text, p_key text, p_size integer,
    p_after text[], p_after_text text[]) language plpgsql as $migace$
declare
    v_started timestamptz := clock_timestamp();
    v_attempts integer := pg_temp.migace_setting('lock_attempts', '${LIMITS.lock_attempts}')::integer;
    v_attempt integer;
    v_size integer := p_size;
    v_type text;
    v_from text;
    v_to text;
    v_rows bigint;
    v_portions integer;
    v_total bigint;
    v_untrue integer;
    v_code text;
    v_message text;
    v_detail text;
    v_context text;
begin
    if current_setting('migace.try') = '' then
        return;
    end if;
    begin
        -- Every row must be in exactly one portion: the key is unique and not null.
        select format_type(a.atttypid, a.atttypmod) into v_type
        from pg_attribute a
        where a.attrelid = p_table::regclass and a.attname = (parse_ident(p_column))[1] and a.attnotnull
            and exists (select 1 from pg_index i where i.indrelid = a.attrelid and i.indisunique and i.indnkeyatts = 1 and i.indkey[0] = a.attnum and i.indpred is null);
        if v_type is null then
            raise exception using errcode = 'MA004',
                message = format('batch: the column %s of the table %s must be unique and not null, so that every row is in exactly one portion', p_column, p_table);
        end if;
        select b.last_key, b.portions, b.rows_changed into v_from, v_portions, v_total from ${t('batch')} b where b.snippet_uid = p_uid and b.part = p_part;
        if not found then
            insert into ${t('batch')} (snippet_uid, part, last_key, portions, rows_changed, started_at) values (p_uid, p_part, null, 0, 0, clock_timestamp());
            v_portions := 0;
            v_total := 0;
        end if;
    exception when others then
        get stacked diagnostics v_code = returned_sqlstate, v_message = message_text, v_detail = pg_exception_detail, v_context = pg_exception_context;
        perform pg_temp.migace_fail(p_uid, p_snippet, p_part, p_checksum, p_step, p_steps, p_sql, v_started, v_code, v_message, v_detail, v_context);
        return;
    end;
    commit;
    -- One portion is the next rows of the table in the order of the key. Each is saved with its progress, so a run that stops continues after it.
    loop
        v_attempt := 0;
        loop
            v_attempt := v_attempt + 1;
            begin
                -- A portion holds rows that the application may ask for while it holds a row of the portion. It gives
                -- way before PostgreSQL looks for a deadlock and ends one of the two, so it is never the one that is ended.
                perform set_config('lock_timeout', pg_temp.migace_portion_wait(), true);
                -- The last row of the ordered selection: every type that can be ordered has one, and not every one has a max, such as uuid.
                -- The text has a name of its own: "order by k" would take a result column of that name, and order the keys as texts.
                execute format('select k::text as last_key from (select %s as k from %s where %s order by %s limit %s) as portion order by k desc limit 1', p_column, p_table,
                    case when v_from is null then 'true' else format('%s > %L::%s', p_column, v_from, v_type) end, p_column, v_size) into v_to;
                if v_to is not null then
                    execute p_head || case when v_from is null then '' else format('%s > %L::%s and ', p_key, v_from, v_type) end
                        || format('%s <= %L::%s', p_key, v_to, v_type) || p_tail;
                    get diagnostics v_rows = row_count;
                    update ${t('batch')} set last_key = v_to, portions = portions + 1, rows_changed = rows_changed + v_rows
                    where snippet_uid = p_uid and part = p_part;
                end if;
                exit;
            exception
                when lock_not_available then
                    if not pg_temp.migace_lock_attempt(p_uid, p_snippet, p_part, p_checksum, p_step, p_steps, p_sql, v_started, v_attempt, v_attempts,
                        '55P03', pg_temp.migace_portion_wait(), pg_temp.migace_portion_pause(v_attempt)) then
                        return;
                    end if;
                    -- A smaller portion holds fewer rows for a shorter time, and meets the application less.
                    v_size := greatest(v_size / 2, 1);
                when others then
                    get stacked diagnostics v_code = returned_sqlstate, v_message = message_text, v_detail = pg_exception_detail, v_context = pg_exception_context;
                    perform pg_temp.migace_fail(p_uid, p_snippet, p_part, p_checksum, p_step, p_steps, p_sql, v_started, v_code, v_message, v_detail, v_context);
                    return;
            end;
        end loop;
        exit when v_to is null;
        v_portions := v_portions + 1;
        v_total := v_total + v_rows;
        raise notice '%, part %: portion %, % so far', p_snippet, p_part, v_portions, pg_temp.migace_count(v_total, 'row');
        commit;
        v_from := v_to;
        v_size := least(v_size * 2, p_size);
    end loop;
    begin
        v_untrue := pg_temp.migace_first_untrue(p_after);
        if v_untrue > 0 then
            raise exception using message = 'verify-after is not true: ' || p_after_text[v_untrue], errcode = 'MA002';
        end if;
        update ${t('batch')} set ended_at = clock_timestamp() where snippet_uid = p_uid and part = p_part;
        update ${t('part_run')} set rows_changed = v_total where id = current_setting('migace.try')::bigint;
        perform pg_temp.migace_end_try('done', null, null, null, null);
        perform pg_temp.migace_log('done', p_snippet, p_part, p_step, format('in %s, %s', pg_temp.migace_count(v_portions, 'portion'), pg_temp.migace_count(v_total, 'row')));
    exception when others then
        get stacked diagnostics v_code = returned_sqlstate, v_message = message_text, v_detail = pg_exception_detail, v_context = pg_exception_context;
        perform pg_temp.migace_fail(p_uid, p_snippet, p_part, p_checksum, p_step, p_steps, p_sql, v_started, v_code, v_message, v_detail, v_context);
        return;
    end;
    perform set_config('migace.executed', (current_setting('migace.executed')::integer + 1)::text, false);
    raise notice '%, part %: done', p_snippet, p_part;
end
$migace$`,
        `create or replace function pg_temp.migace_count(p_number bigint, p_thing text) returns text language sql immutable as $migace$
    select p_number || ' ' || p_thing || case when p_number = 1 then '' else 's' end
$migace$`,
        // A try that got no lock: who holds it, what to record, and whether the limit of tries is reached. It says that
        // the step waits when the waiting starts and then as often as lock_report says, not with every try.
        // \`p_code\` is the code of PostgreSQL for the try: no lock within the limit, or the victim of a deadlock, which is
        // the same to a run: somebody else was in the way, and nothing is wrong. \`p_within\` is the limit of the try
        // where it is not the one of the session, as for a portion.
        `create or replace function pg_temp.migace_no_lock(p_label text, p_attempt integer, p_attempts integer, p_code text default '55P03', p_within text default null,
    out o_message text, out o_detail text, out o_give_up boolean)
    language plpgsql as $migace$
declare
    v_locked text;
    v_waited interval;
    v_within text := coalesce(p_within, current_setting('lock_timeout'));
    v_what text := case when p_code = '40P01' then 'ended by PostgreSQL in a deadlock with another session' else 'no lock within ' || v_within end;
begin
    o_detail := pg_temp.migace_blockers();
    select string_agg(distinct split_part(blocker, ':', 1), ', ') into v_locked from unnest(string_to_array(o_detail, '; ')) as blocker;
    o_give_up := p_attempt = p_attempts;
    if o_give_up then
        o_message := format('%s in %s. Locked by another session: %s. Nothing is wrong with the database: start the same run again when the table is free.',
            v_what, case when p_attempts = 1 then '1 try' else p_attempts || ' tries' end, coalesce(v_locked, 'unknown'));
        return;
    end if;
    o_message := format('%s, attempt %s %s. Locked by another session: %s',
        v_what, p_attempt, case when p_attempts = 0 then 'without a limit' else 'of ' || p_attempts end, coalesce(v_locked, 'unknown'));
    if p_attempt = 1 then
        -- The waiting began with the first try, which has just ended.
        perform set_config('migace.lock_since', (clock_timestamp() - v_within::interval)::text, false), set_config('migace.lock_said', '', false);
    end if;
    v_waited := clock_timestamp() - current_setting('migace.lock_since')::timestamptz;
    -- Said with the first try of a step, whose pause is long, and then as often as lock_report says. A portion gives way
    -- many times in a second, and says so once it has waited for a second.
    if current_setting('migace.lock_said') = '' then
        if p_within is null or v_waited >= interval '1 second' then
            perform set_config('migace.lock_said', clock_timestamp()::text, false);
            raise notice '%: waiting for a lock. Held by another session: %. Each try takes at most %; tries: %.', p_label, coalesce(o_detail, 'unknown'),
                v_within, case when p_attempts = 0 then 'without a limit' else p_attempts::text end;
        end if;
    elsif clock_timestamp() - current_setting('migace.lock_said')::timestamptz >= pg_temp.migace_setting('lock_report', '${LIMITS.lock_report}')::interval then
        perform set_config('migace.lock_said', clock_timestamp()::text, false);
        raise notice '%: still waiting for a lock, for %. Held by another session: %.', p_label,
            case when v_waited < interval '2 minutes' then pg_temp.migace_count(extract(epoch from v_waited)::bigint, 'second')
                else pg_temp.migace_count((extract(epoch from v_waited) / 60)::bigint, 'minute') end, coalesce(o_detail, 'unknown');
    end if;
end
$migace$`,
        // The limit of tries is reached. The run ends here, and the ledger says that it gave up at a lock: that is no
        // failure of a statement, and it breaks no installation.
        `create or replace function pg_temp.migace_give_up(${identity}, p_sql text, p_started timestamptz, p_message text, p_detail text) returns void language plpgsql as $migace$
begin
    if current_setting('migace.try') <> '' then
        perform pg_temp.migace_end_try('failed', '55P03', p_message, p_detail, null);
    else
        perform pg_temp.migace_record(p_uid, p_snippet, p_part, p_checksum, p_step, p_steps, 'failed', p_sql, p_started, '55P03', p_message, p_detail, null);
    end if;
    perform set_config('migace.failed', format('%s, part %s: %s', p_snippet, p_part, p_message), false);
    perform set_config('migace.failed_at', format('%s, part %s', p_snippet, p_part), false);
    perform set_config('migace.gave_up', 'yes', false);
    perform pg_temp.migace_log('gave up at a lock', p_snippet, p_part, p_step, p_message);
    raise notice '%, part %: STOPPED AT A LOCK: %', p_snippet, p_part, p_message;
end
$migace$`,
        `create or replace function pg_temp.migace_lock_attempt(${identity}, p_sql text, p_started timestamptz, p_attempt integer, p_attempts integer,
    p_code text default '55P03', p_within text default null, p_pause interval default null)
    returns boolean language plpgsql as $migace$
declare
    v_detail text;
    v_message text;
    v_give_up boolean;
begin
    -- A statement that waits for a lock makes everybody behind it wait too. It gives up after lock_timeout and tries
    -- again: without an end by default, because waiting is no failure. With a limit of tries the run ends there.
    select o_message, o_detail, o_give_up into v_message, v_detail, v_give_up
    from pg_temp.migace_no_lock(format('%s, part %s', p_snippet, p_part), p_attempt, p_attempts, p_code, p_within);
    if v_give_up then
        perform pg_temp.migace_give_up(p_uid, p_snippet, p_part, p_checksum, p_step, p_steps, p_sql, p_started, v_message, v_detail);
        return false;
    end if;
    perform pg_temp.migace_end_try('no lock', p_code, v_message, v_detail, null);
    perform pg_temp.migace_log('no lock', p_snippet, p_part, p_step, v_message || coalesce('. ' || v_detail, ''));
    perform pg_sleep(extract(epoch from least(coalesce(p_pause, interval '1 day'), pg_temp.migace_setting('lock_pause', '${LIMITS.lock_pause}')::interval)));
    perform pg_temp.migace_log('attempt', p_snippet, p_part, p_step,
        format('attempt %s %s', p_attempt + 1, case when p_attempts = 0 then 'without a limit' else 'of ' || p_attempts end));
    perform pg_temp.migace_start_try(p_uid, p_snippet, p_part, p_checksum, p_step, p_steps, p_sql);
    return true;
end
$migace$`,
        `create or replace function pg_temp.migace_step(${identity}, p_sql text, p_after text[], p_after_text text[], p_stop text, p_columns text[],
    p_min integer, p_max integer, p_expect text, p_strings text default null) returns void language plpgsql as $migace$
declare
    v_untrue integer;
    v_rows bigint;
    v_started timestamptz := clock_timestamp();
    v_attempts integer := pg_temp.migace_setting('lock_attempts', '${LIMITS.lock_attempts}')::integer;
    v_attempt integer := 0;
    v_code text;
    v_message text;
    v_detail text;
    v_context text;
begin
    if ${DRY} and p_columns is not null then
        perform pg_temp.migace_would_take_away(p_uid, p_snippet, p_part, p_columns);
    end if;
    if current_setting('migace.try') = '' then
        return;
    end if;
    -- A statement that waits for a lock makes everybody behind it wait too. It gives up after lock_timeout and tries again.
    loop
        v_attempt := v_attempt + 1;
        begin
            if p_stop is not null then
                raise exception using message = p_stop, errcode = 'MA001';
            end if;
            -- PostgreSQL refuses to drop a column or to change its type while a view uses it. The views go first, in the same transaction.
            if p_columns is not null then
                perform pg_temp.migace_clear_views(p_snippet, p_part, p_columns);
            end if;
            -- Native SQL of a project that reads a backslash in an ordinary text the old way: this one statement is read so.
            -- The value goes back right behind it, and a failure takes it back with everything else of the try.
            -- PostgreSQL would warn at every such backslash; the build of the project has said it already.
            if p_strings is not null then
                perform set_config('standard_conforming_strings', p_strings, true), set_config('escape_string_warning', 'off', true);
            end if;
            execute p_sql;
            get diagnostics v_rows = row_count;
            if p_strings is not null then
                perform set_config('standard_conforming_strings', 'on', true), set_config('escape_string_warning', current_setting('migace.session_escape_warning'), true);
            end if;
            -- expect-rows: a number outside the bounds undoes the statement, as every failure of a step does.
            if p_expect is not null then
                if v_rows < p_min or v_rows > coalesce(p_max, v_rows) then
                    raise exception using errcode = 'MA003', message = format('changed %s; expect-rows allows %s', pg_temp.migace_count(v_rows, 'row'), p_expect);
                end if;
                update ${t('part_run')} set rows_changed = v_rows where id = current_setting('migace.try')::bigint;
            end if;
            if p_step = p_steps then
                v_untrue := pg_temp.migace_first_untrue(p_after);
                if v_untrue > 0 then
                    raise exception using message = 'verify-after is not true: ' || p_after_text[v_untrue], errcode = 'MA002';
                end if;
            end if;
            perform pg_temp.migace_end_try('done', null, null, null, null);
            perform pg_temp.migace_log('done', p_snippet, p_part, p_step, null);
            exit;
        exception
            when lock_not_available or deadlock_detected then
                if not pg_temp.migace_lock_attempt(p_uid, p_snippet, p_part, p_checksum, p_step, p_steps, p_sql, v_started, v_attempt, v_attempts, sqlstate) then
                    return;
                end if;
            when others then
                get stacked diagnostics v_code = returned_sqlstate, v_message = message_text, v_detail = pg_exception_detail, v_context = pg_exception_context;
                perform pg_temp.migace_fail(p_uid, p_snippet, p_part, p_checksum, p_step, p_steps, p_sql, v_started, v_code, v_message, v_detail, v_context);
                return;
        end;
    end loop;
    perform set_config('migace.executed', (current_setting('migace.executed')::integer + 1)::text, false);
    if p_step = p_steps then
        raise notice '%, part %: done', p_snippet, p_part;
    end if;
end
$migace$`,
        `create or replace function pg_temp.migace_outside_end(${identity}, p_after text[], p_after_text text[]) returns void language plpgsql as $migace$
declare
    v_untrue integer;
begin
    if current_setting('migace.failed') <> '' or current_setting('migace.try') = '' then
        return;
    end if;
    -- The statement has ended: the limit of one wait holds again for what follows.
    perform set_config('lock_timeout', pg_temp.migace_setting('lock_timeout', '${LIMITS.lock_timeout}'), false), set_config('migace.cleanup', '', false);
    perform set_config('migace.executed', (current_setting('migace.executed')::integer + 1)::text, false);
    if p_step = p_steps then
        v_untrue := pg_temp.migace_first_untrue(p_after);
    end if;
    -- The statement ran and cannot be undone. Its try is done; a verify-after that is not true is a failure of its own.
    perform pg_temp.migace_end_try('done', null, null, null, null);
    perform pg_temp.migace_log('done', p_snippet, p_part, p_step, null);
    if v_untrue > 0 then
        perform set_config('migace.try', '', false);
        perform pg_temp.migace_fail(p_uid, p_snippet, p_part, p_checksum, p_step, p_steps, null, clock_timestamp(),
            'MA002', 'verify-after is not true: ' || p_after_text[v_untrue], null, null);
        return;
    end if;
    if p_step = p_steps then
        raise notice '%, part %: done', p_snippet, p_part;
    end if;
end
$migace$`,
        `create or replace function pg_temp.migace_retired(p_uid text, p_snippet text, p_part text, p_checksum text, p_reason text, p_former text[]) returns void language plpgsql as $migace$
begin
    if current_setting('migace.failed') <> '' then
        return;
    end if;
    -- Recorded once. A database where the part ran before keeps that record, so "ran" stays true there.
    if not exists (select 1 from ${t('part_run')} r where r.snippet_uid = p_uid and r.part = any(array[p_part] || p_former) and r.state = 'retired') then
        perform pg_temp.migace_record(p_uid, p_snippet, p_part, p_checksum, 0, 0, 'retired', null, clock_timestamp(), null, p_reason, null, null);
        perform pg_temp.migace_log('retired', p_snippet, p_part, null, p_reason);
    end if;
    raise notice '%, part %: retired, never runs: %', p_snippet, p_part, p_reason || ${inPhaseOfADryRun(ha !== undefined)};
end
$migace$`,
        `create or replace function pg_temp.migace_known(p_uid text, p_snippet text, p_known text[]) returns void language plpgsql as $migace$
declare
    v_unknown text[];
begin
    if current_setting('migace.failed') <> '' or current_setting('migace.mode') = 'install' then
        return;
    end if;
    select array_agg(distinct r.part order by r.part) into v_unknown from ${t('part_run')} r
    where r.snippet_uid = p_uid and r.state = 'done' and r.part <> all(coalesce(p_known, array[]::text[]));
    if v_unknown is not null then
        raise notice '%: the ledger has %, which this script does not know. % removed, or renamed without former-names.', p_snippet,
            case when cardinality(v_unknown) = 1 then 'the part "' || v_unknown[1] || '"' else 'the parts "' || array_to_string(v_unknown, '", "') || '"' end,
            case when cardinality(v_unknown) = 1 then 'It was' else 'They were' end;
    end if;
end
$migace$`,
        `create or replace function pg_temp.migace_snippet(p_uid text, p_name text, p_parts text[], p_retired text) returns void language plpgsql as $migace$
declare
    v_run bigint := nullif(current_setting('migace.run'), '')::bigint;
    v_state text;
begin
    if v_run is null then
        if ${DRY} and p_retired is not null and current_setting('migace.failed') = '' then
            raise notice '%: retired, never runs: %', p_name, p_retired;
        end if;
        return;
    end if;
    -- A run that was refused tried nothing: it records no snippet of its script, and leaves those of the ledger as they are.
    if current_setting('migace.refused') <> '' then
        return;
    end if;
    v_state := case
        -- An install records every snippet as included: the schema that it would produce came with the install.
        when current_setting('migace.mode') = 'install' then 'included'
        when exists (select 1 from ${t('snippet')} s where s.uid = p_uid and s.state = 'included') then 'included'
        when p_retired is not null then 'retired'
        when exists (select 1 from ${t('part_run')} r where r.run_id = v_run and r.snippet_uid = p_uid and r.state = 'failed') then 'failed'
        when not exists (select 1 from unnest(p_parts) as part where not pg_temp.migace_ran(p_uid, string_to_array(part, ' '))) then 'done'
        -- Left out in this run, or left out by the run that decided it: a part whose condition was decided before records
        -- nothing in a later run of the same script, and the snippet stays what that decision made it.
        when exists (select 1 from ${t('part_run')} r where r.snippet_uid = p_uid and r.state = 'skipped' and (r.run_id = v_run
            or not exists (select 1 from ${t('part_run')} later where later.snippet_uid = r.snippet_uid and later.part = r.part and later.id > r.id))) then 'skipped'
        else 'pending'
    end;
    insert into ${t('snippet')} (uid, name, state, updated_at) values (p_uid, p_name, v_state, clock_timestamp())
    on conflict (uid) do update set name = excluded.name, state = excluded.state, updated_at = excluded.updated_at;
    if p_retired is not null and current_setting('migace.failed') = '' then
        raise notice '%: retired, never runs: %', p_name, p_retired;
    end if;
end
$migace$`,
        `create or replace function pg_temp.migace_qualified(p_name text) returns text language sql as $migace$
    select quote_ident(current_setting('migace.run_schema')) || '.' || quote_ident(p_name)
$migace$`,
        `create or replace function pg_temp.migace_routine(p_name text, p_identity text) returns text language sql as $migace$
    select pg_temp.migace_qualified(p_name) || substr(p_identity, length(p_name) + 1)
$migace$`,
        `create or replace function pg_temp.migace_object_exists(p_kind text, p_name text, p_identity text, p_table text) returns boolean language plpgsql as $migace$
begin
    if p_kind = 'view' then
        return exists (select 1 from pg_class c where c.relnamespace = quote_ident(${RUN_SCHEMA})::regnamespace and c.relname = p_name and c.relkind = 'v');
    elsif p_kind = 'trigger' then
        return exists (select 1 from pg_trigger g join pg_class c on c.oid = g.tgrelid
            where c.relnamespace = quote_ident(${RUN_SCHEMA})::regnamespace and c.relname = p_table and g.tgname = p_name and not g.tgisinternal);
    end if;
    return exists (select 1 from pg_proc p where p.oid = to_regprocedure(pg_temp.migace_routine(p_name, p_identity))
        and p.prokind = case p_kind when 'procedure' then 'p' else 'f' end);
end
$migace$`,
        `create or replace function pg_temp.migace_grants(p_view oid) returns text language sql as $migace$
    -- The permissions on a view that others than its owner have, as statements that give them again.
    select string_agg(format('grant %s on %s to %s', a.privilege_type, pg_temp.migace_qualified(c.relname),
        case when a.grantee = 0 then 'public' else quote_ident(pg_get_userbyid(a.grantee)) end), E'\\n' order by a.grantee, a.privilege_type)
    from pg_class c, aclexplode(c.relacl) a
    where c.oid = p_view and a.grantee <> c.relowner
$migace$`,
        `create or replace function pg_temp.migace_give_back(p_grants text) returns void language plpgsql as $migace$
declare
    v_grant text;
begin
    foreach v_grant in array coalesce(string_to_array(p_grants, E'\\n'), array[]::text[]) loop
        begin
            execute v_grant;
        exception when insufficient_privilege then
            -- Only the owner that an object had can be refused here: the user of the run is no member of that role.
            if v_grant not like 'alter %' then
                raise;
            end if;
            raise notice 'The owner is not given back, and the object belongs to % now: % was refused. Run it as a member of that role.', current_user, v_grant;
        end;
    end loop;
end
$migace$`,
        `create or replace function pg_temp.migace_no_materialized(p_views oid[], p_what text) returns void language plpgsql as $migace$
declare
    v_name text;
begin
    select string_agg(c.relname, ', ') into v_name from pg_class c where c.oid = any(p_views) and c.relkind <> 'v';
    if v_name is not null then
        raise exception 'The materialized view % uses %. It holds data and is not dropped by a run; change it with a snippet first.', v_name, p_what;
    end if;
end
$migace$`,
        `create or replace function pg_temp.migace_routine_label(p_routine oid, p_qualified boolean) returns text language sql as $migace$
    -- A function or a procedure as the ledger and a statement name it: "function total_of(bigint)".
    select case p.prokind when 'p' then 'procedure ' else 'function ' end || case when p_qualified then pg_temp.migace_qualified(p.proname) else p.proname::text end
        || '(' || oidvectortypes(p.proargtypes) || ')'
    from pg_proc p where p.oid = p_routine
$migace$`,
        `create or replace function pg_temp.migace_owner(p_class oid, p_object oid) returns text language sql as $migace$
    -- The statement that gives a view, a function or a procedure its owner again: an object that is made again belongs to
    -- who made it, and a function with security definer runs with those rights.
    select format('alter view %s owner to %s', pg_temp.migace_qualified(c.relname), quote_ident(pg_get_userbyid(c.relowner)))
    from pg_class c where p_class = 'pg_class'::regclass and c.oid = p_object
    union all
    select format('alter %s owner to %s', pg_temp.migace_routine_label(p.oid, true), quote_ident(pg_get_userbyid(p.proowner)))
    from pg_proc p where p_class = 'pg_proc'::regclass and p.oid = p_object
$migace$`,
        `create or replace function pg_temp.migace_routine_grants(p_routine oid) returns text language sql as $migace$
    -- The permissions on a function or a procedure that differ from those of a new one, as statements that set them again.
    select string_agg(line, E'\\n' order by position, line) from (
        select 1 as position, format('revoke execute on %s from public', pg_temp.migace_routine_label(p.oid, true)) as line from pg_proc p
        where p.oid = p_routine and p.proacl is not null and not exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0)
        union all
        select 2, format('grant execute on %s to %s', pg_temp.migace_routine_label(p.oid, true), quote_ident(pg_get_userbyid(a.grantee))) from pg_proc p, aclexplode(p.proacl) a
        where p.oid = p_routine and a.grantee not in (0, p.proowner)
    ) as lines
$migace$`,
        `create or replace function pg_temp.migace_view_as_it_is(p_view oid) returns text language sql as $migace$
    -- What brings a view back as it is: the view with its options, its owner, its comment and its permissions, each as
    -- a statement that can be run. For a view that a run takes away and that is not of schema/.
    select format('create view %s%s as %s;', pg_temp.migace_qualified(c.relname), coalesce(' with (' || array_to_string(c.reloptions, ', ') || ')', ''),
            rtrim(pg_get_viewdef(c.oid), E'; \\n'))
        || format(E'\\nalter view %s owner to %s;', pg_temp.migace_qualified(c.relname), quote_ident(pg_get_userbyid(c.relowner)))
        || coalesce(format(E'\\ncomment on view %s is ', pg_temp.migace_qualified(c.relname)) || quote_literal(obj_description(c.oid, 'pg_class')) || ';', '')
        || coalesce(E'\\n' || replace(pg_temp.migace_grants(c.oid), E'\\n', E';\\n') || ';', '')
    from pg_class c where c.oid = p_view
$migace$`,
        `create or replace function pg_temp.migace_routine_as_it_is(p_routine oid) returns text language sql as $migace$
    -- The same for a function or a procedure.
    select rtrim(pg_get_functiondef(p.oid), E'; \\n') || ';'
        || format(E'\\nalter %s owner to %s;', pg_temp.migace_routine_label(p.oid, true), quote_ident(pg_get_userbyid(p.proowner)))
        || coalesce(format(E'\\ncomment on %s is ', pg_temp.migace_routine_label(p.oid, true)) || quote_literal(obj_description(p.oid, 'pg_proc')) || ';', '')
        || coalesce(E'\\n' || replace(pg_temp.migace_routine_grants(p.oid), E'\\n', E';\\n') || ';', '')
    from pg_proc p where p.oid = p_routine
$migace$`,
        `create or replace function pg_temp.migace_using(p_relation oid, p_attnum integer) returns table (class oid, object oid) language sql as $migace$
    -- What PostgreSQL ties to a column, or without a column to a whole relation, and a run can take away and bring back:
    -- the views that use it, the functions and procedures whose body PostgreSQL knows (begin atomic, or return), and the
    -- views and routines built on those. A routine that returns the rows of a relation or takes one hangs on its row type,
    -- or on the array of it, and not on a column: it is found where the whole relation is asked for.
    with recursive found (class, object, top) as (
        select 'pg_class'::regclass::oid, p_relation, true
        union
        select u.class, u.object, false from found f
        join pg_depend d on ((d.refclassid = f.class and d.refobjid = f.object and (not f.top or p_attnum is null or d.refobjsubid = p_attnum))
                or (f.class = 'pg_class'::regclass and (not f.top or p_attnum is null) and d.refclassid = 'pg_type'::regclass and d.classid = 'pg_proc'::regclass
                    and d.refobjid in (select unnest(array[y.oid, y.typarray]) from pg_type y where y.typrelid = f.object)))
            and d.classid in ('pg_rewrite'::regclass, 'pg_proc'::regclass)
        left join pg_rewrite r on d.classid = 'pg_rewrite'::regclass and r.oid = d.objid
        left join pg_class v on v.oid = r.ev_class and v.relkind in ('v', 'm')
        cross join lateral (select case when d.classid = 'pg_proc'::regclass then d.classid else 'pg_class'::regclass end::oid as class,
            case when d.classid = 'pg_proc'::regclass then d.objid else v.oid end as object) u
        where u.object is not null and (u.class, u.object) is distinct from (f.class, f.object)
    )
    select class, object from found where not top
$migace$`,
        `create or replace function pg_temp.migace_in_the_way(p_columns text[]) returns table (class oid, object oid) language plpgsql as $migace$
declare
    -- What PostgreSQL ties to the columns of a step, each named "table.column", and to the tables that it drops, each
    -- named alone: a table that is not there, or a column that it does not have, has nothing in its way.
    v_entry text;
    v_table oid;
    v_column text;
    v_attnum integer;
begin
    foreach v_entry in array p_columns loop
        -- A table that the step creates, written with a plus before its name: a view of that name which MIG-Ace installed
        -- and which the schema of this script no longer has goes, with what is built on it. Every other relation of that
        -- name stays, and PostgreSQL says that the name is taken.
        if left(v_entry, 1) = '+' then
            v_table := to_regclass(pg_temp.migace_qualified(substr(v_entry, 2)));
            if exists (select 1 from pg_class c where c.oid = v_table and c.relkind = 'v')
                    and exists (select 1 from ${t('object')} o where o.kind = 'view' and o.identity = substr(v_entry, 2))
                    and not (current_setting('migace.views')::jsonb ? substr(v_entry, 2)) then
                return query select 'pg_class'::regclass::oid, v_table::oid;
                return query select u.class, u.object from pg_temp.migace_using(v_table, null) u;
            end if;
            continue;
        end if;
        v_table := to_regclass(pg_temp.migace_qualified(split_part(v_entry, '.', 1)));
        v_column := substr(v_entry, length(split_part(v_entry, '.', 1)) + 2);
        select a.attnum into v_attnum from pg_attribute a
        where a.attrelid = v_table and a.attname = v_column and a.attnum > 0 and not a.attisdropped;
        -- A table has no number of a column, which asks for everything that is tied to the table.
        if v_column = '' or v_attnum is not null then
            return query select u.class, u.object from pg_temp.migace_using(v_table, v_attnum) u;
        end if;
    end loop;
end
$migace$`,
        `create or replace function pg_temp.migace_uses(p_columns text[], p_what boolean) returns text language sql as $migace$
    -- The words for what stands in the way of a step: of one that drops tables, and of one that changes columns.
    select case when left(p_columns[1], 1) = '+' then case when p_what then '' else 'has ' end || 'the name of a table that this part creates, or is built on the view of that name'
        when p_columns[1] like '%.%' then case when p_what then '' else 'uses ' end || 'a column that this part changes'
        else case when p_what then '' else 'uses ' end || 'a table that this part drops' end
$migace$`,
        `create or replace function pg_temp.migace_clear_views(p_snippet text, p_part text, p_columns text[]) returns void language plpgsql as $migace$
declare
    v_entry text;
    v_table text;
    v_names text[];
    v_name text;
begin
    perform pg_temp.migace_take_away(p_snippet, p_part, p_snippet || ', part ' || p_part,
        array(select distinct w.object from pg_temp.migace_in_the_way(p_columns) w where w.class = 'pg_class'::regclass),
        array(select distinct w.object from pg_temp.migace_in_the_way(p_columns) w where w.class = 'pg_proc'::regclass),
        pg_temp.migace_uses(p_columns, false), pg_temp.migace_uses(p_columns, true));
    -- A trigger that names a column, with "update of" or in its "when", hangs on that column as a view does. One that
    -- MIG-Ace installed goes before the step, and the one of schema/ is created again at the end of the run, where the
    -- triggers that are missing are made. A trigger of somebody else stays: a run does not know how to bring it back.
    foreach v_entry in array p_columns loop
        continue when left(v_entry, 1) = '+' or v_entry not like '%.%';
        v_table := split_part(v_entry, '.', 1);
        v_names := array(select distinct g.tgname::text from pg_trigger g
            join pg_depend d on d.classid = 'pg_trigger'::regclass and d.objid = g.oid and d.refclassid = 'pg_class'::regclass and d.refobjid = g.tgrelid
            join pg_attribute a on a.attrelid = g.tgrelid and a.attnum = d.refobjsubid
            where g.tgrelid = to_regclass(pg_temp.migace_qualified(v_table)) and not g.tgisinternal and a.attname = split_part(v_entry, '.', 2)
                and exists (select 1 from ${t('object')} o where o.kind = 'trigger' and o.identity = g.tgname || ' on ' || v_table)
            order by 1);
        continue when cardinality(v_names) = 0;
        foreach v_name in array v_names loop
            -- What a host set on the trigger, off or firing always or for a replica alone, is set again when it is made again.
            update ${t('object')} o set saved_grants = (select format('alter table %s %s trigger %I', pg_temp.migace_qualified(v_table),
                    case g.tgenabled when 'D' then 'disable' when 'A' then 'enable always' else 'enable replica' end, v_name)
                from pg_trigger g where g.tgrelid = to_regclass(pg_temp.migace_qualified(v_table)) and g.tgname = v_name and g.tgenabled <> 'O')
            where o.kind = 'trigger' and o.identity = v_name || ' on ' || v_table;
            execute format('drop trigger %I on %s', v_name, pg_temp.migace_qualified(v_table));
            perform set_config('migace.triggers_away', concat_ws(E'\\n', nullif(current_setting('migace.triggers_away', true), ''), v_name || ' on ' || v_table), false);
        end loop;
        perform pg_temp.migace_log('triggers dropped', p_snippet, p_part, null, array_to_string(v_names, ', '));
        raise notice '%, part %: the trigger% % on % name% a column that this part changes. % for a time, and % of schema/ % created again at the end of the run.', p_snippet, p_part,
            case when cardinality(v_names) = 1 then '' else 's' end, array_to_string(v_names, ', '), v_table, case when cardinality(v_names) = 1 then 's' else '' end,
            case when cardinality(v_names) = 1 then 'It goes' else 'They go' end, case when cardinality(v_names) = 1 then 'the one' else 'those' end,
            case when cardinality(v_names) = 1 then 'is' else 'are' end;
    end loop;
end
$migace$`,
        `create or replace function pg_temp.migace_would_take_away(p_uid text, p_snippet text, p_part text, p_columns text[]) returns void language plpgsql as $migace$
declare
    -- A dry run, at a step of a part that would run or would be tried: what stands in the way of the step.
    v_phase text := ${ha ? "current_setting('migace.part_phase')" : "''"};
    v_each record;
begin
    if current_setting('migace.dry_said') <> p_uid || '/' || p_part || '/' || v_phase or current_setting('migace.skip') = p_uid || '/' || p_part then
        return;
    end if;
    perform pg_temp.migace_would_go(p_snippet || ', part ' || p_part,
        array(select w.object from pg_temp.migace_in_the_way(p_columns) w where w.class = 'pg_class'::regclass),
        array(select w.object from pg_temp.migace_in_the_way(p_columns) w where w.class = 'pg_proc'::regclass), pg_temp.migace_uses(p_columns, false));
    for v_each in
        select distinct g.tgname::text as name, c.relname::text as relation
        from pg_depend d join pg_trigger g on g.oid = d.objid join pg_class c on c.oid = d.refobjid join pg_attribute a on a.attrelid = d.refobjid and a.attnum = d.refobjsubid
        where d.classid = 'pg_trigger'::regclass and d.refclassid = 'pg_class'::regclass and d.refobjsubid > 0 and not g.tgisinternal
            and d.refobjid = to_regclass(pg_temp.migace_qualified(c.relname)) and c.relname || '.' || a.attname = any(p_columns)
            and exists (select 1 from ${t('object')} o where o.kind = 'trigger' and o.identity = g.tgname || ' on ' || c.relname)
        order by 2, 1
    loop
        raise notice '%, part %: the trigger % on % names a column that this part changes. It would go for a time, and the one of schema/ would be created again at the end of the run.',
            p_snippet, p_part, v_each.name, v_each.relation;
    end loop;
    -- A policy or a trigger of somebody else that names a column of the step: PostgreSQL refuses the step while it does,
    -- and a run takes neither away. The trigger with which a rename keeps its two columns the same names no column in
    -- the sense of the catalog, since it fires on every write, so it is not among them.
    for v_each in
        select kind, name, relation, attribute from (
            select 1 as position, 'policy' as kind, p.polname::text as name, c.relname::text as relation, a.attname::text as attribute
            from pg_depend d join pg_policy p on p.oid = d.objid join pg_class c on c.oid = d.refobjid join pg_attribute a on a.attrelid = d.refobjid and a.attnum = d.refobjsubid
            where d.classid = 'pg_policy'::regclass and d.refclassid = 'pg_class'::regclass and d.refobjsubid > 0
                and d.refobjid = to_regclass(pg_temp.migace_qualified(c.relname))
            union
            select 2, 'trigger', g.tgname::text, c.relname::text, a.attname::text
            from pg_depend d join pg_trigger g on g.oid = d.objid join pg_class c on c.oid = d.refobjid join pg_attribute a on a.attrelid = d.refobjid and a.attnum = d.refobjsubid
            where d.classid = 'pg_trigger'::regclass and d.refclassid = 'pg_class'::regclass and d.refobjsubid > 0 and not g.tgisinternal
                and d.refobjid = to_regclass(pg_temp.migace_qualified(c.relname))
                -- A trigger that MIG-Ace installed stops nothing: the run takes it away for the part and makes it again.
                and not exists (select 1 from ${t('object')} o where o.kind = 'trigger' and o.identity = g.tgname || ' on ' || c.relname)
        ) as found
        where relation || '.' || attribute = any(p_columns)
        order by position, name
    loop
        raise notice '%, part %: would stop: the % % of the table % names the column %.%, and PostgreSQL does not let a column go or change its type while it does. Take it away for the upgrade and bring it back afterwards, or change it so that it names the column no more.',
            p_snippet, p_part, v_each.kind, v_each.name, v_each.relation, v_each.relation, v_each.attribute;
    end loop;
end
$migace$`,
        `create or replace function pg_temp.migace_would_lose(p_uid text, p_snippet text, p_part text, p_checksum text, p_table text, p_from text, p_to text, p_carried text[]) returns void language plpgsql as $migace$
declare
    -- A dry run, behind the step that drops the old column of a rename by way of a second column. The description of the
    -- new column says which indexes and constraints it gets. An index, a check constraint or extended statistics that
    -- somebody put on the old column and that the description does not name goes with the old column.
    v_phase text := ${ha ? "current_setting('migace.part_phase')" : "''"};
    v_table regclass := to_regclass(pg_temp.migace_qualified(p_table));
    v_old smallint;
    v_each record;
begin
    if current_setting('migace.dry_said') <> p_uid || '/' || p_part || '/' || v_phase or current_setting('migace.skip') = p_uid || '/' || p_part then
        return;
    end if;
    select a.attnum into v_old from pg_attribute a where a.attrelid = v_table and a.attname = p_from and a.attnum > 0 and not a.attisdropped;
    if v_old is null then
        return;
    end if;
    for v_each in
        select kind, name from (
            select 1 as position, 'index' as kind, c.relname::text as name from pg_index i join pg_class c on c.oid = i.indexrelid
            where i.indrelid = v_table and v_old = any(i.indkey) and not exists (select 1 from pg_constraint k where k.conindid = i.indexrelid)
            union
            select 2, 'check constraint', k.conname::text from pg_constraint k where k.conrelid = v_table and k.contype = 'c' and v_old = any(k.conkey)
            union
            select 3, 'extended statistics', x.stxname::text from pg_statistic_ext x where x.stxrelid = v_table and v_old = any(x.stxkeys)
        ) as found
        where name <> all(p_carried) and name not like replace(${literal(prefix)}, '_', '\\_') || '%'
        order by position, name
    loop
        raise notice '%, part %: would lose the % %, which names the column %.%, and the description of the new column does not name it: it would go with the old column in the phase finish, and % would have none. Name it under new-column, or make it again for % afterwards.',
            p_snippet, p_part, v_each.kind, v_each.name, p_table, p_from, p_to, p_to;
    end loop;
end
$migace$`,
        `create or replace function pg_temp.migace_would_go(p_who text, p_views oid[], p_routines oid[], p_uses text) returns void language plpgsql as $migace$
declare
    -- A dry run names what a run would take away and not bring back: the views, functions and procedures that are not
    -- of schema/, as the catalog has them now. A materialized view among them would stop the run there.
    v_known jsonb := current_setting('migace.views')::jsonb;
    v_script jsonb := current_setting('migace.routines')::jsonb;
    v_name text;
begin
    select string_agg(c.relname, ', ' order by c.oid) into v_name from pg_class c where c.relkind <> 'v' and c.oid = any(p_views);
    if v_name is not null then
        raise notice '%: would stop: the materialized view % %. It holds data and is not dropped by a run; change it with a snippet first.', p_who, v_name, p_uses;
        return;
    end if;
    for v_name in
        select listed from (
            select 1 as position, c.oid, 'view ' || c.relname as listed from pg_class c where c.oid = any(p_views) and not v_known ? c.relname
            union all
            select 2, p.oid, pg_temp.migace_routine_label(p.oid, false) from pg_proc p
            where p.oid = any(p_routines) and not v_script ? pg_temp.migace_routine_label(p.oid, false)
        ) as found order by position, oid
    loop
        perform set_config('migace.dry_taken', (current_setting('migace.dry_taken')::integer + 1)::text, false);
        raise notice '%: would take away the %, which %. It is not in schema/ and would not come back; a run keeps in the log what brings it back.', p_who, v_name, p_uses;
    end loop;
end
$migace$`,
        `create or replace function pg_temp.migace_take_away(p_snippet text, p_part text, p_who text, p_views oid[], p_routines oid[], p_uses text, p_what text)
    returns void language plpgsql as $migace$
declare
    -- Takes views, functions and procedures away that stand in the way of a change, without cascade. Those of schema/
    -- come back at the end of the run with the permissions they had; of every other one the definition goes to the log.
    v_views oid[] := p_views;
    v_routines oid[] := p_routines;
    v_view record;
    v_routine record;
    v_known jsonb := current_setting('migace.views')::jsonb;
    v_script jsonb := current_setting('migace.routines')::jsonb;
    v_gone text[] := array[]::text[];
    v_left text[];
    v_drops text[];
    v_drop text;
    v_message text;
    v_detail text;
begin
    if cardinality(v_views) = 0 and cardinality(v_routines) = 0 then
        return;
    end if;
    perform pg_temp.migace_no_materialized(v_views, p_what);
    for v_view in select c.oid, c.relname from pg_class c where c.oid = any(v_views) order by c.oid loop
        v_gone := v_gone || v_view.relname::text;
        if v_known ? v_view.relname then
            -- A view of the script comes back at the end of the run, from its definition, with the permissions it had.
            insert into ${t('object')} (kind, identity, checksum, saved_grants) values ('view', v_view.relname, null, nullif(concat_ws(E'\\n', pg_temp.migace_grants(v_view.oid), pg_temp.migace_owner('pg_class'::regclass, v_view.oid)), ''))
            on conflict (kind, identity) do update set saved_grants = excluded.saved_grants;
        else
            perform pg_temp.migace_log('view dropped', p_snippet, p_part, null, pg_temp.migace_view_as_it_is(v_view.oid));
            perform set_config('migace.taken_away', concat_ws(', ', nullif(current_setting('migace.taken_away'), ''), 'view ' || v_view.relname), false);
            raise notice '%: the view % %. It is not in schema/ and does not come back; its definition is in the log.', p_who, v_view.relname, p_uses;
        end if;
    end loop;
    if cardinality(v_views) > 0 then
        perform pg_temp.migace_log('views dropped', p_snippet, p_part, null, array_to_string(v_gone, ', '));
        raise notice '%: the views % go for a time. Those of schema/ are created again at the end of the run.', p_who, array_to_string(v_gone, ', ');
    end if;
    v_gone := array[]::text[];
    for v_routine in select p.oid, split_part(pg_temp.migace_routine_label(p.oid, false), ' ', 1) as kind,
            substr(pg_temp.migace_routine_label(p.oid, false), strpos(pg_temp.migace_routine_label(p.oid, false), ' ') + 1) as identity
            from pg_proc p where p.oid = any(v_routines) order by 3 loop
        v_gone := v_gone || v_routine.identity;
        if v_script ? (v_routine.kind || ' ' || v_routine.identity) then
            -- A function or a procedure of the script comes back at the end of the run too, with the permissions it had.
            insert into ${t('object')} (kind, identity, checksum, saved_grants) values (v_routine.kind, v_routine.identity, null,
                nullif(concat_ws(E'\\n', pg_temp.migace_routine_grants(v_routine.oid), pg_temp.migace_owner('pg_proc'::regclass, v_routine.oid)), ''))
            on conflict (kind, identity) do update set saved_grants = excluded.saved_grants;
        else
            perform pg_temp.migace_log('routine dropped', p_snippet, p_part, null, pg_temp.migace_routine_as_it_is(v_routine.oid));
            perform set_config('migace.taken_away', concat_ws(', ', nullif(current_setting('migace.taken_away'), ''), v_routine.kind || ' ' || v_routine.identity), false);
            raise notice '%: the % % %. It is not in schema/ and does not come back; its definition is in the log.', p_who, v_routine.kind, v_routine.identity, p_uses;
        end if;
    end loop;
    if cardinality(v_routines) > 0 then
        perform pg_temp.migace_log('routines dropped', p_snippet, p_part, null, array_to_string(v_gone, ', '));
        raise notice '%: the functions and procedures % go for a time. Those of schema/ are created again at the end of the run.', p_who, array_to_string(v_gone, ', ');
    end if;
    -- One of them may be built on another: what nothing of the list is built on goes first. Nothing else goes with them:
    -- when something else is built on one, such as a default of a column, PostgreSQL refuses and the part stops.
    v_drops := array(select format('drop view %s', c.oid::regclass) from pg_class c where c.oid = any(v_views) order by c.oid desc)
        || array(select 'drop ' || pg_temp.migace_routine_label(p.oid, true) from pg_proc p where p.oid = any(v_routines) order by p.oid desc);
    while cardinality(v_drops) > 0 loop
        v_left := array[]::text[];
        foreach v_drop in array v_drops loop
            begin
                execute v_drop;
            exception when dependent_objects_still_exist then
                get stacked diagnostics v_message = message_text, v_detail = pg_exception_detail;
                v_left := v_left || v_drop;
            end;
        end loop;
        if cardinality(v_left) = cardinality(v_drops) then
            raise exception using message = v_message || ': ' || replace(v_detail, E'\\n', '; '), errcode = '2BP01';
        end if;
        v_drops := v_left;
    end loop;
end
$migace$`,
        `create or replace function pg_temp.migace_replace_view(p_name text, p_sql text) returns void language plpgsql as $migace$
declare
    v_target oid;
    v_grants text;
begin
    -- What is built on the view goes first, without cascade: the views, and the functions and procedures whose body
    -- PostgreSQL knows. Those of schema/ are created again behind this view, each by its own statement of the run.
    select c.oid into v_target from pg_class c where c.relnamespace = quote_ident(${RUN_SCHEMA})::regnamespace and c.relname = p_name and c.relkind = 'v';
    v_grants := nullif(concat_ws(E'\\n', pg_temp.migace_grants(v_target), pg_temp.migace_owner('pg_class'::regclass, v_target)), '');
    perform pg_temp.migace_take_away('objects', 'view ' || p_name, 'view ' || p_name,
        array(select u.object from pg_temp.migace_using(v_target, null) u where u.class = 'pg_class'::regclass),
        array(select u.object from pg_temp.migace_using(v_target, null) u where u.class = 'pg_proc'::regclass),
        format('is built on the view %s, which changed', p_name), 'the view ' || p_name);
    execute format('drop view %s', pg_temp.migace_qualified(p_name));
    execute p_sql;
    perform pg_temp.migace_give_back(v_grants);
end
$migace$`,
        `create or replace function pg_temp.migace_object(p_kind text, p_name text, p_identity text, p_table text, p_checksum text,
    p_sql text, p_replace text, p_extras text[]${ha ? ', p_phase text' : ''}) returns void language plpgsql as $migace$
declare
    v_label text := p_kind || ' ' || p_identity;
    v_installed text;
    v_saved text;
    v_exists boolean;
    v_action text;
    v_extra text;
    v_started timestamptz := clock_timestamp();
    v_attempts integer := pg_temp.migace_setting('lock_attempts', '${LIMITS.lock_attempts}')::integer;
    v_attempt integer := 0;
    v_give_up boolean;
    v_code text;
    v_message text;
    v_detail text;
    v_context text;
begin
    perform set_config('migace.try', '', false);
    if current_setting('migace.failed') <> '' then
        return;
    end if;
    select o.checksum, o.saved_grants into v_installed, v_saved from ${t('object')} o where o.kind = p_kind and o.identity = p_identity;
    v_exists := pg_temp.migace_object_exists(p_kind, p_name, p_identity, p_table);
    -- What the ledger installed with this checksum, and what is still there, is left alone.
    if v_installed is not distinct from p_checksum and v_exists and coalesce(current_setting('migace.replace_objects', true), '') <> 'all' then
        return;
    end if;
${ha ? `    -- A run of one phase. start creates what is new, and replaces a trigger that changed: a view or a function that
    -- exists stays as the older instances of the application use it. finish does everything that is left.
    if not ${WHOLE_RUN} and current_setting('migace.phase') = 'start' and (p_phase = 'finish' or (v_exists and p_kind <> 'trigger')) then
        return;
    end if;
` : ''}    v_action := case when v_exists then 'replaced' else 'created' end;
    if ${DRY} then
        if v_exists then
            perform set_config('migace.dry_replaced', (current_setting('migace.dry_replaced')::integer + 1)::text, false);
        else
            perform set_config('migace.dry_created', (current_setting('migace.dry_created')::integer + 1)::text, false);
        end if;
        raise notice '%: would be %', v_label, v_action;
        if v_exists and p_kind = 'view' then
            perform pg_temp.migace_would_go(v_label,
                array(select u.object from pg_temp.migace_using(to_regclass(pg_temp.migace_qualified(p_name)), null) u where u.class = 'pg_class'::regclass),
                array(select u.object from pg_temp.migace_using(to_regclass(pg_temp.migace_qualified(p_name)), null) u where u.class = 'pg_proc'::regclass),
                format('is built on the view %s, which would change', p_name));
        end if;
        return;
    end if;
    perform pg_temp.migace_running('objects', v_label);
    loop
        v_attempt := v_attempt + 1;
        begin
            if not v_exists then
                execute p_sql;
            elsif p_kind = 'view' then
                perform pg_temp.migace_replace_view(p_name, p_sql);
            elsif p_kind = 'trigger' then
                execute format('drop trigger %I on %s', p_name, pg_temp.migace_qualified(p_table));
                execute p_sql;
            else
                begin
                    execute p_replace;
                exception when invalid_function_definition then
                    -- Another result type: PostgreSQL cannot give the routine a new body. It is dropped and created.
                    begin
                        execute format('drop %s %s', p_kind, pg_temp.migace_routine(p_name, p_identity));
                    exception when dependent_objects_still_exist then
                        get stacked diagnostics v_message = message_text, v_detail = pg_exception_detail;
                        raise exception using message = v_message || ': ' || replace(v_detail, E'\\n', '; '), errcode = '2BP01';
                    end;
                    execute p_sql;
                end;
                -- A routine that is replaced keeps its comment, and schema/ may have none any more: the comment goes, and the
                -- statements of schema/ that follow write the one that it has.
                execute format('comment on %s %s is null', p_kind, pg_temp.migace_routine(p_name, p_identity));
            end if;
            foreach v_extra in array coalesce(p_extras, array[]::text[]) loop
                execute v_extra;
            end loop;
            perform pg_temp.migace_give_back(v_saved);
            insert into ${t('object')} (kind, identity, checksum, run_id, installed_at, saved_grants)
            values (p_kind, p_identity, p_checksum, current_setting('migace.run')::bigint, clock_timestamp(), null)
            on conflict (kind, identity) do update set checksum = excluded.checksum, run_id = excluded.run_id, installed_at = excluded.installed_at, saved_grants = null;
            perform pg_temp.migace_record('${OBJECTS}', 'objects', v_label, p_checksum, 1, 1, 'done', p_sql, v_started, null, null, null, null);
            perform pg_temp.migace_log('object ' || v_action, 'objects', v_label, null, null);
            exit;
        exception
            when lock_not_available or deadlock_detected then
                v_code := sqlstate;
                select o_message, o_detail, o_give_up into v_message, v_detail, v_give_up from pg_temp.migace_no_lock(v_label, v_attempt, v_attempts, v_code);
                if v_give_up then
                    perform pg_temp.migace_give_up('${OBJECTS}', 'objects', v_label, p_checksum, 1, 1, p_sql, v_started, v_message, v_detail);
                    return;
                end if;
                perform pg_temp.migace_record('${OBJECTS}', 'objects', v_label, p_checksum, 1, 1, 'no lock', p_sql, v_started, v_code, v_message, v_detail, null);
                perform pg_temp.migace_log('no lock', 'objects', v_label, null, v_message || coalesce('. ' || v_detail, ''));
                perform pg_sleep(extract(epoch from pg_temp.migace_setting('lock_pause', '${LIMITS.lock_pause}')::interval));
                v_started := clock_timestamp();
            when others then
                get stacked diagnostics v_code = returned_sqlstate, v_message = message_text, v_detail = pg_exception_detail, v_context = pg_exception_context;
                perform pg_temp.migace_fail('${OBJECTS}', 'objects', v_label, p_checksum, 1, 1, p_sql, v_started, v_code, v_message, v_detail, v_context);
                return;
        end;
    end loop;
    perform set_config('migace.executed', (current_setting('migace.executed')::integer + 1)::text, false);
    raise notice '%: %', v_label, v_action;
end
$migace$`,
        // A dry run names what the ledger installed and the script no longer has, once, and drops nothing.
        `create or replace function pg_temp.migace_would_drop(p_script text[]) returns void language plpgsql as $migace$
declare
    v_row record;
begin
    if current_setting('migace.dry_dropped') <> '0' then
        return;
    end if;
    for v_row in select o.kind, o.identity from ${t('object')} o where (o.kind || ' ' || o.identity) <> all(p_script) order by o.kind, o.identity loop
        perform set_config('migace.dry_dropped', (current_setting('migace.dry_dropped')::integer + 1)::text, false);
        raise notice '% %: would be dropped', v_row.kind, v_row.identity;
    end loop;
end
$migace$`,
        `create or replace function pg_temp.migace_dropped(p_kind text, p_identity text) returns void language plpgsql as $migace$
begin
    delete from ${t('object')} o where o.kind = p_kind and o.identity = p_identity;
    perform pg_temp.migace_log('object dropped', 'objects', p_kind || ' ' || p_identity, null, null);
    perform set_config('migace.executed', (current_setting('migace.executed')::integer + 1)::text, false);
    raise notice '% %: dropped', p_kind, p_identity;
end
$migace$`,
        `create or replace function pg_temp.migace_objects_end(p_script text[]) returns void language plpgsql as $migace$
declare
    v_row record;
    v_views text[];
    v_left text[];
    v_name text;
    v_unknown text;
    v_counts record;
    v_started timestamptz := clock_timestamp();
    v_code text;
    v_message text;
    v_detail text;
    v_context text;
begin
    perform set_config('migace.try', '', false);
    if current_setting('migace.failed') <> '' then
        return;
    end if;
${ha ? `    -- Nothing is dropped while older instances of the application may use it: that is for the phase finish.
    if not ${WHOLE_RUN} and current_setting('migace.phase') = 'start' then
        return;
    end if;
` : ''}    if ${DRY} then
        perform pg_temp.migace_would_drop(p_script);
        raise notice 'Views, functions, procedures and triggers: % would be created, % replaced, % dropped, % left alone.',
            current_setting('migace.dry_created'), current_setting('migace.dry_replaced'), current_setting('migace.dry_dropped'),
            cardinality(p_script) - current_setting('migace.dry_created')::integer - current_setting('migace.dry_replaced')::integer;
        return;
    end if;
    -- What the ledger installed and the script no longer has goes: triggers, then views, then functions and procedures.
    begin
${dropGone(t)}    exception when others then
        get stacked diagnostics v_code = returned_sqlstate, v_message = message_text, v_detail = pg_exception_detail, v_context = pg_exception_context;
        perform pg_temp.migace_fail('${OBJECTS}', 'objects', 'drop', '', 1, 1, null, v_started, v_code, v_message, v_detail, v_context);
        return;
    end;
    -- Objects of these kinds that MIG-Ace did not install, such as those of an administrator, are left alone.
    select string_agg(listed, ', ' order by listed) into v_unknown from (
        select 'view ' || c.relname as listed from pg_class c
        where c.relnamespace = quote_ident(${RUN_SCHEMA})::regnamespace and c.relkind = 'v'
            and not exists (select 1 from pg_depend d where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype = 'e')
        union all
        select case p.prokind when 'p' then 'procedure ' else 'function ' end || p.proname || '(' || oidvectortypes(p.proargtypes) || ')' from pg_proc p
        where p.pronamespace = quote_ident(${RUN_SCHEMA})::regnamespace and p.prokind in ('f', 'p')
            and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
        union all
        select 'trigger ' || g.tgname || ' on ' || c.relname from pg_trigger g join pg_class c on c.oid = g.tgrelid
        where c.relnamespace = quote_ident(${RUN_SCHEMA})::regnamespace and not g.tgisinternal
    ) as objects
    where listed <> all(p_script) and not exists (select 1 from ${t('object')} o where o.kind || ' ' || o.identity = listed);
    if v_unknown is not null then
        raise notice 'Left alone, not installed by MIG-Ace: %', v_unknown;
    end if;
    select count(distinct l.part) filter (where l.event = 'object created') as created, count(distinct l.part) filter (where l.event = 'object replaced') as replaced,
        count(distinct l.part) filter (where l.event = 'object dropped') as dropped
    into v_counts from ${t('log')} l where l.run_id = current_setting('migace.run')::bigint;
    raise notice 'Views, functions, procedures and triggers: % created, % replaced, % dropped, % left alone.',
        v_counts.created, v_counts.replaced, v_counts.dropped, cardinality(p_script) - v_counts.created - v_counts.replaced;
end
$migace$`,
        ...(ha ? [`create or replace function pg_temp.migace_objects_gone(p_script text[]) returns void language plpgsql as $migace$
declare
    v_row record;
    v_views text[];
    v_left text[];
    v_name text;
    v_started timestamptz := clock_timestamp();
    v_code text;
    v_message text;
    v_detail text;
    v_context text;
begin
    perform set_config('migace.try', '', false);
    -- Only the phase finish drops before its parts: what schema/ no longer has may use what a finish part takes away,
    -- and no older instance of the application is left to use it. A whole run drops at its end, as a script without phases does.
    if current_setting('migace.failed') <> '' or ${WHOLE_RUN} or current_setting('migace.phase') <> 'finish' then
        return;
    end if;
    if ${DRY} then
        perform pg_temp.migace_would_drop(p_script);
        return;
    end if;
    begin
${dropGone(t)}    exception when others then
        get stacked diagnostics v_code = returned_sqlstate, v_message = message_text, v_detail = pg_exception_detail, v_context = pg_exception_context;
        perform pg_temp.migace_fail('${OBJECTS}', 'objects', 'drop', '', 1, 1, null, v_started, v_code, v_message, v_detail, v_context);
    end;
end
$migace$`] : []),
        `create or replace function pg_temp.migace_finish() returns void language plpgsql as $migace$
declare
    v_run bigint := nullif(current_setting('migace.run'), '')::bigint;
    v_failed boolean := current_setting('migace.failed') <> '';
    v_gave_up boolean := current_setting('migace.gave_up') <> '';
    v_other_session boolean := current_setting('migace.other_session') <> '';
    v_away text;
    v_away_count integer;
    v_refused boolean := current_setting('migace.refused') <> '';
    v_at text := nullif(current_setting('migace.failed_at'), '');
    v_executed integer := current_setting('migace.executed')::integer;
    v_outcome text;
    v_start integer := current_setting('migace.dry_start')::integer;
    v_left integer := current_setting('migace.dry_start')::integer + current_setting('migace.dry_finish')::integer;
    v_rest text;
begin
    if ${DRY} and not v_failed and current_setting('migace.dry_taken') <> '0' then
        raise notice 'Would be taken away, not of schema/: %. This is as the database is now: a view that is made before the run is not in this list.', current_setting('migace.dry_taken');
    end if;
    if ${DRY} and not v_failed then
        -- What a run would still do where no part would run: the views, functions, procedures and triggers that would
        -- change, and the fingerprint that it would store. Nothing is left only on a database that holds the fingerprint of this script.
        v_rest := case
            when current_setting('migace.dry_created')::integer + current_setting('migace.dry_replaced')::integer + current_setting('migace.dry_dropped')::integer > 0
                then 'no part would run. The views, functions, procedures and triggers above would change'
                    || case when ${ha ? HOLDS_AS_FINISHED : HOLDS} then '' else ', and the fingerprint of this script would be stored' end
            when ${ha ? HOLDS_AS_FINISHED : HOLDS} then 'nothing is left to run'
            else 'no part would run, and no view, function, procedure or trigger would change. A run would store the fingerprint of this script, which this database does not hold' end;
${ha ? `        if ${WHOLE_RUN} and v_left > 0 then
            raise notice 'Dry run: the phase start has % to run, the phase finish %. Nothing was changed.',
                case when v_start = 0 then 'no part' else pg_temp.migace_count(v_start, 'part') end, case when v_left = v_start then 'none' else (v_left - v_start)::text end;
        elsif ${WHOLE_RUN} then
            raise notice 'Dry run: %. Nothing was changed.', case when exists (select 1 from ${t('meta')} m where m.key = '${PHASE_STATE}' and m.value = 'started ' || ${FINGERPRINT_OF_RUN})
                then 'no part is left to run. The phase finish has not run yet: it marks the database as finished at this release' else v_rest end;
        else
            raise notice 'Dry run of the phase %: %.% Nothing was changed.', current_setting('migace.phase'),
                case when v_left = 0 then 'no part would run' else pg_temp.migace_count(v_left, 'part') || ' would run' end,
                case when current_setting('migace.phase') = 'finish' and current_setting('migace.phase_done') <> 'yes' then ' It would mark the database as finished at this release.' else '' end;
        end if;
` : `        raise notice 'Dry run: %. Nothing was changed.', case when v_left = 0 then v_rest else pg_temp.migace_count(v_left, 'part') || ' would run' end;
`}    end if;
    if v_run is null then
        return;
    end if;
    if current_setting('migace.taken_away') <> '' then
        raise notice 'Taken away, not of schema/: % (%). They do not come back; the log keeps what brings each back.',
            cardinality(string_to_array(current_setting('migace.taken_away'), ', ')),
            (select string_agg(taken, ', ' order by taken) from unnest(string_to_array(current_setting('migace.taken_away'), ', ')) as taken);
    end if;
    -- A run that gave up at a lock did not fail: nothing is wrong with the database, and the same run goes on later.
    -- Neither did a run whose statement reached another session or server than its own.
    v_outcome := case when v_gave_up then 'gave up at a lock' when v_other_session then '${OTHER_SESSION_OUTCOME}' when v_refused then '${REFUSED_OUTCOME}'
        when v_failed then 'failed' when v_executed = 0 then 'nothing to do' else 'done' end;
    update ${t('run')} set ended_at = clock_timestamp(), outcome = v_outcome where id = v_run;
    perform pg_temp.migace_log('run ended', null, null, null, v_outcome);
    -- A run that was refused tried nothing and changed nothing: the meta table stays as the run before left it, so that
    -- the application that is installed starts as before, and every move that was allowed is allowed.
    if v_refused then
        raise notice 'Stopped. No part was run.';
        return;
    end if;
    insert into ${t('meta')} (key, value) values (${ha ? RUN_STATE_KEY : `'${RUN_STATE}'`},
        case when v_gave_up then 'no lock' || coalesce(': ' || v_at, '') when v_other_session then 'no session' || coalesce(': ' || v_at, '')
            when v_failed then 'failed' || coalesce(': ' || v_at, '') else 'done' end)
    on conflict (key) do update set value = excluded.value;
    -- A trigger that a part took out of its way comes back at the end of a run. A run that stops before that leaves the
    -- table without it, and nothing fails where a trigger is missing: so the stop says it.
    select string_agg(away, ', ' order by away), count(*) into v_away, v_away_count
    from unnest(string_to_array(coalesce(current_setting('migace.triggers_away', true), ''), E'\\n')) as away
    where away <> '' and not exists (select 1 from pg_trigger g join pg_class c on c.oid = g.tgrelid
        where c.relnamespace = quote_ident(${RUN_SCHEMA})::regnamespace and not g.tgisinternal and g.tgname || ' on ' || c.relname = away);
    if (v_gave_up or v_other_session or v_failed) and v_away is not null then
        raise notice 'Away until a run ends well: the trigger% %. A part took % out of its way, and the run stopped before it made % again. Until then nothing fires in % place.',
            case when v_away_count = 1 then '' else 's' end, v_away, case when v_away_count = 1 then 'it' else 'them' end,
            case when v_away_count = 1 then 'it' else 'them' end, case when v_away_count = 1 then 'its' else 'their' end;
    end if;
    if v_gave_up then
        raise notice 'Stopped at a lock. Nothing is wrong with the database: start the same run again when the table is free.';
        return;
    end if;
    if v_other_session then
        raise notice 'Stopped: a statement did not reach the session of this run on the primary. Nothing is wrong with the database: start the same run again on the server itself.';
        return;
    end if;
    if v_failed then
        -- A run that was refused before its first part has no part that failed.
        raise notice '%', case when v_at is null then 'Stopped. No part was run.' else 'Stopped. Nothing after the failed part was run.' end;
        return;
    end if;
${ha ? `    -- The state of the phases, written with the end of the step. A whole run and the phase finish end at finished:
    -- the fingerprint that older instances read is then that of this script. The phase start leaves it as it is.
    if ${WHOLE_RUN} or current_setting('migace.phase') = 'finish' then
        insert into ${t('meta')} (key, value) values ('fingerprint', ${FINGERPRINT_OF_RUN})
        on conflict (key) do update set value = excluded.value;
${stateOfTheDatabase(t)}        insert into ${t('meta')} (key, value) values ('${PHASE_STATE}', 'finished ' || ${FINGERPRINT_OF_RUN})
        on conflict (key) do update set value = excluded.value;
        delete from ${t('meta')} where key = 'fingerprint-before';
    elsif current_setting('migace.phase_done') <> 'yes' then
        insert into ${t('meta')} (key, value) values ('${PHASE_STATE}', 'started ' || ${FINGERPRINT_OF_RUN})
        on conflict (key) do update set value = excluded.value;
    end if;
` : `    insert into ${t('meta')} (key, value) values ('fingerprint', ${FINGERPRINT_OF_RUN})
    on conflict (key) do update set value = excluded.value;
${stateOfTheDatabase(t)}
    -- A database that had rolling upgrades keeps the state of its phases in step: it is finished at this script.
    -- So the project can switch them on again, and the phase start runs from where this script left the database.
    update ${t('meta')} set value = 'finished ' || ${FINGERPRINT_OF_RUN} where key = 'phase';
`}    if current_setting('migace.mode') = 'install' then
        update ${t('meta')} set value = 'done' where key = 'install';
        raise notice 'Installed. Every snippet is recorded as included.';
    end if;
    if v_executed = 0 then
        raise notice ${ha ? `'%', case when ${MARKS_FINISHED} then 'No part of the phase finish had to run.' else 'Nothing to do.' end` : "'Nothing to do.'"};
    else
        raise notice 'Done: % ran.', pg_temp.migace_count(v_executed, 'step');
    end if;
${ha ? `    -- A phase finish that ran no part has still done something: from now on an older release is locked out.
    if ${MARKS_FINISHED} then
        raise notice 'The database is marked as finished at this release, %. Instances of an older release cannot start from now on.', ${FINGERPRINT_OF_RUN};
    end if;
` : ''}end
$migace$`,
        ...(ha ? [phasesFunction(t, ha), ...takeBackFunctions(t)] : []),
    ];
}

/**
 * For a script with phases: decides at the start of a run of one phase whether that phase may run on this database.
 *
 * - \`start\` runs on a database that is finished at a release that the script names as compatible, and on one that
 *   this script has started. On a database that is finishing or finished at this script nothing of it is left.
 * - \`finish\` runs on a database that this script has started. Its first act is the mark \`finishing\`, in this
 *   statement, which is a transaction of its own: from then on the fingerprint that older instances of the
 *   application read is that of this script, and their check fails.
 *
 * A run that does everything has no such rule, and a new database has no phases.
 */
/**
 * For a script with phases: the mark \`finishing\` can be taken back as long as this run has made it and no finish
 * part has run. The database is started again, older instances read their own fingerprint again, and the run ends.
 */
function takeBackFunctions(t: (name: string) => string): string[] {
    return [
        `create or replace function pg_temp.migace_marked_now() returns boolean language sql as $migace$
    select current_setting('migace.marked') = 'yes'
$migace$`,
        `create or replace function pg_temp.migace_take_back() returns void language plpgsql as $migace$
declare
    v_run bigint := nullif(current_setting('migace.run'), '')::bigint;
begin
    update ${t('meta')} f set value = b.value from ${t('meta')} b where f.key = 'fingerprint' and b.key = 'fingerprint-before';
    delete from ${t('meta')} where key = 'fingerprint-before';
    update ${t('meta')} set value = 'started ' || ${FINGERPRINT_OF_RUN} where key = '${PHASE_STATE}';
    update ${t('meta')} set value = 'done' where key = '${PHASE_RUN_STATE}';
    update ${t('run')} set ended_at = clock_timestamp(), outcome = 'taken back' where id = v_run;
    perform pg_temp.migace_log('taken back', null, null, null, 'The phase finish was refused before its first part. The mark finishing is taken back.');
    perform set_config('migace.marked', '', false);
    raise notice 'The phase finish was refused. The mark is taken back: the database is started at % again.', ${FINGERPRINT_OF_RUN};
end
$migace$`,
    ];
}

/**
 * What the message of a refused phase start says about the compatible releases. Two fingerprints tell nobody which
 * releases are meant; where the project knows their names, the message has them. Nothing for a plan without names.
 */
function compatibleText(ha: PlanHa): string {
    if (ha.names === undefined) {
        return '';
    }
    // A release is named with its fingerprint, never alone: two builds can carry the same version.
    const names = ha.compatible.flatMap(fingerprint => (ha.names![fingerprint] === undefined ? [] : [`${ha.names![fingerprint]} (${fingerprint})`]));
    if (names.length === 0) {
        return 'The script names no release as compatible: no release of the project has ha-relevant: true from the HA baseline on. ';
    }
    const listed = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
    const holds = names.length === 1 ? 'this database does not hold its fingerprint' : `this database holds the fingerprint of ${names.length === 2 ? 'neither' : 'none of them'}`;
    return `Compatible ${names.length === 1 ? 'is the release' : 'are the releases'} ${listed}; ${holds}. `
        + 'It has run another script: one that was built before a release, or one that no release file records. ';
}

/**
 * The release behind each fingerprint of the compatible list, where the plan knows it. Only those: the script of a
 * release is written before the release has a file, so a name outside the list would give the same project two scripts.
 */
function namesOfCompatible(ha: PlanHa): Record<string, string> {
    return Object.fromEntries(ha.compatible.flatMap(fingerprint => (ha.names?.[fingerprint] === undefined ? [] : [[fingerprint, ha.names[fingerprint]]])));
}

function phasesFunction(t: (name: string) => string, ha: PlanHa): string {
    return `create or replace function pg_temp.migace_phases() returns void language plpgsql as $migace$
declare
    v_phase text := current_setting('migace.phase');
    v_script text := ${FINGERPRINT_OF_RUN};
    v_state text;
    v_at text;
    v_where text;
    v_message text;
    v_broken record;
    v_part record;
    -- A dry run has no run of its own in the ledger: every run that the ledger has is one before it.
    v_run bigint := coalesce(nullif(current_setting('migace.run'), '')::bigint, 9223372036854775807);
begin
    if current_setting('migace.failed') <> '' or (nullif(current_setting('migace.run'), '') is null and not ${DRY}) or ${WHOLE_RUN} then
        return;
    end if;
    -- A database on which the upgrade to another release failed, and no run has ended well since: what that run left
    -- is the state of no release, so no rolling upgrade starts from it. A full run, with the application stopped, does.
    -- Broken is only a part whose statement the database refused with an error of its own: the outcome failed. A run
    -- that gave up at a lock (the error 55P03 of its last try) and a run that ended without a word have outcomes of
    -- their own and broke nothing: the next run goes on at that part. A run that was only refused tried no part and
    -- does not count; a failed run of this script is a try to repeat.
    select r.id, r.fingerprint into v_broken from ${t('run')} r
    where r.id < v_run and r.outcome = 'failed' and r.fingerprint is distinct from v_script
        and exists (select 1 from ${t('part_run')} p where p.run_id = r.id)
        and not exists (select 1 from ${t('run')} l where l.id > r.id and l.id < v_run and l.outcome in ('done', 'nothing to do'))
    order by r.id desc limit 1;
    if found then
        select p.snippet_name, p.part, p.state, coalesce(p.ended_at, p.started_at) as at into v_part from ${t('part_run')} p
        where p.run_id = v_broken.id order by (p.state in ('failed', 'started')) desc, p.id desc limit 1;
        v_message := 'The upgrade of this database to another release failed and was not repaired: ' || v_part.snippet_name || ', part ' || v_part.part
            || ' failed on ' || to_char(v_part.at at time zone 'UTC', 'YYYY-MM-DD HH24:MI')
            || ' UTC, in a run of the script ' || coalesce((${literal(JSON.stringify(namesOfCompatible(ha)))}::jsonb ->> v_broken.fingerprint) || ' (' || v_broken.fingerprint || ')', v_broken.fingerprint)
            || '. A rolling upgrade does not start from what that run left. The instances of the application that run now are not touched and go on. '
            || 'To upgrade this database, stop the application and run this script without a phase.';
        -- refusal: an upgrade that failed and was not repaired
        perform pg_temp.migace_refuse(v_message);
        return;
    end if;
    select value into v_state from ${t('meta')} where key = '${PHASE_STATE}';
    -- A database that a script without phases brought up to date is finished at the fingerprint it holds.
    if v_state is null then
        select 'finished ' || f.value into v_state from ${t('meta')} f
        where f.key = 'fingerprint' and not exists (select 1 from ${t('meta')} r where r.key = '${RUN_STATE}' and r.value <> 'done');
    end if;
    if v_state = 'finished ' || v_script or (v_phase = 'start' and v_state = 'finishing ' || v_script) then
        perform set_config('migace.phase_done', 'yes', false);
        return;
    end if;
    -- The release behind the fingerprint of the state, where the script knows its name.
    v_at := substring(v_state from ' (.*)$');
    v_where := coalesce('The database is ' || split_part(v_state, ' ', 1) || ' at ' || coalesce((${literal(JSON.stringify(namesOfCompatible(ha)))}::jsonb ->> v_at) || ' (' || v_at || ')', v_at) || '.',
        'The database is at no state of an upgrade: no run of a migration script has ended on it without a failure.');
    if v_phase = 'start' then
        if v_state = 'started ' || v_script or (v_state like 'finished %' and substring(v_state from 10) = any (${list(ha.compatible)})) then
            return;
        end if;
        v_message := v_where || ' The phase start of this script, ' || v_script || ', runs on a database that is finished at a release which the script names as compatible, '
            || 'or that it has started itself. ' || ${literal(compatibleText(ha))}
            || 'Two ways out: finish the upgrade before, with the phase finish of its script; or upgrade with the application stopped, without a phase.';
    elsif v_state = 'started ' || v_script then
        -- The phase finish would make its mark here. A dry run makes none.
        if ${DRY} then
            return;
        end if;
        insert into ${t('meta')} (key, value) select 'fingerprint-before', value from ${t('meta')} where key = 'fingerprint'
        on conflict (key) do update set value = excluded.value;
        insert into ${t('meta')} (key, value) values ('fingerprint', v_script) on conflict (key) do update set value = excluded.value;
        update ${t('meta')} set value = 'finishing ' || v_script where key = '${PHASE_STATE}';
        perform set_config('migace.marked', 'yes', false);
        return;
    elsif v_state = 'finishing ' || v_script then
        return;
    else
        v_message := v_where || ' The phase finish of this script, ' || v_script || ', runs after its phase start, and start has not run here.';
    end if;
    -- refusal: a phase that is not allowed
    perform pg_temp.migace_refuse(v_message);
end
$migace$`;
}

/** What every run does at its end: the row of the run, the fingerprint, and the error if a part failed. */
function finish(): Section[] {
    return [
        statement('select pg_temp.migace_finish()'),
        statement(`do $migace$
begin
    if current_setting('migace.failed') <> '' and current_setting('migace.dry_stop') = 'yes' then
        raise notice '%', current_setting('migace.failed');
    elsif current_setting('migace.further') = 'yes' then
        raise exception using message = current_setting('migace.failed'), errcode = '${FURTHER_CODE}';
    elsif current_setting('migace.failed') <> '' then
        raise exception '%', current_setting('migace.failed');
    end if;
end
$migace$`),
    ];
}

/**
 * The statements after "-- @migace finally", which a runner sends also after an error. They leave the session as it was
 * before the run: its search path and limits, no lock and no function of MIG-Ace, and no setting of the run.
 */
function cleanUp(ha: boolean, t: (name: string) => string): Section[] {
    return [
        // A statement failed where the script could record nothing: one outside a transaction, whose error the database
        // gave to the runner alone. The session lives, so the run did not end without a word: it failed at that part.
        // A runner tells the script the code and the message of the error before these statements. Then the try gets
        // them, as the try of a step inside a transaction does, and what the statement left goes at once. A statement
        // that ended by the limit of a lock gave up there: the run is not failed, and breaks no installation. Without
        // a word of the runner the try stays as it is, started: the next run abandons it and clears away what it left.
        statement(`do $migace_in_schema$
begin
    -- Without a run there is no ledger to write to, and its schema is not known: a database that was up to date got no statement.
    if nullif(current_setting('migace.run', true), '') is null or coalesce(current_setting('migace.failed', true), '') <> '' then
        return;
    end if;
    -- A session that is not the one of the run records nothing for it.
    if coalesce(current_setting('migace.session_pid', true), '') <> pg_backend_pid()::text then
        return;
    end if;
    execute replace($migace_body$do $migace$
declare
    v_run bigint := current_setting('migace.run')::bigint;
    v_try record;
    v_at text;
    v_code text := nullif(current_setting('migace.error_code', true), '');
    v_message text := nullif(current_setting('migace.error_message', true), '');
    v_cleanup text := nullif(current_setting('migace.cleanup', true), '');
    v_gave_up boolean;
    v_older text;
    -- The limit of the wait of the statement, which is still that of the session.
    v_waited text := current_setting('lock_timeout');
begin
    if not exists (select 1 from ${t('run')} where id = v_run and outcome = 'running') then
        return;
    end if;
    select p.id, p.snippet_name, p.part, p.step into v_try from ${t('part_run')} p
    where p.id = nullif(current_setting('migace.try', true), '')::bigint and p.state = 'started';
    v_at := format('%s, part %s', v_try.snippet_name, v_try.part);
    v_gave_up := v_try.id is not null and v_code = '55P03';
    if v_try.id is not null and v_code is not null then
        -- What the statement left goes with the limit of one wait.
        perform set_config('lock_timeout', coalesce(nullif(current_setting('migace.lock_timeout', true), ''), '${LIMITS.lock_timeout}'), true);
        if v_cleanup is not null then
            begin
                execute v_cleanup;
            exception when others then
                -- The next run takes it away, before it tries the statement again.
                null;
            end;
        end if;
        if v_gave_up then
            v_older := pg_temp.migace_older();
            v_message := format('no lock within %s. The statement waited for a lock, or for a transaction of this database that began before it%s. Nothing is wrong with the database: start the same run again.',
                v_waited, coalesce('. Open now: ' || v_older, ''));
        end if;
        update ${t('part_run')} set state = 'failed', ended_at = clock_timestamp(), error_code = v_code, error_message = v_message where id = v_try.id;
        insert into ${t('log')} (run_id, at, event, snippet_name, part, step, message)
        values (v_run, clock_timestamp(), case when v_gave_up then 'gave up at a lock' else 'failed' end, v_try.snippet_name, v_try.part, v_try.step, v_message);
        if not v_gave_up then
            perform pg_temp.migace_undo_before((select p.snippet_uid from ${t('part_run')} p where p.id = v_try.id), v_try.snippet_name, v_try.part, v_try.step);
        end if;
    end if;
    update ${t('run')} set ended_at = clock_timestamp(), outcome = case when v_gave_up then 'gave up at a lock' else 'failed' end where id = v_run;
    insert into ${t('log')} (run_id, at, event, message) values (v_run, clock_timestamp(), 'run ended', case when v_gave_up then 'gave up at a lock' else 'failed' end);
    insert into ${t('meta')} (key, value) values (${ha ? RUN_STATE_KEY : `'${RUN_STATE}'`}, case when v_gave_up then 'no lock' else 'failed' end || coalesce(': ' || v_at, ''))
    on conflict (key) do update set value = excluded.value;
end
$migace$$migace_body$, '${SCHEMA}', quote_ident(${RUN_SCHEMA}));
end
$migace_in_schema$`),
        // A dry run held the session read-only. It takes writes again from here, also for the functions of the script, which go below.
        // One statement gives back what the run set for its session and releases its lock: both or neither, so that a
        // session never keeps the settings of a run without the lock that marks it. It does so in a session that holds
        // a lock which a run took there and that has kept what it had before: the session of this run, or one in which
        // an earlier run left both.
        // A session that has the note of a run and no such lock has nothing to give back; the note goes, so that it is
        // not taken for the session of a later run.
        // A session without a note is not the one in which this run began: a pooler stands between the run and the
        // server, and the settings are still where they were set, in a session that holds the lock of the run. That is
        // the last word of the run, with an error code, so that no command ends well behind it.
        statement(`do $migace$
declare
    v_left text;
    v_message text;
    v_lock record;
begin
    -- Only a lock that a run took in this session: one that the session held before belongs to another run.
    if coalesce(current_setting('migace.lock_taken', true), '') = 'yes' and current_setting('migace.session_saved', true) = 'yes' and ${HOLDS_A_LOCK} then
        perform set_config('search_path', current_setting('migace.session_search_path'), false),
            set_config('lock_timeout', current_setting('migace.session_lock_timeout'), false),
            set_config('statement_timeout', current_setting('migace.session_statement_timeout'), false),
            set_config('timezone', current_setting('migace.session_time_zone'), false),
            set_config('default_transaction_read_only', current_setting('migace.session_read_only'), false);
        -- Behind the last word that this block can say: the session sends what it sent before.
        if current_setting('migace.session_client_messages', true) in ('warning', 'error') then
            perform set_config('client_min_messages', current_setting('migace.session_client_messages'), false);
        end if;
        begin
            perform set_config('client_connection_check_interval', current_setting('migace.session_client_check'), false);
        exception when others then
            null;
        end;
        -- The lock of the run in its schema, and the lock of a dry run, which is a shared one. A lock of another schema belongs to another run.
        for v_lock in select l.objid, l.mode from pg_locks l where l.locktype = 'advisory' and l.granted and l.pid = pg_backend_pid()
                and l.classid = 1296648001 and l.objsubid = 1 and l.database = (select oid from pg_database where datname = current_database())
                and l.objid = to_regnamespace(quote_ident(nullif(current_setting('migace.run_schema', true), ''))) loop
            if v_lock.mode = 'ExclusiveLock' then
                perform pg_advisory_unlock((1296648001::bigint << 32) | v_lock.objid::bigint);
            else
                perform pg_advisory_unlock_shared((1296648001::bigint << 32) | v_lock.objid::bigint);
            end if;
        end loop;
        perform set_config('migace.lock_taken', '', false);
        return;
    end if;
    if ${HERE} then
        perform set_config('migace.session_pid', '', false);
        return;
    end if;
    -- A runner that found the database up to date sends the last statements alone, and says so first, in this session.
    -- Nothing began, so nothing is to give back, and a run of somebody else that holds the lock of the schema at this
    -- moment is none of this run.
    if coalesce(current_setting('migace.nothing_sent', true), '') = 'yes' then
        return;
    end if;
    v_left := ${LEFT_BEHIND};
    if v_left is not null then
        v_message := 'The last statements of this run reached another session of the database than the one in which it began: a pooler stands between this run and the server.'
            || ${stayedIn('v_left')};
        -- Said as a line of its own too: a runner reports the first error of a run, and this one can come behind another.
        raise notice '%', v_message;
        raise exception using errcode = '${SETTINGS_STAYED}', message = v_message;
    end if;
end
$migace$`),
        statement(`do $migace$
declare
    v_function regprocedure;
begin
    for v_function in select p.oid::regprocedure from pg_proc p where p.pronamespace = pg_my_temp_schema() and p.proname like 'migace\\_%' loop
        execute 'drop routine ' || v_function;
    end loop;
end
$migace$`),
        // The last statement with a backslash in a text stands before this one: from here on the session reads as it did before the run.
        statement(`select set_config('standard_conforming_strings', current_setting('migace.session_strings'), false)
where current_setting('migace.session_saved', true) = 'yes'`),
        // What the caller named as a parameter goes first, also a name that this script does not know: the list itself is one of the settings below.
        statement(`select set_config('migace.' || trim(name), '', false)
from unnest(string_to_array(coalesce(current_setting('migace.parameters', true), ''), ',')) as name where trim(name) ~ '^[A-Za-z_][A-Za-z0-9_]*$'`),
        statement(`select set_config('migace.' || name, '', false) from unnest(${list([...RUN_SETTINGS, ...(ha ? PHASE_SETTINGS : [])])}) as name`),
    ];
}
