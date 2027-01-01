import { describe, expect, test } from 'vitest';
import { INSTALLATIONS, KINDS, PLACES, readScenario, REPAIRS } from '../../tests/mistakes/scenario.js';
import { scenarios } from '../../tests/mistakes/scenarios.js';

const lines = (...text: string[]) => `${text.join('\n')}\n`;

/** A scenario that says everything, as its file has it. */
const WHOLE = [
    'about: A mandatory rule on a column with empty values',
    'kind: mandatory-rule',
    'place: middle',
    'repair-kind: edited',
    'ha: true',
    'mistake:',
    '  write:',
    '    migrations/20261201-0900-customer-phone.migql.yaml: |',
    '      migration: 20261201-0900-customer-phone',
    '  change:',
    '    - { file: schema/101-generated.sql, from: "email         varchar(255),", to: "email         varchar(255),\\n  phone varchar(40) not null," }',
    '  fails: { snippet: 20261201-0900-customer-phone, part: phone-mandatory, message: contains null values }',
    'rows:',
    "  - insert into customer (id, name, created_at, loyalty_level) values (900001, 'Ann', now(), 'BRONZE')",
    'by-hand:',
    "  - update customer set phone = '' where phone is null",
    'repair:',
    '  write:',
    '    migrations/20261201-0900-customer-phone.migql.yaml: |',
    '      migration: 20261201-0900-customer-phone',
    'installations:',
    '  never-there: { start: runs }',
    '  lucky: { start: runs }',
    '  broken:',
    '    start: refused',
    '    rows:',
    '      - { query: "select count(*) from customer where phone is null", gives: [["0"]] }',
    '  repaired-by-hand: { start: runs }',
    '  skips: { not-played: the release two before has the same rows as the broken one }',
];

// M7.18-AC-01
describe('A scenario of a release with a mistake', () => {
    test('is read from one file: what it is about, where it stands in the lists of the spec, the mistake, the rows, the repair, and what every installation gets', () => {
        const scenario = readScenario('phone', lines(...WHOLE));

        expect(scenario).toMatchObject({
            name: 'phone', about: 'A mandatory rule on a column with empty values', kind: 'mandatory-rule', place: 'middle', repairKind: 'edited', ha: true,
            mistake: {
                write: { 'migrations/20261201-0900-customer-phone.migql.yaml': 'migration: 20261201-0900-customer-phone\n' },
                change: [{ file: 'schema/101-generated.sql', from: 'email         varchar(255),', to: 'email         varchar(255),\n  phone varchar(40) not null,' }],
                fails: { snippet: '20261201-0900-customer-phone', part: 'phone-mandatory', message: 'contains null values' },
            },
            rows: ["insert into customer (id, name, created_at, loyalty_level) values (900001, 'Ann', now(), 'BRONZE')"],
            byHand: ["update customer set phone = '' where phone is null"],
            repair: { write: { 'migrations/20261201-0900-customer-phone.migql.yaml': 'migration: 20261201-0900-customer-phone\n' }, change: [] },
            installations: {
                'never-there': { start: 'runs', rows: [], says: [] },
                broken: { start: 'refused', rows: [{ query: 'select count(*) from customer where phone is null', gives: [['0']] }] },
                skips: { notPlayed: 'the release two before has the same rows as the broken one' },
            },
        });
        expect(scenario.between).toBeUndefined();
    });

    test('has an entry for every installation: one that is left out without a word is an error that names it', () => {
        const without = WHOLE.filter(line => !line.startsWith('  skips:') && !line.startsWith('  lucky:'));

        expect(() => readScenario('phone', lines(...without))).toThrow('tests/mistakes/scenarios/phone/scenario.yaml: installations has no entry for lucky, skips. '
            + 'Every scenario says what each installation gets, or why it is not played: not-played: <reason>.');
    });

    // M7.19-AC-12
    test('may say that the session of the run is lost while its part waits for what another session holds; without such a session that is an error', () => {
        const lost = WHOLE.map(line => (line.startsWith('  fails:') ? `${line}\n  loses-session: true` : line));

        expect(readScenario('phone', lines(...lost, 'holds:', '  - lock table customer in access share mode')).mistake.losesSession).toBe(true);
        expect(readScenario('phone', lines(...WHOLE)).mistake.losesSession).toBe(false);
        expect(() => readScenario('phone', lines(...lost))).toThrow('mistake.loses-session needs holds: the session of the run is ended while its part waits for the lock that another session holds.');
    });

    test('names a kind of mistake, a place and a kind of repair of the lists of the spec', () => {
        const with_ = (line: string, other: string) => lines(...WHOLE.map(each => (each.startsWith(line) ? other : each)));

        expect(() => readScenario('phone', with_('kind:', 'kind: bad-luck'))).toThrow(`kind is bad-luck. The kinds of mistake: ${KINDS.join(', ')}.`);
        expect(() => readScenario('phone', with_('place:', 'place: nowhere'))).toThrow(`place is nowhere. The places of a mistake: ${PLACES.join(', ')}.`);
        expect(() => readScenario('phone', with_('repair-kind:', 'repair-kind: prayer'))).toThrow(`repair-kind is prayer. The kinds of repair: ${REPAIRS.join(', ')}.`);
    });

    test('expects of an installation that the phase start runs or is refused, and with rolling upgrades says so for every installation that is played', () => {
        const with_ = (line: string, other: string) => lines(...WHOLE.map(each => (each.startsWith(line) ? other : each)));

        expect(() => readScenario('phone', with_('  lucky:', '  lucky: { start: perhaps }'))).toThrow('installations.lucky.start is perhaps. It is runs or refused.');
        expect(() => readScenario('phone', with_('  lucky:', '  lucky: {}'))).toThrow('installations.lucky has no start: with rolling upgrades the scenario says whether the phase start of the repair runs or is refused.');
        // Without rolling upgrades there is no phase: every upgrade is a full run.
        const plain = lines(...WHOLE.map(each => (each === 'ha: true' ? 'ha: false' : each.replace(/\{ start: runs \}/, '{}').replace('    start: refused', '    rows: []').replace(/^ {4}rows:$/, '    more-rows:'))));
        expect(() => readScenario('phone', plain)).toThrow('installations.broken has the key more-rows');
        expect(readScenario('phone', plain.replace('    more-rows:\n      - { query: "select count(*) from customer where phone is null", gives: [["0"]] }\n', '')).installations.lucky).toEqual({ rows: [], says: [] });
    });

    test('refuses a key that it does not know, with the keys that it has', () => {
        expect(() => readScenario('phone', lines(...WHOLE, 'surprise: yes'))).toThrow('has the key surprise. The keys of a scenario: about, kind, place, repair-kind, ha, found-by-the-proof, mistake, rows, holds, by-hand, between, repair, installations.');
    });

    // M7.39-AC-10: the proof learned to find the mistake of a scenario, which stays for the installations that have it.
    test('can say that the proof finds its mistake today, with a piece of what mig test says; without the key the proof is to pass', () => {
        expect(readScenario('phone', lines(...WHOLE, 'found-by-the-proof: The proof wrote a row into book')).foundByTheProof).toBe('The proof wrote a row into book');
        expect(readScenario('phone', lines(...WHOLE))).not.toHaveProperty('foundByTheProof');
    });

    test('can say more about the run of the release with the mistake: its options, and a session that holds something while it runs', () => {
        const scenario = readScenario('phone', lines(...WHOLE.map(each => (each.startsWith('  fails:')
            ? `${each}\n  options: [--param, lock_timeout=300ms]\nholds:\n  - lock table customer in access share mode` : each))));

        expect(scenario.mistake.options).toEqual(['--param', 'lock_timeout=300ms']);
        expect(scenario.holds).toEqual(['lock table customer in access share mode']);
        expect(readScenario('phone', lines(...WHOLE))).toMatchObject({ mistake: { options: [] }, holds: [] });
    });

    test('can name texts that the upgrade of an installation to the repair must print', () => {
        const scenario = readScenario('phone', lines(...WHOLE.map(each => (each.startsWith('  lucky:') ? '  lucky: { start: runs, says: ["already done, in another version"] }' : each))));

        expect(scenario.installations.lucky).toEqual({ start: 'runs', rows: [], says: ['already done, in another version'] });
    });

    test('takes a release that repairs nothing as a kind of repair: the next release comes, and the part is as it was', () => {
        expect(REPAIRS).toContain('next-release');
    });

    test('knows the five installations, in the order in which they are played', () => {
        expect(INSTALLATIONS).toEqual(['never-there', 'lucky', 'broken', 'repaired-by-hand', 'skips']);
    });
});

describe('The scenarios of a release with a mistake, as a set', () => {
    const all = scenarios();
    const the = <T>(values: T[]) => [...new Set(values)].sort();

    // M7.18-AC-02
    test('have every kind of mistake at least once', () => {
        expect(the(all.map(scenario => scenario.kind))).toEqual(the([...KINDS]));
    });

    // M7.18-AC-03
    test('have every place of the mistake at least once: the first part, one in the middle, the phase start, the phase finish, and a project without phases', () => {
        expect(the(all.map(scenario => scenario.place))).toEqual(the([...PLACES]));
        // A place of a phase needs a project with rolling upgrades, and the place without phases a project without them.
        expect(all.filter(scenario => (scenario.place === 'start' || scenario.place === 'finish') && !scenario.ha).map(scenario => scenario.name)).toEqual([]);
        expect(all.filter(scenario => scenario.place === 'without-phases' && scenario.ha).map(scenario => scenario.name)).toEqual([]);
    });

    // M7.18-AC-04
    test('have every kind of repair at least once, and the one two releases later has a release in between', () => {
        expect(the(all.map(scenario => scenario.repairKind))).toEqual(the([...REPAIRS]));
        expect(all.filter(scenario => (scenario.repairKind === 'two-releases-later') !== (scenario.between !== undefined)).map(scenario => scenario.name)).toEqual([]);
    });

    // M7.18-AC-05
    test('play the broken installation in every scenario, and say why where another one is not played', () => {
        expect(all.filter(scenario => 'notPlayed' in scenario.installations.broken).map(scenario => scenario.name)).toEqual([]);
    });
});
