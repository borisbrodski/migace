/**
 * What a native part may not do, found in the tree of PostgreSQL's parser. Views, functions, procedures and triggers
 * belong in `schema/`, and a run brings them up to date after the snippets. `cascade` would drop such objects
 * without naming them. A part may switch a trigger off and on: that is `alter table`, which stays allowed.
 */

import { parseSync } from 'libpg-query';

type Fields = Record<string, unknown>;

const BELONGS = 'Views, functions, procedures and triggers belong in schema/: a run brings them up to date after the snippets.';
const CASCADE = 'which drops the views and triggers that depend on it without naming them. ' +
    'Leave cascade out: a run drops the views of schema/ that block a change and creates them again.';

const REPLACEABLE: Record<string, string> = {
    OBJECT_VIEW: 'view',
    OBJECT_FUNCTION: 'function',
    OBJECT_PROCEDURE: 'procedure',
    OBJECT_ROUTINE: 'routine',
    OBJECT_TRIGGER: 'trigger',
};

/** "table", "materialized view" from OBJECT_TABLE, OBJECT_MATVIEW. */
function kindOf(objectType: unknown): string {
    return objectType === 'OBJECT_MATVIEW' ? 'materialized view' : String(objectType).replace(/^OBJECT_/, '').toLowerCase().replace(/_/g, ' ');
}

const strings = (list: unknown): string[] => (Array.isArray(list) ? list : []).map(item => String(((item as Fields).String as Fields | undefined)?.sval ?? ''));

/** The last name of an object in the tree: of a function with its arguments, of a list of names, of a relation, of a string. */
function nameOf(node: unknown): string {
    const fields = (node ?? {}) as Fields;
    if (fields.ObjectWithArgs) {
        return strings((fields.ObjectWithArgs as Fields).objname).at(-1) ?? '';
    }
    if (fields.TypeName) {
        return strings((fields.TypeName as Fields).names).at(-1) ?? '';
    }
    if (fields.List) {
        return strings((fields.List as Fields).items).at(-1) ?? '';
    }
    if (fields.RangeVar) {
        return String((fields.RangeVar as Fields).relname);
    }
    if (typeof fields.relname === 'string') {
        return fields.relname;
    }
    return String((fields.String as Fields | undefined)?.sval ?? '');
}

const refused = (verb: string, kind: string, name: string) => `${verb} the ${kind} ${name}. ${BELONGS}`;

/** Whether a statement does something that a part may not do. */
export function isRefused(sql: string): boolean {
    let tree: { stmts?: Array<{ stmt: Fields }> };
    try {
        tree = parseSync(sql) as typeof tree;
    } catch {
        return false;
    }
    return (tree.stmts ?? []).some(({ stmt }) => Object.entries(stmt).some(([type, body]) => statementProblems(type, body as Fields).length > 0));
}

/** The problems of one node of the tree; none for a node that is no statement or that a part may send. */
export function statementProblems(type: string, body: Fields): string[] {
    const created = (kind: string, name: string) => [refused(body.replace ? 'replaces' : 'creates', kind, name)];
    switch (type) {
        case 'ViewStmt':
            return created('view', nameOf(body.view));
        case 'CreateFunctionStmt':
            return created(body.is_procedure ? 'procedure' : 'function', strings(body.funcname).at(-1) ?? '');
        case 'CreateTrigStmt':
            return created('trigger', String(body.trigname));
        case 'AlterFunctionStmt':
            return [refused('changes', REPLACEABLE[String(body.objtype)], nameOf({ ObjectWithArgs: body.func }))];
        case 'RenameStmt':
            if (body.renameType === 'OBJECT_TRIGGER') {
                return [refused('renames', 'trigger', String(body.subname))];
            }
            if (String(body.renameType) in REPLACEABLE) {
                return [refused('renames', REPLACEABLE[String(body.renameType)], nameOf(body.object ?? body.relation))];
            }
            return body.relationType === 'OBJECT_VIEW' ? [refused('changes', 'view', nameOf(body.relation))] : [];
        case 'AlterTableStmt':
            if (body.objtype === 'OBJECT_VIEW') {
                return [refused('changes', 'view', nameOf(body.relation))];
            }
            return (body.cmds as Array<{ AlterTableCmd: Fields }>)
                .filter(({ AlterTableCmd: cmd }) => cmd.subtype === 'AT_DropColumn' && cmd.behavior === 'DROP_CASCADE')
                .map(({ AlterTableCmd: cmd }) => `drops the column ${String(cmd.name)} of ${nameOf(body.relation)} with cascade, ${CASCADE}`);
        case 'AlterObjectSchemaStmt':
        case 'AlterOwnerStmt':
        case 'AlterObjectDependsStmt': {
            const kind = REPLACEABLE[String(body.objectType)];
            return kind ? [refused('changes', kind, nameOf(body.object ?? body.relation))] : [];
        }
        case 'DropStmt': {
            const kind = REPLACEABLE[String(body.removeType)];
            if (kind) {
                return (body.objects as unknown[]).map(object => refused('drops', kind, nameOf(object)));
            }
            return body.behavior === 'DROP_CASCADE'
                ? (body.objects as unknown[]).map(object => `drops the ${kindOf(body.removeType)} ${nameOf(object)} with cascade, ${CASCADE}`)
                : [];
        }
        case 'CommentStmt': {
            const kind = REPLACEABLE[String(body.objtype)];
            return kind ? [refused('comments on', kind, nameOf(body.object))] : [];
        }
        case 'GrantStmt': {
            const kind = REPLACEABLE[String(body.objtype)];
            if (!kind) {
                return [];
            }
            const verb = body.is_grant ? 'grants rights on' : 'revokes rights on';
            if (body.targtype === 'ACL_TARGET_ALL_IN_SCHEMA') {
                return (body.objects as unknown[]).map(schema => `${verb} the ${kind}s in the schema ${nameOf(schema)}. ${BELONGS}`);
            }
            return (body.objects as unknown[]).map(object => refused(verb, kind, nameOf(object)));
        }
        default:
            return [];
    }
}
