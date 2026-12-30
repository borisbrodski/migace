import * as fs from 'node:fs';
import * as path from 'node:path';
import { gradle, nextState, sampleCopy } from './support.js';

const SAMPLE = 'spring-boot-bookshop';
export const PROJECT = 'src/main/migace';
const SETTINGS = 'dialects: [postgresql]\nname: bookshop\nha:\n  enabled: true\n';
/** The release that the first state is, the first one that a rolling upgrade can start at. */
export const FIRST_RELEASE = '1.3.0';
/** The release that the second state becomes for the third. */
const SECOND_RELEASE = '1.4.0';

const failed = (what: string, output: string): never => {
    throw new Error(`${what} failed:\n${output}`);
};

/** Writes a release of a copy with Gradle, as one whose instances can still be running. */
function release(folder: string, version: string): void {
    // On Windows the wrapper of Gradle is started by a shell, where an argument with a space needs quotes.
    const released = gradle(folder, 'migRelease', process.platform === 'win32' ? `--args="${version} --ha-relevant"` : `--args=${version} --ha-relevant`);
    if (released.code !== 0) {
        failed(`The release ${version}`, released.output);
    }
}

/** The files of the project that the first state made: its settings and its release files. The later states take them. */
function fromTheFirst(copy: string): void {
    const releases = path.join(first(), PROJECT, 'releases');
    fs.copyFileSync(path.join(first(), PROJECT, 'migace.yaml'), path.join(copy, PROJECT, 'migace.yaml'));
    fs.readdirSync(releases).forEach(file => fs.copyFileSync(path.join(releases, file), path.join(copy, PROJECT, 'releases', file)));
}

/**
 * The sample as a project with rolling upgrades, in its two states. The sample itself has none; a copy gets them:
 * a name for its setup, `ha.enabled`, its releases of before marked as releases of which no instance runs any more,
 * what it has today released as ${FIRST_RELEASE}, a relevant release, and that release as the HA baseline. The second state
 * is the next state of the sample. Each state is built once, with the proof of the build.
 */
export const built: { first?: string, second?: string, third?: string, proof?: string } = {};

export function first(): string {
    built.first ??= (() => {
        const folder = sampleCopy(SAMPLE, copy => {
            const releases = path.join(copy, PROJECT, 'releases');
            for (const file of fs.readdirSync(releases)) {
                const text = fs.readFileSync(path.join(releases, file), 'utf8');
                fs.writeFileSync(path.join(releases, file), text.replace(/^(fingerprint: .*)$/m, '$1\nha-relevant: false'));
            }
            fs.writeFileSync(path.join(copy, PROJECT, 'migace.yaml'), SETTINGS);
        });
        release(folder, FIRST_RELEASE);
        fs.writeFileSync(path.join(folder, PROJECT, 'migace.yaml'), `${SETTINGS}  baseline: ${FIRST_RELEASE}\n`);
        const { code, output } = gradle(folder, 'build');
        return code === 0 ? folder : failed('The build of the first state', output);
    })();
    return built.first;
}

export function second(): string {
    built.second ??= (() => {
        const folder = sampleCopy(SAMPLE, copy => {
            nextState(SAMPLE)(copy);
            fromTheFirst(copy);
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
      do: insert into customer (id, name, created_at, loyalty_level) values (${THIRD.start.id}, 'The shop', current_timestamp, 'BRONZE')
  - by-author:
      do: create index ix_book_author on book (author)
  - by-price:
      do: create index ix_book_price on book (price_cents)
      phase: finish
  - ${THIRD.finish.part}:
      doc: Returned books go to this customer.
      do: insert into customer (id, name, created_at, loyalty_level) values (${THIRD.finish.id}, 'The archive', current_timestamp, 'BRONZE')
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
 * A third state, for an upgrade that fails in the middle: the second state released, and one more snippet
 * whose parts are indexes, three in each phase. The application is that of the second state.
 */
export function third(): string {
    built.third ??= (() => {
        const folder = sampleCopy(SAMPLE, copy => {
            nextState(SAMPLE)(copy);
            fromTheFirst(copy);
        });
        // The second state is released: a rolling upgrade to the third state starts at it.
        release(folder, SECOND_RELEASE);
        fs.writeFileSync(path.join(folder, PROJECT, `migrations/${THIRD.snippet}.migql.yaml`), THIRD_SNIPPET);
        fs.writeFileSync(path.join(folder, PROJECT, 'schema/104-book-indexes.sql'), THIRD_INDEXES);
        const { code, output } = gradle(folder, 'build');
        return code === 0 ? folder : failed('The build of the third state', output);
    })();
    return built.third;
}

/** The fingerprint file that a build packed into its JAR. */
export function packed(folder: string): { fingerprint: string, release?: string, name?: string, compatible?: Array<{ release?: string, fingerprint: string }> } {
    return JSON.parse(fs.readFileSync(path.join(folder, 'build/resources/main/META-INF/migace/migration-script-pg.json'), 'utf8')) as ReturnType<typeof packed>;
}
