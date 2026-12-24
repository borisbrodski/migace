import { type AstNode, AstUtils } from 'langium';
import { AbstractSemanticTokenProvider, type SemanticTokenAcceptor } from 'langium/lsp';
import { SemanticTokenTypes } from 'vscode-languageserver';
import { isColumnDefinition, isColumnRef, isCreateTable, isDropTable, isForeignKey, isNameRef } from '../generated/ast.js';
import type { MigqlServices } from '../migql-module.js';
import type { NamesOfParts } from './names-of-parts.js';
import { tablesAround } from './tables-around.js';

/**
 * The colours of the names that are checked: a table or a column that exists when a run reaches its part, or behind
 * the part, as somebody has worked it out for the file. So an author sees in the text itself how far the support is:
 * a name without a colour is not checked, or it is wrong. Without names nothing gets a colour here; the colours of
 * the language itself come from its grammar for editors.
 */
export class MigqlSemanticTokenProvider extends AbstractSemanticTokenProvider {
    private readonly names: NamesOfParts;

    constructor(services: MigqlServices) {
        super(services);
        this.names = services.lsp.NamesOfParts;
    }

    protected override highlightElement(node: AstNode, acceptor: SemanticTokenAcceptor): void {
        const line = node.$cstNode?.range.start.line;
        const { before, after } = line === undefined ? {} : this.names.around(AstUtils.getDocument(node).uri.toString(), line);
        if (!before && !after) {
            return;
        }
        const isTable = (table: string) => (before?.has(table) || after?.has(table)) === true;
        const isColumn = (table: string | undefined, column: string) => table !== undefined && (before?.get(table)?.has(column) || after?.get(table)?.has(column)) === true;
        const table = (property: string) => acceptor({ node, property, type: SemanticTokenTypes.class });
        const column = (property: string, index?: number) => acceptor({ node, property, type: SemanticTokenTypes.property, ...(index === undefined ? {} : { index }) });
        const around = tablesAround(node.$container);

        if (isNameRef(node)) {
            // A name that stands alone is a column of a table around it: of its statement, or of one that the statement stands in.
            if (around.some(each => isColumn(each.table, node.target.$refText))) {
                column('target');
            }
        } else if (isCreateTable(node) || isDropTable(node)) {
            if (isTable(node.name)) {
                table('name');
            }
        } else if (isColumnDefinition(node)) {
            if (isColumn(around[0]?.table, node.name)) {
                column('name');
            }
        } else {
            const { table: named, column: one, newName, columns, referenced } = node as { table?: unknown, column?: unknown, newName?: unknown, columns?: unknown, referenced?: unknown };
            // The table before a dot can be the short name that a statement gave it.
            const owner = typeof named !== 'string' ? around[0]?.table
                : isColumnRef(node) ? around.find(each => each.alias === named)?.table ?? named : named;
            if (typeof named === 'string' && isTable(named)) {
                table('table');
            }
            if (typeof one === 'string' && isColumn(owner, one)) {
                column('column');
            }
            if (typeof newName === 'string' && isColumn(owner, newName)) {
                column('newName');
            }
            // The columns of a foreign key are those of the table that gets it, and the ones behind "references" those of the table named there.
            const ofList = isForeignKey(node) ? around[0]?.table : owner;
            (Array.isArray(columns) ? columns : []).forEach((each, index) => typeof each === 'string' && isColumn(ofList, each) && column('columns', index));
            (Array.isArray(referenced) ? referenced : []).forEach((each, index) => typeof each === 'string' && isColumn(owner, each) && column('referenced', index));
        }
    }
}
