import { type AstNode, CstUtils, GrammarAST, type LangiumDocument } from 'langium';
import { AstNodeHoverProvider } from 'langium/lsp';
import type { Hover, HoverParams } from 'vscode-languageserver';
import { generatePart, NotGeneratedYet } from '../../generators/postgresql/index.js';
import { ACTION_DESCRIPTIONS } from '../actions/descriptions.js';
import { ADMINISTRATOR_TEXTS } from '../constructs/administrator-texts.js';
import { constructOf } from '../constructs/construct-of.js';
import { actionName } from '../actions/parameters.js';
import { BOUNDS } from '../expect-rows.js';
import { aliasesOf, FUNCTIONS, mainFunction } from '../functions.js';
import { QUESTIONS } from '../questions.js';
import { type ActionEntry, type ExpectRowsEntry, isActionEntry, isColumnValue, isExpectRowsEntry, isFlowMap, isFunctionCall, isLetDefinition, isPart, type Part } from '../generated/ast.js';

/**
 * What the editor shows for the thing under the mouse.
 * The explanations of the keys are the comments in front of them in the grammar.
 * The descriptions of the actions and their parameters come from the catalogue of constructs.
 */
export class MigqlHoverProvider extends AstNodeHoverProvider {

    override async getHoverContent(document: LangiumDocument, params: HoverParams): Promise<Hover | undefined> {
        const text = this.actionHover(document, params);
        return text ? { contents: { kind: 'markdown', value: text } } : super.getHoverContent(document, params);
    }

    private actionHover(document: LangiumDocument, params: HoverParams): string | undefined {
        const root = document.parseResult.value.$cstNode;
        const leaf = root ? CstUtils.findLeafNodeAtOffset(root, document.textDocument.offsetAt(params.position)) : undefined;
        const node = leaf?.astNode;
        if (isActionEntry(node) && leaf?.text === node.action) {
            const name = actionName(node);
            return `**${name}**\n\n${ACTION_DESCRIPTIONS[name].description}`;
        }
        if (isFunctionCall(node) && leaf && leaf.offset === node.$cstNode?.offset) {
            return functionHover(node.name);
        }
        const question = QUESTIONS.find(each => each.type === node?.$type);
        if (question && leaf?.grammarSource && GrammarAST.isKeyword(leaf.grammarSource)) {
            return `**${question.form}**\n\n${question.description}`;
        }
        const bounds = isColumnValue(node) ? expectRowsOf(node.$container) : undefined;
        if (isColumnValue(node) && bounds && leaf && leaf.offset === node.$cstNode?.offset && node.column in BOUNDS) {
            return `**${node.column}** of expect-rows\n\n${BOUNDS[node.column]}`;
        }
        const action = isColumnValue(node) ? actionOfParameter(node.$container) : undefined;
        if (isColumnValue(node) && action && leaf && leaf.offset === node.$cstNode?.offset) {
            const description = ACTION_DESCRIPTIONS[actionName(action)].parameters[node.column];
            return description ? `**${node.column}** of ${actionName(action)}\n\n${description}` : undefined;
        }
        return undefined;
    }

    protected getAstNodeHoverContent(node: AstNode): string | undefined {
        if (isLetDefinition(node)) {
            return code('migql', `${node.name}: ${node.condition.$cstNode?.text ?? ''}`);
        }
        if (isPart(node)) {
            return generated(node);
        }
        return undefined;
    }
}

/** What a function does. An alias names its main function; a main function lists its aliases. */
function functionHover(written: string): string | undefined {
    const main = mainFunction(written);
    if (main === undefined) {
        return undefined;
    }
    const name = written.toLowerCase();
    const aliases = aliasesOf(main);
    return name !== main ? `**${name}** is an alias of **${main}**\n\n${FUNCTIONS[main]}`
        : `**${main}**\n\n${FUNCTIONS[main]}${aliases.length > 0 ? `\n\nAliases: ${aliases.join(', ')}` : ''}`;
}

function expectRowsOf(holder: AstNode | undefined): ExpectRowsEntry | undefined {
    const entry = isFlowMap(holder) ? holder.$container : holder;
    return isExpectRowsEntry(entry) ? entry : undefined;
}

function actionOfParameter(holder: AstNode | undefined): ActionEntry | undefined {
    const entry = isFlowMap(holder) ? holder.$container : holder;
    return isActionEntry(entry) ? entry : undefined;
}

/**
 * The statement that will run for a part, so that the author sees what the database gets, and below it what the
 * statement does to a database that is in use: the text for administrators of its construct, which the migration
 * script carries too.
 */
function generated(part: Part): string | undefined {
    try {
        const construct = constructOf(part);
        const forAdministrators = construct === undefined ? undefined : ADMINISTRATOR_TEXTS[construct];
        return code('sql', generatePart(part)) + (forAdministrators === undefined ? '' : `\n\n**For administrators**\n\n${forAdministrators}`);
    } catch (error) {
        return error instanceof NotGeneratedYet ? error.message : undefined;
    }
}

function code(language: string, text: string): string {
    return '```' + language + '\n' + text + '\n```';
}
