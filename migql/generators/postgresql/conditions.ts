import type { PlanCondition } from '@openbrod/migace-core';
import { AstUtils } from 'langium';
import type { Expression, Part, QuantifierCheck, VerifyEntry } from '../../src/generated/ast.js';
import { isColumnRef, isSelect, isVerifyEntry, isWhenEntry } from '../../src/generated/ast.js';
import { expression } from './expressions.js';
import { name } from './names.js';

/** The conditions of a part, `when` first, as the script asks them. */
export function conditionsOf(part: Part): { when?: PlanCondition, verifyBefore: PlanCondition[], verifyAfter: PlanCondition[] } {
    const when = part.entries.find(isWhenEntry);
    const checks = (kind: string) => part.entries.filter(isVerifyEntry).filter(entry => entry.kind === kind).flatMap(checksOf);
    return { ...(when ? { when: conditionOf(when.condition) } : {}), verifyBefore: checks('verify-before:'), verifyAfter: checks('verify-after:') };
}

export function conditionOf(node: Expression): PlanCondition {
    return { text: sourceText(node), sql: expression(node) };
}

export function checksOf(entry: VerifyEntry): PlanCondition[] {
    return entry.condition ? [conditionOf(entry.condition)] : entry.checks.map(checkOnRows);
}

/** A check on the rows of one table. The table is the one that stands in front of the columns of the condition. */
function checkOnRows(check: QuantifierCheck): PlanCondition {
    const quantifier = check.quantifier.slice(0, -1);
    const text = `${quantifier}: ${sourceText(check.condition)}`;
    const tables = [...new Set(AstUtils.streamAst(check.condition)
        .filter(isColumnRef)
        .filter(reference => !AstUtils.hasContainerOfType(reference, isSelect))
        .map(reference => reference.table))];
    if (tables.length === 0) {
        throw new Error(`the check "${text}" names no table. Write the table in front of a column: orders.status_id is not null.`);
    }
    if (tables.length > 1) {
        throw new Error(`the check "${text}" names the tables ${tables.join(' and ')}. A check on rows looks at one table.`);
    }
    const from = `from ${name(tables[0])} where (${expression(check.condition)})`;
    switch (quantifier) {
        case 'all': return { text, sql: `not exists (select 1 ${from} is not true)` };
        case 'none': return { text, sql: `not exists (select 1 ${from})` };
        case 'exists': return { text, sql: `exists (select 1 ${from})` };
        default: return { text, sql: `(select count(*) ${from}) = 1` };
    }
}

/** A condition as the author wrote it, on one line. */
function sourceText(node: Expression): string {
    return (node.$cstNode?.text ?? '').replace(/\s+/g, ' ').trim();
}
