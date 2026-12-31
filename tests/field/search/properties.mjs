// properties.mjs — what must hold, whatever the scenario (T8, section 2). Each property reads the record of play.mjs
// and says yes or no, with the reason. A property that does not apply to a record says nothing.
const lines = (one, other) => one.filter(each => !other.includes(each));
const difference = (was, is, say = ['missing', 'too much']) => {
    const missing = lines(was, is), more = lines(is, was);
    return missing.length + more.length === 0 ? undefined : [...missing.slice(0, 4).map(each => `${say[0]}: ${each}`), ...more.slice(0, 4).map(each => `${say[1]}: ${each}`)].join('; ');
};
const upgrades = record => record.steps.filter(entry => entry.upgrade);
const good = entry => entry.again.length === 0 ? entry.runs.some(each => each.code === 0) : entry.again.at(-1).code === 0;
/** A phase start leaves the database between two releases: it is not at the state of the release yet. */
const whole = entry => (entry.step.phase ?? 'all') !== 'start';
/** What an administrator added or took away by hand before is no difference of MIG-Ace. A scenario names it. */
const allowed = record => new RegExp(record.scenario.differs ?? '^$');

export const PROPERTIES = {
    P1: ['after an upgrade that ended well, the schema is that of a fresh install', record => upgrades(record).filter(entry => good(entry) && whole(entry)).map(entry => {
        const keep = each => !allowed(record).test(each);
        return difference(entry.reference.filter(keep), entry.catalog.filter(keep));
    })],
    P2: ['a second run finds nothing to do', record => upgrades(record).filter(good).map(entry => {
        const said = entry.again.at(-1).out;
        return entry.again.length > 0 && !/Nothing to do|up to date|No part of the phase|has run on this database|is finished at/.test(said) ? `the last run said: ${said.trim().split('\n').at(-1)}` : undefined;
    })],
    P3: ['a dry run changes nothing', record => upgrades(record).map(entry => entry.dryChanged ? 'the state of the database was another one after the dry run' : undefined)],
    P3b: ['what the dry run named is what the run did', record => upgrades(record).filter(entry => !entry.step.interrupt && entry.step.expect !== 'failure' && (entry.step.runs ?? 1) === 1 && entry.dry.code === 0 && entry.runs[0].code === 0).map(entry => {
        const parts = (text, word) => [...text.matchAll(new RegExp(`(?:NOTICE:\\s+)?(\\S+, part [^:\\n]+): ${word}`, 'g'))].map(each => each[1]).sort();
        return difference([...new Set(parts(entry.dry.out, 'would (?:run|be tried)'))], [...new Set(parts(entry.runs[0].out, 'done'))], ['named and not run', 'run and not named']);
    })],
    P4: ['no two runs changed the database at the same time', record => upgrades(record).map(entry => {
        const runs = entry.ledger.runs.map(each => [Date.parse(each.started_at), Date.parse(each.last), each.id]);
        const met = runs.flatMap((one, i) => runs.slice(i + 1).filter(other => one[0] < other[1] && other[0] < one[1]).map(other => `runs ${one[2]} and ${other[2]}`));
        return met.length > 0 ? `the ledger has them at the same time: ${met.join(', ')}` : undefined;
    })],
    P5: ['after an interruption the same script ends the upgrade', record => upgrades(record).filter(entry => entry.step.interrupt).map(entry =>
        good(entry) ? undefined : `after ${entry.again.length} more runs it still ends with ${entry.again.at(-1)?.code}: ${entry.again.at(-1)?.out.trim().split('\n').slice(-3).join(' / ').slice(0, 400)}`)],
    P5b: ['no part is recorded as done twice', record => upgrades(record).map(entry => {
        const done = entry.ledger.parts.filter(each => each.state === 'done').map(each => `${each.snippet_name}, part ${each.part}, step ${each.step}`);
        const twice = done.filter((each, i) => done.indexOf(each) !== i);
        return twice.length > 0 ? `done twice: ${[...new Set(twice)].slice(0, 5).join('; ')}` : undefined;
    })],
    P6: ['rows that no part meant to change are unchanged', record => upgrades(record).filter(good).map(entry => {
        const meant = new RegExp(record.scenario.changes ?? '^$'), changed = [];
        for (const [table, was] of Object.entries(entry.rowsBefore)) {
            const is = entry.rowsAfter[table];
            if (!is) { if (!meant.test(table)) { changed.push(`the table ${table} is gone`); } continue; }
            if (was.rows !== is.rows && !meant.test(table)) { changed.push(`${table} has ${is.rows} rows, and had ${was.rows}`); }
            for (const [column, sum] of Object.entries(was.columns)) {
                const name = `${table}.${column}`;
                if (is.columns[column] === undefined ? !meant.test(name) : is.columns[column] !== sum && !meant.test(name)) { changed.push(is.columns[column] === undefined ? `${name} is gone` : `${name} has other values`); }
            }
        }
        return changed.length > 0 ? changed.slice(0, 5).join('; ') : undefined;
    })],
    P13: ['a run that failed says what stopped it, and the ledger has it', record => upgrades(record).flatMap(entry => entry.runs.filter(each => !each.disturbed && each.code !== 0).map(each => {
        if (each.timedOut) { return 'the run did not end'; }
        if (!/ERROR|error|FATAL/.test(each.out)) { return `no error in its output: ${each.out.slice(-200)}`; }
        const failed = entry.afterRuns.parts.filter(part => part.state === 'failed');
        return /FAILED/.test(each.out) && failed.every(part => !part.error_message) ? 'the output names a failed part and the ledger has no message' : undefined;
    }))],
    P13b: ['a run whose session the server ended says so in the words of the server', record => upgrades(record).filter(entry => entry.step.interrupt?.kind === 'cut').flatMap(entry =>
        entry.runs.filter(each => each.code !== 0 && /sessions ended: [1-9]/.test(each.disturbed ?? '')).map(each => /terminating connection/.test(each.out) ? undefined : `its last line: ${each.out.trim().split('\n').at(-1)}`))],
    P14: ['nothing stays behind that MIG-Ace made for a time', record => upgrades(record).filter(entry => good(entry)).map(entry =>
        entry.left.length > 0 ? entry.left.slice(0, 5).map(each => `${each.kind} ${each.name}`).join('; ') : undefined)],
    P14b: ['no run stays "running" in the ledger when none goes on', record => upgrades(record).filter(good).map(entry => {
        const open = entry.ledger.runs.filter(each => each.outcome === 'running');
        return open.length > 0 ? `run ${open.map(each => each.id).join(', ')} of ${entry.ledger.runs.length}; the runs after: ${entry.again.map(each => each.out.trim().split('\n').at(-1).slice(0, 90)).join(' | ')}` : undefined;
    })],
    player: ['every other step of the scenario went well', record => record.steps.filter(entry => !entry.upgrade).map(entry =>
        entry.code === 0 ? undefined : `${JSON.stringify(entry.step).slice(0, 80)} ended with ${entry.code}: ${entry.out.trim().split('\n').slice(-2).join(' / ').slice(0, 300)}`)],
    met: ['an interruption at a part met it', record => upgrades(record).filter(entry => entry.step.interrupt?.part).map(entry =>
        /was killed|sessions ended: [1-9]|server crashed/.test(entry.runs[0].disturbed ?? '') ? undefined : `${entry.runs[0].disturbed}`)],
    expect: ['an upgrade ends as the scenario says', record => upgrades(record).map(entry => {
        if (entry.step.interrupt) { return undefined; }
        const well = entry.runs.every(each => each.code === 0);
        return well === (entry.step.expect !== 'failure') ? undefined : `expected ${entry.step.expect ?? 'success'}: ${entry.runs.map(each => `${each.code}: ${each.out.trim().split('\n').at(-1)}`).join(' | ').slice(0, 400)}`;
    })],
};

export function judge(record) {
    return Object.entries(PROPERTIES).flatMap(([property, [what, check]]) => {
        const why = check(record);
        if (why.length === 0) { return []; }
        const broken = why.filter(each => each !== undefined);
        return [{ property, what, holds: broken.length === 0, ...(broken.length > 0 ? { why: broken.join(' || ') } : {}) }];
    });
}
