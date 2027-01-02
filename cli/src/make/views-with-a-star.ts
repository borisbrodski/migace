import type { Difference } from '@openbrod/migace-core';

/** A star in the list of a select, alone or behind a table: `select *`, `, b.*`. Not `count(*)` and not a product. */
const STAR = /(?:\bselect\b|,)\s*(?:distinct\s+)?(?:[\w"]+\.)?\*\s*(?:,|\bfrom\b)/i;

/**
 * The views of `schema/` whose definition differs in the database of an upgrade and whose text selects with a star.
 * PostgreSQL resolves the star when a view is made, and a run makes a view again only when its text changed: such a
 * view keeps the columns of the day on which it was made.
 */
export function viewsWithAStar(differences: Difference[], objects: Array<{ kind: string, name: string, sql: string }>): string[] {
    const differing = new Set(differences.filter(each => each.kind === 'different' && each.property === 'definition').map(each => each.object));
    return objects.filter(object => object.kind === 'view' && differing.has(`view ${object.name}`) && STAR.test(object.sql)).map(object => object.name);
}

/**
 * What `mig make` says of the differences that its snippets leave. A view with a star is no defect of the snippets: no
 * snippet can make a view of `schema/` again. Every other difference is a defect of MIG-Ace.
 */
export function whyTheyDiffer(differences: Difference[], objects: Array<{ kind: string, name: string, sql: string }>): string {
    const starred = viewsWithAStar(differences, objects);
    if (starred.length === 0) {
        return 'this is a defect of MIG-Ace. Please report it. The files stay.';
    }
    return starred.length === differences.length ? `The files stay. ${starredText(starred)}` : `this is a defect of MIG-Ace. Please report it. The files stay. ${starredText(starred)}`;
}

/** What is the matter with views that select with a star, and the way out. */
function starredText(views: string[]): string {
    const [names, they, their] = views.length === 1 ? [`The view ${views[0]} selects`, 'it', 'its'] : [`The views ${views.join(', ')} select`, 'they', 'their'];
    return `${names} with a star (*). PostgreSQL resolves the star when a view is made, and a run makes a view again only when its text in schema/ changed, `
        + `so in an upgraded database ${they} keep${views.length === 1 ? 's' : ''} the columns of before. Write ${their} columns out in schema/.`;
}
