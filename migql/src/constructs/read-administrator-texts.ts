import * as fs from 'node:fs';
import * as path from 'node:path';

/** The constructs of the catalogue: every folder with a `construct.md`, in the order of their names. */
export function constructsOf(catalogue: string): string[] {
    return fs.readdirSync(catalogue).filter(name => fs.existsSync(path.join(catalogue, name, 'construct.md'))).sort();
}

/**
 * The text for administrators of a construct is written once, in the section `For administrators` of its `construct.md`.
 * This file turns those sections into the source of `administrator-texts.ts`, which `mig make` reads.
 * `npm run test:generate` writes the file; a test fails when it is not up to date.
 */
export function administratorTextsSource(catalogue: string): string {
    const entries = constructsOf(catalogue).flatMap(construct => {
        const note = fs.readFileSync(path.join(catalogue, construct, 'construct.md'), 'utf8').replace(/\r\n/g, '\n');
        const section = /^## For administrators\n+([\s\S]*?)(?=\n## |$)/m.exec(note);
        return section ? [`    ${JSON.stringify(construct)}: ${JSON.stringify(section[1].trim().replace(/\s*\n\s*/g, ' '))},\n`] : [];
    });
    return '// Generated from constructs/<construct>/construct.md by "npm run test:generate". Do not edit.\n\n' +
        '/**\n' +
        ' * For every construct of MigQL, in two or three sentences, what its statement does to a PostgreSQL database: the lock and\n' +
        ' * how long it is held, whether the whole table is read or rewritten, and what a failure leaves behind.\n' +
        ' */\n' +
        'export const ADMINISTRATOR_TEXTS: Record<string, string> = {\n' + entries.join('') + '};\n';
}
