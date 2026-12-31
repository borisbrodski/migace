import { DefaultWorkspaceManager, type FileSystemNode, URI } from 'langium';
import { ofAProjectInside } from './own-files.js';

/**
 * What a language server reads of its folders at its start. A project inside the folder of its own project is
 * another project, with a server of its own: its snippets are not read, so that neither their findings nor their
 * names and uids show in the outer project.
 */
export class MigqlWorkspaceManager extends DefaultWorkspaceManager {

    override shouldIncludeEntry(entry: FileSystemNode): boolean {
        const folders = (this.workspaceFolders ?? []).map(folder => URI.parse(folder.uri).fsPath);
        return super.shouldIncludeEntry(entry) && !(entry.uri.scheme === 'file' && ofAProjectInside(entry.uri.fsPath, folders));
    }
}
