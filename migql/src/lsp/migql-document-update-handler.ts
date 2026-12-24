import { URI, UriUtils } from 'langium';
import { DefaultDocumentUpdateHandler } from 'langium/lsp';
import type { DidChangeWatchedFilesParams } from 'vscode-languageserver';

/**
 * What a language server does with the files that an editor reports as changed on the disk. An editor reports every
 * file of its workspace to every language server, and Langium takes each changed file in as a document. With one
 * server for each project, the server of a project then read the snippets of the other projects, and reported their
 * slugs and uids as used twice. A server therefore takes only what lies in the folders that it was started for. A
 * server that was started without a folder takes what it is told.
 */
export class MigqlDocumentUpdateHandler extends DefaultDocumentUpdateHandler {

    override didChangeWatchedFiles(params: DidChangeWatchedFilesParams): void {
        const folders = (this.workspaceManager.workspaceFolders ?? []).map(folder => URI.parse(folder.uri));
        const own = (uri: string) => folders.length === 0 || folders.some(folder => UriUtils.contains(folder, URI.parse(uri)));
        super.didChangeWatchedFiles({ ...params, changes: params.changes.filter(change => own(change.uri)) });
    }
}
