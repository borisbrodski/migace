import { describe, expect, test } from 'vitest';
import { missingLine, withoutTheRun } from '../../tests/mistakes/pages.js';

describe('A line of a page or of a transcript, without what differs from run to run', () => {
    test('has the command of the runner without its start and its connection, and without the note of the transcript', () => {
        expect(withoutTheRun('$ java -cp migace-runner.jar:postgresql.jar org.openbrod.migace.Main --url jdbc:postgresql://db.example.org:5432/bookshop --user bookshop --phase start migration-script-pg.sql'))
            .toBe('$ runner --phase start migration-script-pg.sql');
        expect(withoutTheRun('$ java … org.openbrod.migace.Main --url … --user … --phase start migration-script-pg.sql  # the script of 1.5.0')).toBe('$ runner --phase start migration-script-pg.sql');
        expect(withoutTheRun('$ java … org.openbrod.migace.Main --url … --user … migration-script-pg.sql   # the script of repair')).toBe('$ runner migration-script-pg.sql');
    });

    test('has no time and no digits of a fingerprint or of a checksum', () => {
        expect(withoutTheRun('part fill failed on 2026-12-02 03:12 UTC, in a run of the script 1.5.0 (s1:27a78966…).')).toBe('part fill failed on <time>, in a run of the script 1.5.0 (s1:…).');
        expect(withoutTheRun(`(ran v1:${'a'.repeat(64)}, now v1:a362900f…)`)).toBe('(ran v1:…, now v1:…)');
    });
});

describe('The lines of a block of a page', () => {
    const printed = ['$ java … org.openbrod.migace.Main --url … --user … --check script.sql  # the script of 1.4.0', 'first', 'second', 'third', '(exit code 0)'].join('\n');

    test('are found in what was printed, in their order, with lines left out where the block has …', () => {
        expect(missingLine('$ java -jar runner.jar org.openbrod.migace.Main --url u --user me --check script.sql\n…\nsecond\nthird', printed)).toBeUndefined();
    });

    test('are not found in another order, and the first one that is missing is named', () => {
        expect(missingLine('second\nfirst', printed)).toBe('first');
        expect(missingLine('first\nfourth\nfifth', printed)).toBe('fourth');
    });
});
