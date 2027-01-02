import { describe, expect, test } from 'vitest';
import { viewsWithAStar, whyTheyDiffer } from '../../src/make/views-with-a-star.js';

// Found by the tester on 2 January 2027: a view with select * does not get the new column of its table, and mig make called the
// difference a defect of its own. Whether such a view is made again is question 201; the message says what is the matter.
describe('The views of schema/ that differ and that select with a star', () => {
    const view = (name: string, sql: string) => ({ kind: 'view' as const, name, sql });
    const differs = (object: string, property = 'definition') => ({ kind: 'different' as const, object, property });

    test('are those whose text has a star in its list, alone or behind a table', () => {
        const objects = [view('v', 'create view v as select * from book'), view('w', 'create view w as select b.*, 1 as one from book b'), view('plain', 'create view plain as select id from book')];

        expect(viewsWithAStar([differs('view v'), differs('view w'), differs('view plain')], objects)).toEqual(['v', 'w']);
    });

    test('are not a view with count(*) or a product, a view that does not differ, a view that differs in a comment, or a function that has the name of a view', () => {
        const objects = [view('n', 'create view n as select count(*) as n, 2 * 3 as six from book'), view('same', 'create view same as select * from book'),
            view('noted', 'create view noted as select * from book'), { kind: 'function' as const, name: 'n', sql: 'create function n() returns setof book language sql as $$ select * from book $$' }];

        expect(viewsWithAStar([differs('view n'), differs('view noted', 'comment'), differs('function n()'), { kind: 'missing', object: 'view gone' }], objects)).toEqual([]);
    });
});

describe('What mig make says of the differences that its snippets leave', () => {
    const STAR = { kind: 'view', name: 'v', sql: 'create view v as select * from book' };
    const definition = (object: string) => ({ kind: 'different' as const, object, property: 'definition' });

    test('is a defect of MIG-Ace where no view with a star is among them, in the words of before', () => {
        expect(whyTheyDiffer([{ kind: 'different', object: 'column customer.phone', property: 'type details' }], [STAR])).toBe('this is a defect of MIG-Ace. Please report it. The files stay.');
    });

    test('is no defect where every difference is a view with a star: it names the view, says why, and the way out', () => {
        expect(whyTheyDiffer([definition('view v')], [STAR])).toBe('The files stay. The view v selects with a star (*). PostgreSQL resolves the star when a view is made, and a run makes a view again only '
            + 'when its text in schema/ changed, so in an upgraded database it keeps the columns of before. Write its columns out in schema/.');
        expect(whyTheyDiffer([definition('view v'), definition('view w')], [STAR, { ...STAR, name: 'w' }])).toContain('The views v, w select with a star (*).');
    });

    test('is both where another difference stands beside such a view', () => {
        const text = whyTheyDiffer([definition('view v'), { kind: 'missing', object: 'column customer.phone' }], [STAR]);

        expect(text).toMatch(/^this is a defect of MIG-Ace\. Please report it\. The files stay\. The view v selects with a star/);
    });
});
