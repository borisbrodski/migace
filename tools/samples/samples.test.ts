import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');

// M9.4-AC-03
describe('The samples', () => {
    test('name MIG-Ace by coordinates and a version only: no file of a sample names a folder of the repository', () => {
        const files = (folder: string): string[] => fs.readdirSync(path.join(root, folder), { withFileTypes: true }).flatMap(entry => {
            const each = path.posix.join(folder, entry.name);
            if (entry.isDirectory()) {
                return ['build', '.gradle', 'node_modules', 'lib'].includes(entry.name) ? [] : files(each);
            }
            return /\.(kts|java|properties|json|sh|yaml)$/.test(entry.name) ? [each] : [];
        });

        for (const file of files('samples')) {
            expect(read(file), file).not.toMatch(/\.\.\/\.\.|clients\/(java|gradle)|cli\/bin/);
        }
        expect(read('samples/spring-boot-bookshop/build.gradle.kts')).toContain('implementation("org.openbrod.migace:migace-runner:${property("migaceVersion")}")');
        expect(read('samples/spring-boot-bookshop/settings.gradle.kts')).toContain('id("org.openbrod.migace") version migaceVersion');
    });

    /** The files of a folder, without what a command or a build writes there. */
    const list = (folder: string): string[] => fs.readdirSync(path.join(root, folder), { withFileTypes: true })
        .filter(entry => !['build', 'node_modules', 'lib', 'out', '.gradle'].includes(entry.name))
        .flatMap(entry => entry.isDirectory() ? list(path.posix.join(folder, entry.name)) : [path.posix.join(folder, entry.name)]);
    const under = (folder: string): string[] => list(folder).map(file => file.replace(`${folder}/`, '')).sort();

    // M7.25-AC-07
    test('the project of the Spring Boot sample is the bookshop, file for file; only the tables are in the words of Hibernate', () => {
        const [bookshop, sample] = ['examples/bookshop', 'samples/spring-boot-bookshop/src/main/migace'];
        const GENERATED = 'schema/101-generated.sql';

        expect(under(sample)).toEqual(under(bookshop).filter(file => file !== 'README.md'));
        for (const file of under(sample).filter(file => file !== GENERATED)) {
            expect(read(`${sample}/${file}`), file).toBe(read(`${bookshop}/${file}`));
        }
        // The same tables, each written by its own author. That the two are one schema is proven by the build of the
        // sample: its proof migrates the baseline of the bookshop and compares the result with this file.
        const tables = (file: string) => [...read(file).matchAll(/create table (\w+)/g)].map(match => match[1]).sort();
        expect(tables(`${sample}/${GENERATED}`)).toEqual(tables(`${bookshop}/${GENERATED}`));
        expect(tables(`${sample}/${GENERATED}`)).toEqual(['book', 'customer', 'order_item', 'order_status', 'orders', 'review']);
    });

    // M7.25-AC-07
    test('the Spring Boot sample has an address to read and one to write for every table of the bookshop', () => {
        const controllers = ['BookController.java', 'ShopController.java'].map(file => read(`samples/spring-boot-bookshop/src/main/java/shop/${file}`)).join('\n');

        for (const table of ['customers', 'books', 'order-statuses', 'orders', 'order-items', 'reviews']) {
            expect(controllers, table).toContain(`@GetMapping("/${table}/{id}")`);
            expect(controllers, table).toContain(`@PostMapping("/${table}")`);
        }
    });

    test('the next state of the Spring Boot sample is four files: a book gets a language, which the sample itself does not have', () => {
        const next = 'samples/spring-boot-bookshop/next-state/src';

        expect(under(next)).toEqual([
            'main/java/shop/Book.java', 'main/java/shop/BookController.java',
            'main/migace/migrations/20261222-1051-book-language.migql.yaml', 'main/migace/schema/101-generated.sql',
        ]);
        for (const file of list(next)) {
            expect(read(file), file).toMatch(/language/);
        }
        // In the sample itself no class, no table and no snippet knows the language of a book.
        const ofTheSample = list('samples/spring-boot-bookshop/src').filter(file => /\.java$|101-generated\.sql$|\/migrations\//.test(file));
        expect(ofTheSample.length).toBeGreaterThan(20);
        for (const file of ofTheSample) {
            expect(file).not.toMatch(/language/);
            expect(read(file), file).not.toMatch(/language/i);
        }
    });

    // M7.25-AC-07: the plain Java sample stays small, so it is not called the bookshop.
    test('the plain Java sample has a name of its own', () => {
        for (const file of list('samples/plain-java').filter(file => !file.includes('/.migace/'))) {
            expect(read(file), file).not.toMatch(/bookshop(?!`)/i);
        }
    });
});

// M9.4-AC-10
describe('The job of the workflow for the samples', () => {
    const workflow = read('.github/workflows/build.yml');
    // The job ends where the next one starts.
    const start = workflow.indexOf('\n  samples:');
    const job = workflow.slice(start, start + 1 + workflow.slice(start + 1).search(/\n {2}[a-z-]+:\n/));

    test('stages and runs the samples on the three systems, on a push to candidate and at night', () => {
        expect(job).toContain('os: [ubuntu-latest, windows-latest, macos-latest]');
        expect(job).toContain("if: github.ref == 'refs/heads/candidate' || github.event_name == 'schedule' || github.event_name == 'workflow_dispatch'");
        expect(job).toContain('      - run: node tools/counted.mjs samples npm run test:samples\n');
        // The application of the sample starts on Linux, on the PostgreSQL that the job installs there.
        expect(job).toContain("if: runner.os == 'Linux'");
        expect(job).toContain('MIGACE_POSTGRESQL_BINARIES=');
    });

    test('is no part of the fast or the slow stage', () => {
        const { scripts } = JSON.parse(read('package.json')) as { scripts: Record<string, string> };

        expect(scripts['test:samples']).toBe('npm run stage && vitest run --config tests/samples/vitest.config.ts');
        expect(scripts.test).not.toMatch(/samples|stage/);
        expect(scripts['test:slow']).not.toMatch(/samples|stage/);
        expect(workflow.match(/npm run test:samples/g)?.length).toBe(1);
    });
});
