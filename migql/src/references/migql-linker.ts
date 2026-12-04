import { DefaultLinker, type AstNodeDescription, type IndexManager, type LangiumCoreServices, type LangiumDocument, type LinkingError, type ReferenceInfo } from 'langium';
import { isNameRef, isRanCondition } from '../generated/ast.js';
import { QUESTION_WORDS, QUESTIONS } from '../questions.js';
import { isConditionName, letDefinitions } from './names.js';

export class MigqlLinker extends DefaultLinker {

    private readonly indexManager: IndexManager;

    constructor(services: LangiumCoreServices) {
        super(services);
        this.indexManager = services.shared.workspace.IndexManager;
    }

    /** A name of a column is not looked up: the schema is not known here. */
    override doLink(refInfo: ReferenceInfo, document: LangiumDocument): void {
        if (isNameRef(refInfo.container) && !isConditionName(refInfo.container)) {
            return;
        }
        super.doLink(refInfo, document);
    }

    protected override createLinkingError(refInfo: ReferenceInfo, targetDescription?: AstNodeDescription): LinkingError {
        const error = super.createLinkingError(refInfo, targetDescription);
        const written = refInfo.reference.$refText;
        if (isNameRef(refInfo.container) && QUESTION_WORDS.has(written)) {
            const forms = QUESTIONS.filter(question => question.form.startsWith(`${written} `)).map(question => question.form);
            error.message = `"${written}" starts a question about the schema: ${forms.join(', ')}. Check how the question is written.`;
            return error;
        }
        if (isNameRef(refInfo.container)) {
            const defined = letDefinitions(refInfo.container).map(definition => definition.name);
            error.message = `Unknown condition "${refInfo.reference.$refText}". Define it under "let", or check the spelling.` +
                (defined.length > 0 ? ` Defined here: ${defined.join(', ')}.` : '');
        }
        if (isRanCondition(refInfo.container)) {
            error.message = this.unknownPart(refInfo.reference.$refText);
        }
        return error;
    }

    private unknownPart(reference: string): string {
        const [slug, part] = reference.split('.');
        const parts = this.indexManager.allElements('Part')
            .filter(description => description.name.startsWith(slug + '.'))
            .map(description => description.name.substring(slug.length + 1))
            .toArray();
        if (part === undefined && parts.length > 0) {
            return '"ran" names a part, not a whole snippet: a snippet can have parts that failed or did not run yet. ' +
                `The parts of "${slug}": ${parts.map(name => `${slug}.${name}`).join(', ')}.`;
        }
        return parts.length > 0
            ? `The snippet "${slug}" has no part "${part}". Its parts: ${parts.join(', ')}.`
            : `No snippet is named "${slug}". Name the snippet without its date and time, then the part: <snippet>.<part>.`;
    }
}
