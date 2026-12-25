import * as fs from 'node:fs';
import * as path from 'node:path';
import { firstState, gradle, sampleCopy } from './support.js';

const SAMPLE = 'spring-boot-bookshop';
export const PROJECT = 'src/main/migace';
const SETTINGS = 'name: bookshop\nha:\n  enabled: true\n';

const failed = (what: string, output: string): never => {
    throw new Error(`${what} failed:\n${output}`);
};

/**
 * The sample as a project with rolling upgrades, in its two states. The sample itself has none; a copy gets them:
 * a name for its setup, `ha.enabled`, its release 1.0.0 written again as a relevant one, and that release as the
 * HA baseline. Each state is built once, with the proof of the build.
 */
export const built: { first?: string, second?: string, third?: string, proof?: string } = {};

export function first(): string {
    built.first ??= (() => {
        const folder = sampleCopy(SAMPLE, copy => {
            firstState(SAMPLE)(copy);
            fs.writeFileSync(path.join(copy, PROJECT, 'migace.yaml'), SETTINGS);
            // The release file of the sample holds the fingerprint of a script without phases. The release is written again.
            fs.rmSync(path.join(copy, PROJECT, 'releases/1.0.0.yaml'));
        });
        // On Windows the wrapper of Gradle is started by a shell, where an argument with a space needs quotes.
        const released = gradle(folder, 'migRelease', process.platform === 'win32' ? '--args="1.0.0 --ha-relevant"' : '--args=1.0.0 --ha-relevant');
        if (released.code !== 0) {
            failed('The release of the first state', released.output);
        }
        fs.writeFileSync(path.join(folder, PROJECT, 'migace.yaml'), `${SETTINGS}  baseline: 1.0.0\n`);
        const { code, output } = gradle(folder, 'build');
        return code === 0 ? folder : failed('The build of the first state', output);
    })();
    return built.first;
}

export function second(): string {
    built.second ??= (() => {
        const folder = sampleCopy(SAMPLE, copy => {
            for (const file of ['migace.yaml', 'releases/1.0.0.yaml']) {
                fs.copyFileSync(path.join(first(), PROJECT, file), path.join(copy, PROJECT, file));
            }
        });
        const { code, output } = gradle(folder, 'build');
        built.proof = output;
        return code === 0 ? folder : failed('The build of the second state', output);
    })();
    return built.second;
}

/**
 * The snippet of the third state: three parts of the phase start and three of the phase finish. The second part of
 * each phase inserts a customer with a fixed key: a row with that key in the way makes it fail, and without it the
 * part passes. A new row breaks no version of the application, so the proof allows it in both phases.
 */
export const THIRD = {
    snippet: '20261223-0900-book-indexes',
    start: { part: 'shop-customer', id: 1000001 },
    finish: { part: 'archive-customer', id: 1000002 },
    /** What PostgreSQL says when the row is in the way. */
    failure: 'duplicate key value violates unique constraint "customer_pkey"',
};
const THIRD_SNIPPET = `migration: ${THIRD.snippet}
uid: 01MAEK7Q2D3E0Z655AVWFCK3AD
doc: Indexes for the search of books, and the two customers of the shop itself

parts:
  - by-language:
      do: create index ix_book_language on book (language)
  - ${THIRD.start.part}:
      doc: The shop buys for itself as this customer.
      do: insert into customer (id, name) values (${THIRD.start.id}, 'The shop')
  - by-author:
      do: create index ix_book_author on book (author)
  - by-price:
      do: create index ix_book_price on book (price_cents)
      phase: finish
  - ${THIRD.finish.part}:
      doc: Returned books go to this customer.
      do: insert into customer (id, name) values (${THIRD.finish.id}, 'The archive')
      phase: finish
  - by-title:
      do: create index ix_book_title on book (title)
      phase: finish

testdata:
  - table: book
    fill: all
  - table: book
    fill: required
  - table: customer
    fill: all
  - table: customer
    fill: required
`;
const THIRD_INDEXES = `create index ix_book_language on book (language);
create index ix_book_author on book (author);
create index ix_book_price on book (price_cents);
create index ix_book_title on book (title);
`;

/**
 * A third state, for an upgrade that fails in the middle: the second state released as 1.1.0, and one more snippet
 * whose parts are indexes, three in each phase. The application is that of the second state.
 */
export function third(): string {
    built.third ??= (() => {
        const folder = sampleCopy(SAMPLE, copy => {
            for (const file of ['migace.yaml', 'releases/1.0.0.yaml']) {
                fs.copyFileSync(path.join(first(), PROJECT, file), path.join(copy, PROJECT, file));
            }
        });
        // The second state is released: a rolling upgrade to the third state starts at it.
        const released = gradle(folder, 'migRelease', process.platform === 'win32' ? '--args="1.1.0 --ha-relevant"' : '--args=1.1.0 --ha-relevant');
        if (released.code !== 0) {
            failed('The release of the second state', released.output);
        }
        fs.writeFileSync(path.join(folder, PROJECT, `migrations/${THIRD.snippet}.migql.yaml`), THIRD_SNIPPET);
        fs.writeFileSync(path.join(folder, PROJECT, 'schema/110-indexes.sql'), THIRD_INDEXES);
        const { code, output } = gradle(folder, 'build');
        return code === 0 ? folder : failed('The build of the third state', output);
    })();
    return built.third;
}

/** The fingerprint file that a build packed into its JAR. */
export function packed(folder: string): { fingerprint: string, release?: string, name?: string, compatible?: Array<{ release?: string, fingerprint: string }> } {
    return JSON.parse(fs.readFileSync(path.join(folder, 'build/resources/main/META-INF/migace/migration-script-pg.json'), 'utf8')) as ReturnType<typeof packed>;
}
