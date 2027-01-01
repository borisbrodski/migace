import * as fs from 'node:fs';
import * as path from 'node:path';
import { type DatabaseProvider, readText } from '@openbrod/migace-core';
import { loadProject, type Message, type Project as LoadedProject } from '@openbrod/migace-migql';
import { checkAgain, onSaved, onTyped, openFiles, publish, type StartedServer, typedText, uriOfFile } from '@openbrod/migace-migql/server';
import { gather } from './compile-command.js';
import type { Environment } from './environment.js';
import { UsageError } from './errors.js';
import { type Project, projectOf } from './project.js';
import { findProject, LOCAL_FILE, PROJECT_FILE } from './settings.js';

/** A finding as an editor takes it: the protocol of language servers counts lines and characters from 0. */
export interface EditorFinding {
    range: { start: { line: number, character: number }, end: { line: number, character: number } };
    /** 1 is an error, 2 a warning. */
    severity: 1 | 2;
    message: string;
    source: 'mig compile';
}

/**
 * What an editor shows for a project: the snippets of the project, and the findings of those that have some, by the
 * URI of the file. A project that the commands refuse before they read a snippet, because of its project file or its
 * local file, has no snippets here, and one finding in the file that is wrong.
 */
export interface FindingsOfAProject {
    files: string[];
    findings: Map<string, EditorFinding[]>;
    refused?: { file: string, finding: EditorFinding };
}

const QUIET = { write: () => undefined, isTTY: false };

/**
 * The projects that an editor has open, each read once and then read again only where it changed. For an editor,
 * a project gives the findings that `mig compile` prints, for the texts that the author has typed.
 */
export class ProjectsOfAnEditor {
    /** How many times a project was read from the start. */
    loaded = 0;
    private readonly projects = new Map<string, LoadedProject>();
    /** The texts of the editor, as the last call gave them: a project that is kept reads them when it is read again. */
    private typed?: (file: string) => string | undefined;
    private reading: Promise<unknown> = Promise.resolve();

    constructor(private readonly databases: DatabaseProvider, private readonly environment: Pick<Environment, 'env' | 'home' | 'platform' | 'temporary'>) {}

    /**
     * The project in a folder, with its snippets as they are now: read once, and then read again only where something
     * changed. `texts` gives the text of a file that is open in the editor. Nothing for a folder that is no project;
     * a project that the commands refuse throws what they say.
     */
    async opened(folder: string, texts: (file: string) => string | undefined): Promise<{ project: Project, loaded: LoadedProject, migrations: string } | undefined> {
        this.typed = texts;
        if (!fs.existsSync(path.join(folder, PROJECT_FILE))) {
            return undefined;
        }
        const environment: Environment = { ...this.environment, cwd: folder, stdout: QUIET, stderr: QUIET };
        const project = await projectOf({ environment, options: new Map([['project', folder]]), args: [] }, this.databases, {}, 'quiet');
        const migrations = project.folder('migrations');
        project.folder('schema');
        const key = [migrations, project.releases, project.archive].join('\n');
        let loaded = this.projects.get(key);
        if (loaded) {
            await loaded.refresh();
        } else {
            loaded = await loadProject(migrations, { releases: project.releases, archive: project.archive, texts: file => this.typed?.(file) });
            this.projects.set(key, loaded);
            this.loaded++;
        }
        return { project, loaded, migrations };
    }

    /**
     * The findings of the project in a folder. `texts` gives the text of a file that is open in the editor. A folder
     * that is no project has none.
     */
    findings(folder: string, texts: (file: string) => string | undefined): Promise<FindingsOfAProject | undefined> {
        return this.exclusive(() => this.found(folder, texts));
    }

    /**
     * Runs one reader of the projects at a time: a project that is read again while somebody reads its snippets
     * would change under their hands.
     */
    exclusive<T>(work: () => Promise<T>): Promise<T> {
        const next = this.reading.then(work, work);
        this.reading = next.catch(() => undefined);
        return next;
    }

    private async found(folder: string, texts: (file: string) => string | undefined): Promise<FindingsOfAProject | undefined> {
        try {
            const open = await this.opened(folder, texts);
            if (!open) {
                return undefined;
            }
            const { project, loaded, migrations } = open;
            const gathered = await gather(project, 'warning', loaded);
            const findings = new Map<string, EditorFinding[]>();
            const add = (severity: 1 | 2) => (message: Message) => {
                if (message.folder !== 'migrations') {
                    return;
                }
                const file = gathered.absolute(message);
                const uri = uriOfFile(file);
                findings.set(uri, [...(findings.get(uri) ?? []), { range: wordAt(texts(file) ?? read(file), message.line, message.column), severity, message: message.message, source: 'mig compile' }]);
            };
            gathered.errors.forEach(add(1));
            gathered.warnings.forEach(add(2));
            return { files: loaded.files.map(file => uriOfFile(path.join(migrations, file))), findings };
        } catch (error) {
            // A file that is not UTF-8 refuses the project as a wrong setting does.
            if (error instanceof UsageError || (error instanceof Error && error.name === 'NotUtf8')) {
                return { files: [], findings: new Map(), refused: refusalOf(folder, error.message) };
            }
            throw error;
        }
    }
}

/**
 * Where a refusal of the commands stands, and what it says: a message that starts with a file of the project and a
 * line stands there, any other at the top of the project file.
 */
function refusalOf(folder: string, message: string): { file: string, finding: EditorFinding } {
    const [, named, line, text] = new RegExp(`^(${escaped(PROJECT_FILE)}|${escaped(LOCAL_FILE)}):(\\d+): ([\\s\\S]*)$`).exec(message) ?? [];
    const file = path.join(folder, named ?? PROJECT_FILE);
    return { file: uriOfFile(file), finding: { range: wordAt(read(file), Number(line ?? 1), 1), severity: 1, message: text ?? message, source: 'mig compile' } };
}

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function read(file: string): string {
    return fs.existsSync(file) ? readText(file) : '';
}

/** The word of a text at a line and a column, both counted from 1, as a range of an editor: one character where there is no word. */
function wordAt(text: string, line: number, column: number): EditorFinding['range'] {
    const rest = (text.split('\n')[line - 1] ?? '').replace(/\r$/, '').slice(column - 1);
    const length = Math.max(1, /^\S+/.exec(rest)?.[0].length ?? 1);
    return { start: { line: line - 1, character: column - 1 }, end: { line: line - 1, character: column - 1 + length } };
}

/**
 * Lets a language server show the findings of `mig compile`: when the author has typed, and has paused for a moment,
 * the project of the file is compiled with what is typed, and the files whose findings are others than before are
 * checked again. One project is compiled at a time; what was typed meanwhile is compiled after it.
 */
export function showProjectFindings(server: StartedServer, projects: ProjectsOfAnEditor, pause = 150): void {
    const store = server.migql.validation.ProjectFindings;
    const waiting = new Map<string, ReturnType<typeof setTimeout>>();
    const running = new Set<string>();
    const typedMeanwhile = new Set<string>();
    /** The snippets of each project at its last compile, and the file of its last refusal: what is gone has to be taken away. */
    const snippets = new Map<string, string[]>();
    const refusals = new Map<string, string>();

    const compile = async (folder: string): Promise<void> => {
        if (running.has(folder)) {
            typedMeanwhile.add(folder);
            return;
        }
        running.add(folder);
        try {
            const found = await projects.findings(folder, file => typedText(server, file));
            const refused = found?.refused;
            if (refusals.has(folder) && refusals.get(folder) !== refused?.file) {
                publish(server, refusals.get(folder)!, []);
                refusals.delete(folder);
            }
            if (refused) {
                publish(server, refused.file, [refused.finding]);
                refusals.set(folder, refused.file);
            }
            // A project that is refused has no plan: the findings of its last plan go.
            const files = refused ? snippets.get(folder) ?? [] : found?.files ?? [];
            snippets.set(folder, found?.files ?? []);
            await checkAgain(server, store.set(files, found?.findings ?? new Map()));
        } catch (error) {
            // A defect here must not end the server: the checks of the file itself go on.
            server.shared.lsp.Connection?.console.error(`MIG-Ace could not compile the project ${folder}: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
        } finally {
            running.delete(folder);
            if (typedMeanwhile.delete(folder)) {
                schedule(folder);
            }
        }
    };
    const schedule = (folder: string): void => {
        clearTimeout(waiting.get(folder));
        waiting.set(folder, setTimeout(() => {
            waiting.delete(folder);
            void compile(folder);
        }, pause));
    };
    const changed = (file: string): void => {
        const folder = findProject(path.dirname(file));
        if (folder !== undefined) {
            schedule(folder);
        }
    };
    onTyped(server, changed);
    // A file that was opened before this was ready has had no compile yet.
    openFiles(server).forEach(changed);
    // What is saved outside the snippets counts too: the project file, a file of schema/, a release file.
    onSaved(server, file => {
        if (/\.(yaml|sql)$/.test(file)) {
            changed(file);
        }
    });
}
