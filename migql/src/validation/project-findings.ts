import type { CancellationToken, Diagnostic } from 'vscode-languageserver';
import { DefaultDocumentValidator, type LangiumDocument, type ValidationOptions } from 'langium';
import type { MigqlServices } from '../migql-module.js';

/**
 * The findings that only the plan of a whole project gives, such as a snippet without a uid: `mig compile` reports
 * them, and the checks of one file cannot. An editor shows them with the findings of the file. The store is empty until
 * somebody fills it; a language server that knows the commands does.
 */
export class ProjectFindings {
    private readonly byFile = new Map<string, Diagnostic[]>();

    /** The findings of a file, by its URI. */
    of(uri: string): Diagnostic[] {
        return this.byFile.get(uri) ?? [];
    }

    /**
     * Takes the findings of one project: `files` are all its files, `findings` those of the files that have some.
     * The result names the files whose findings are others than before, which have to be checked again.
     */
    set(files: Iterable<string>, findings: ReadonlyMap<string, Diagnostic[]>): string[] {
        const changed: string[] = [];
        for (const uri of new Set([...files, ...findings.keys()])) {
            const now = findings.get(uri) ?? [];
            if (JSON.stringify(now) !== JSON.stringify(this.of(uri))) {
                changed.push(uri);
            }
            if (now.length === 0) {
                this.byFile.delete(uri);
            } else {
                this.byFile.set(uri, now);
            }
        }
        return changed;
    }
}

/**
 * The checks of a file, and behind them the findings that the checks of the file do not give themselves: those of the
 * plan of its project, those about the names of tables and columns, which a database of the language server gives,
 * and those that an edit of an earlier snippet left in the file. What two of them say is shown once.
 */
export class MigqlDocumentValidator extends DefaultDocumentValidator {
    private readonly findings: ProjectFindings;
    private readonly names: ProjectFindings;
    private readonly behind: ProjectFindings;

    constructor(services: MigqlServices) {
        super(services);
        this.findings = services.validation.ProjectFindings;
        this.names = services.validation.NameFindings;
        this.behind = services.validation.BehindFindings;
    }

    override async validateDocument(document: LangiumDocument, options?: ValidationOptions, cancelToken?: CancellationToken): Promise<Diagnostic[]> {
        const own = await super.validateDocument(document, options, cancelToken);
        const same = (one: Diagnostic, other: Diagnostic) => one.message === other.message
            && one.range.start.line === other.range.start.line && one.range.start.character === other.range.start.character;
        const uri = document.uri.toString();
        const all = [...own];
        for (const finding of [...this.findings.of(uri), ...this.names.of(uri), ...this.behind.of(uri)]) {
            if (!all.some(each => same(each, finding))) {
                all.push(finding);
            }
        }
        return all;
    }
}
