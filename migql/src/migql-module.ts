import { type DeepPartial, type Module, inject } from 'langium';
import type { LangiumServices, LangiumSharedServices, PartialLangiumServices } from 'langium/lsp';
import { createDefaultModule, createDefaultSharedModule, type DefaultSharedModuleContext } from 'langium/lsp';
import { MigqlGeneratedModule, MigqlGeneratedSharedModule } from './generated/module.js';
import { MigqlTokenBuilder } from './lexer/migql-token-builder.js';
import { NamesOfParts } from './lsp/names-of-parts.js';
import { EditorChecks } from './validation/editor-checks.js';
import { MigqlDocumentValidator, ProjectFindings } from './validation/project-findings.js';
import { MigqlCodeActionProvider } from './lsp/migql-code-action-provider.js';
import { MigqlCompletionProvider } from './lsp/migql-completion-provider.js';
import { MigqlDocumentUpdateHandler } from './lsp/migql-document-update-handler.js';
import { MigqlWorkspaceManager } from './lsp/migql-workspace-manager.js';
import { MigqlHoverProvider } from './lsp/migql-hover-provider.js';
import { MigqlLexer } from './lexer/migql-lexer.js';
import { MigqlValidator, registerValidationChecks } from './validation/migql-validator.js';
import { MigqlParserErrorMessageProvider } from './parser/migql-parser-error-message-provider.js';
import { MigqlValueConverter } from './migql-value-converter.js';
import { MigqlIndexManager } from './references/migql-index-manager.js';
import { MigqlLinker } from './references/migql-linker.js';
import { MigqlScopeComputation } from './references/migql-scope-computation.js';
import { MigqlSemanticTokenProvider } from './lsp/migql-semantic-token-provider.js';
import { MigqlScopeProvider } from './references/migql-scope-provider.js';
import { MigqlServiceRegistry } from './migql-service-registry.js';
import { ReleaseGuard } from './releases/project-guard.js';

export type MigqlAddedServices = {
    lsp: {
        NamesOfParts: NamesOfParts
    },
    validation: {
        MigqlValidator: MigqlValidator,
        ProjectFindings: ProjectFindings,
        NameFindings: ProjectFindings,
        BehindFindings: ProjectFindings,
        EditorChecks: EditorChecks
    },
    releases: {
        ReleaseGuard: ReleaseGuard
    }
};

export type MigqlServices = LangiumServices & MigqlAddedServices;

export const MigqlModule: Module<MigqlServices, PartialLangiumServices & MigqlAddedServices> = {
    lsp: {
        HoverProvider: services => new MigqlHoverProvider(services),
        CompletionProvider: services => new MigqlCompletionProvider(services),
        CodeActionProvider: services => new MigqlCodeActionProvider(services),
        SemanticTokenProvider: services => new MigqlSemanticTokenProvider(services),
        NamesOfParts: () => new NamesOfParts(),
    },
    references: {
        Linker: services => new MigqlLinker(services),
        ScopeProvider: services => new MigqlScopeProvider(services),
        ScopeComputation: services => new MigqlScopeComputation(services),
    },
    validation: {
        MigqlValidator: services => new MigqlValidator(services),
        ProjectFindings: () => new ProjectFindings(),
        NameFindings: () => new ProjectFindings(),
        BehindFindings: () => new ProjectFindings(),
        EditorChecks: () => new EditorChecks(),
        DocumentValidator: services => new MigqlDocumentValidator(services),
    },
    releases: {
        ReleaseGuard: services => new ReleaseGuard(services),
    },
    parser: {
        TokenBuilder: () => new MigqlTokenBuilder(),
        Lexer: services => new MigqlLexer(services),
        ValueConverter: () => new MigqlValueConverter(),
        ParserErrorMessageProvider: services => new MigqlParserErrorMessageProvider(services),
    },
};

export const MigqlSharedModule: Module<LangiumSharedServices, DeepPartial<LangiumSharedServices>> = {
    ServiceRegistry: services => new MigqlServiceRegistry(services),
    lsp: {
        DocumentUpdateHandler: services => new MigqlDocumentUpdateHandler(services),
    },
    workspace: {
        IndexManager: services => new MigqlIndexManager(services),
        WorkspaceManager: services => new MigqlWorkspaceManager(services),
    },
};

export function createMigqlServices(context: DefaultSharedModuleContext): {
    shared: LangiumSharedServices,
    migql: MigqlServices
} {
    const shared = inject(createDefaultSharedModule(context), MigqlGeneratedSharedModule, MigqlSharedModule);
    const migql = inject(createDefaultModule({ shared }), MigqlGeneratedModule, MigqlModule);
    shared.ServiceRegistry.register(migql);
    registerValidationChecks(migql);
    if (!context.connection) {
        // Outside a language server nobody sends the configuration.
        shared.workspace.ConfigurationProvider.initialized({});
    }
    return { shared, migql };
}
