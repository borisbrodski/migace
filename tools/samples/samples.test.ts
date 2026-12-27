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

    test('use the bookshop: the first state of the Spring Boot sample differs from the sample in three files', () => {
        const first = 'samples/spring-boot-bookshop/first-state/src';
        const list = (folder: string): string[] => fs.readdirSync(path.join(root, folder), { withFileTypes: true })
            .flatMap(entry => entry.isDirectory() ? list(path.posix.join(folder, entry.name)) : [path.posix.join(folder, entry.name)]);

        expect(list(first).map(file => file.replace(`${first}/`, '')).sort()).toEqual([
            'main/java/shop/Book.java', 'main/java/shop/BookController.java', 'main/migace/schema/101-generated.sql',
        ]);
        for (const file of list(first)) {
            expect(read(file)).not.toMatch(/language/i);
        }
    });
});

// M9.4-AC-10
describe('The job of the workflow for the samples', () => {
    const workflow = read('.github/workflows/build.yml');
    const job = workflow.slice(workflow.indexOf('\n  samples:'), workflow.indexOf('\n  node-download:'));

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
