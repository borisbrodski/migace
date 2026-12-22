import { loadModule } from 'libpg-query';
import { beforeAll, describe, expect, test } from 'vitest';
import { type CompileOptions, compileProject, PlanError } from '../../generators/postgresql/plan.js';
import { loadProject } from '../../src/project.js';
import { folderWith, projectWith } from './project-folder.js';

beforeAll(() => loadModule());

const SCHEMA = {
    '10-tables.sql': 'create table book (id bigint primary key, stock integer not null);\ncreate table order_item (id bigint primary key, book_id bigint not null);\n',
    '20-code.sql': [
        'create function take_from_stock() returns trigger language plpgsql as $$ begin return new; end $$;',
        '-- Keeps the stock of a book.',
        'create trigger trg_stock after insert on order_item for each row execute function take_from_stock();',
        'create trigger trg_audit after update on book for each row execute function take_from_stock();',
        '',
    ].join('\n'),
};

type Triggers = NonNullable<CompileOptions['triggers']>;

/** The findings and the problems of the bookshop's two triggers, each as `file:line: text`. */
async function compiled(triggers: Partial<Triggers> | undefined, ha = true): Promise<{ findings: string[], problems: string[] }> {
    const options: CompileOptions = {
        schemaFolder: folderWith(SCHEMA), ha,
        ...(triggers ? { triggers: { track: true, allowed: [], unknown: 'warning', ...triggers } } : {}),
    };
    try {
        const { findings } = await compileProject(await loadProject(projectWith({})), options);
        return { findings: findings.map(each => `${each.file}:${each.line}: ${each.message}`), problems: [] };
    } catch (error) {
        if (!(error instanceof PlanError)) {
            throw error;
        }
        return { findings: [], problems: error.messages.map(each => `${each.file}:${each.line}: ${each.message}`) };
    }
}

const about = (trigger: string, table: string) => `the trigger ${trigger} on ${table} is not on the list ha.triggers.allowed. A trigger exists once and fires for the writes of the old and of the new `
    + 'instances alike, so no proof shows that it is right for both during a rolling upgrade. See https://migace.openbrod.org/docs/zero-downtime#triggers';

// M7.9-AC-15, M7.9-AC-16
describe('The triggers of schema/ in a project with rolling upgrades', () => {
    // The place is where the statement starts, with the comment lines above it.
    test('are each reported as a warning: the trigger and its table, the first reason in one sentence, and the page of the documentation', async () => {
        expect(await compiled({})).toEqual({ findings: [`20-code.sql:2: ${about('trg_stock', 'order_item')}`, `20-code.sql:4: ${about('trg_audit', 'book')}`], problems: [] });
    });

    test('are not reported when they are on the list of those that the project accepts', async () => {
        expect(await compiled({ allowed: ['trg_stock'] })).toEqual({ findings: [`20-code.sql:4: ${about('trg_audit', 'book')}`], problems: [] });
        expect(await compiled({ allowed: ['trg_audit', 'trg_stock'] })).toEqual({ findings: [], problems: [] });
    });

    test('are errors with ha.triggers.unknown: error, and then the project has no plan', async () => {
        expect(await compiled({ unknown: 'error' })).toEqual({ findings: [], problems: [`20-code.sql:2: ${about('trg_stock', 'order_item')}`, `20-code.sql:4: ${about('trg_audit', 'book')}`] });
        expect(await compiled({ unknown: 'error', allowed: ['trg_audit', 'trg_stock'] })).toEqual({ findings: [], problems: [] });
    });

    test('are not reported with ha.triggers.unknown: ignore, and not without tracking', async () => {
        expect(await compiled({ unknown: 'ignore' })).toEqual({ findings: [], problems: [] });
        expect(await compiled({ track: false, unknown: 'error' })).toEqual({ findings: [], problems: [] });
    });

    // M7.9-AC-18
    test('are not looked at in a project without rolling upgrades, and not where no settings for them are given', async () => {
        expect(await compiled({ unknown: 'error' }, false)).toEqual({ findings: [], problems: [] });
        expect(await compiled(undefined)).toEqual({ findings: [], problems: [] });
    });
});
