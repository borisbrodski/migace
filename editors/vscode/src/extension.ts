import { type ChildProcess, fork } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { LanguageClient, type LanguageClientOptions, type ServerOptions, Trace, TransportKind } from 'vscode-languageclient/node';
import { foldersOf, type Kind, kindOf, type Names, PROJECT_FILE, projectOf, type Server, serverOf, snippetBehind, statusOf } from './project.js';

/** A language server that runs for one folder: a project, or the folder of a snippet that is in no project. */
interface Running {
    client: LanguageClient;
    server: Server;
    started: Promise<void>;
}

/** What the extension gives to its tests. */
export interface Api {
    /** What the status bar shows now. */
    status(): { text: string, tooltip: string };
    /** The language server that serves a file, once the file was opened. */
    serverFor(file: string): Server | undefined;
    /** Ends when the language server of a file has started. */
    started(file: string): Promise<void>;
}

const running = new Map<string, Running>();

/** The commands of the palette: each runs the command of the same name of `mig` in the project. */
const COMMANDS = ['compile', 'test', 'make'] as const;

/** The files that nobody edits, each with the line that says why. The editor opens them read-only. */
const NOT_EDITED: Partial<Record<Kind, string>> = {
    release: 'A release file is written by "mig release" and is never edited: MIG-Ace opens it read-only.',
    archived: 'An archived snippet: every database has run it. It is read, and is no longer part of the migration script: MIG-Ace opens it read-only.',
};

function kindOfFile(file: string): { kind: Kind | undefined, project: string | undefined } {
    const project = projectOf(file);
    const projectFile = project === undefined ? '' : fs.readFileSync(path.join(project, PROJECT_FILE), 'utf8');
    return { kind: kindOf(file, project, foldersOf(projectFile)), project };
}

const fileOf = (document: vscode.TextDocument | undefined) => (document?.uri.scheme === 'file' ? document.uri.fsPath : undefined);

/** The folder that one language server serves: the project of a file, or the folder of a snippet that is in no project. */
const rootOf = (file: string, project: string | undefined) => project ?? path.dirname(file);

/** The name under which a running server is kept. Windows writes the letter of a drive now large and now small. */
const keyOf = (root: string) => (process.platform === 'win32' ? root.toLowerCase() : root);

export function activate(context: vscode.ExtensionContext): Api {
    const bundled = context.asAbsolutePath('server');
    const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left);
    context.subscriptions.push(status);
    /** What the language servers have said about the names of each file. */
    const names = new Map<string, Names>();

    /** Starts the language server for the folder of a snippet, once. */
    const serve = (document: vscode.TextDocument): void => {
        const file = fileOf(document);
        if (file === undefined || document.languageId !== 'migql') {
            return;
        }
        const root = rootOf(file, projectOf(file));
        if (running.has(keyOf(root))) {
            return;
        }
        const server = serverOf(projectOf(file), bundled);
        const serverOptions: ServerOptions = { module: server.module, args: ['ls'], transport: TransportKind.stdio, options: { cwd: root } };
        const clientOptions: LanguageClientOptions = {
            // The snippets of this folder only: another project has a language server of its own, which can be of another version.
            documentSelector: [{ scheme: 'file', language: 'migql', pattern: `${root.split(path.sep).join('/')}/**/*` }],
            workspaceFolder: { uri: vscode.Uri.file(root), name: path.basename(root), index: 0 },
            ...(process.env.MIGACE_E2E_DEBUG ? { outputChannel: debugChannel() } : {}),
        };
        const client = new LanguageClient('migace', `MIG-Ace (${path.basename(root)})`, serverOptions, clientOptions);
        // The language server says how far the names of tables and columns of a file are: the status bar shows it.
        client.onNotification('migace/names', (told: Names & { uri: string }) => {
            names.set(keyOf(vscode.Uri.parse(told.uri).fsPath), told);
            void show(vscode.window.activeTextEditor);
        });
        running.set(keyOf(root), { client, server, started: client.start().then(() => (process.env.MIGACE_E2E_DEBUG ? client.setTrace(Trace.Verbose) : undefined)) });
    };

    /** The status bar names the language server of the file that is shown; for a file that is none of MIG-Ace it shows nothing. */
    const show = async (editor: vscode.TextEditor | undefined): Promise<void> => {
        const file = fileOf(editor?.document);
        const { kind, project } = file === undefined ? { kind: undefined, project: undefined } : kindOfFile(file);
        if (file === undefined || kind === undefined) {
            status.hide();
            return;
        }
        const { text, tooltip } = statusOf(running.get(keyOf(rootOf(file, project)))?.server ?? serverOf(project, bundled), names.get(keyOf(file)));
        status.text = text;
        status.tooltip = tooltip;
        status.show();
        if (NOT_EDITED[kind] !== undefined) {
            await vscode.commands.executeCommand('workbench.action.files.setActiveEditorReadonlyInSession');
        }
    };

    context.subscriptions.push(
        vscode.workspace.onDidOpenTextDocument(serve),
        vscode.window.onDidChangeActiveTextEditor(editor => void show(editor)),
        vscode.languages.registerCodeLensProvider({ scheme: 'file', pattern: '**/*.yaml' }, {
            provideCodeLenses: document => {
                const line = NOT_EDITED[kindOfFile(document.uri.fsPath).kind ?? 'snippet'];
                return line === undefined ? [] : [new vscode.CodeLens(new vscode.Range(0, 0, 0, 0), { title: line, command: '' })];
            },
        }),
        // A release file names its snippets by uid and by name: from either, "go to definition" leads to the snippet.
        vscode.languages.registerDefinitionProvider({ scheme: 'file', pattern: '**/*.yaml' }, {
            provideDefinition: (document, position) => {
                const { kind, project } = kindOfFile(document.uri.fsPath);
                const word = document.getWordRangeAtPosition(position, /[0-9A-Za-z][0-9A-Za-z-]*/);
                if (kind !== 'release' || project === undefined || word === undefined) {
                    return undefined;
                }
                const found = snippetBehind(document.getText(word), project, foldersOf(fs.readFileSync(path.join(project, PROJECT_FILE), 'utf8')));
                return found && new vscode.Location(vscode.Uri.file(found.file), new vscode.Position(found.line, 0));
            },
        }),
        ...COMMANDS.map(name => vscode.commands.registerCommand(`migace.${name}`, () => run(name, bundled))),
    );
    vscode.workspace.textDocuments.forEach(serve);
    void show(vscode.window.activeTextEditor);

    return {
        status: () => ({ text: status.text, tooltip: String(status.tooltip ?? '') }),
        serverFor: file => running.get(keyOf(rootOf(file, projectOf(file))))?.server,
        started: file => running.get(keyOf(rootOf(file, projectOf(file))))?.started ?? Promise.reject(new Error(`No language server runs for ${file}.`)),
    };
}

/** The project that a command of the palette works on: the one of the file that is shown, or the only one of the workspace. */
async function projectOfCommand(): Promise<string | undefined> {
    const file = fileOf(vscode.window.activeTextEditor?.document);
    const shown = file === undefined ? undefined : projectOf(file);
    if (shown !== undefined) {
        return shown;
    }
    const projects = (await vscode.workspace.findFiles(`**/${PROJECT_FILE}`, '**/node_modules/**')).map(uri => path.dirname(uri.fsPath)).sort();
    if (projects.length <= 1) {
        return projects[0];
    }
    return vscode.window.showQuickPick(projects, { placeHolder: 'The project of MIG-Ace' });
}

/**
 * Runs a command of `mig` in the project and shows what it prints in a terminal of the editor. It is the `mig` of the
 * project or else the one of the extension, started with the Node of the editor: the computer needs none of its own.
 * The process is a child of the extension, as the language server is, and the terminal only shows its output: a
 * program of the editor that a terminal starts as Node does not come to its end on every system. The result is the
 * exit code of the command.
 */
async function run(name: typeof COMMANDS[number], bundled: string): Promise<number | undefined> {
    const project = await projectOfCommand();
    if (project === undefined) {
        void vscode.window.showWarningMessage(`MIG-Ace: there is no project in this workspace. A project is a folder with a file ${PROJECT_FILE}.`);
        return undefined;
    }
    const { module } = serverOf(project, bundled);
    const output = new vscode.EventEmitter<string>();
    // A terminal wants a carriage return with every line feed.
    const print = (text: string) => output.fire(text.replace(/\r?\n/g, '\r\n'));
    return new Promise<number>(resolve => {
        let child: ChildProcess | undefined;
        const terminal = vscode.window.createTerminal({
            name: `mig ${name}`,
            pty: {
                onDidWrite: output.event,
                open: () => {
                    print(`mig ${name}, in ${project}\n\n`);
                    child = fork(module, [name, '--color', 'always'], { cwd: project, silent: true, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } });
                    child.stdout?.on('data', (text: Buffer) => print(text.toString()));
                    child.stderr?.on('data', (text: Buffer) => print(text.toString()));
                    child.on('error', error => {
                        print(`\nmig ${name} could not be started: ${error.message}\n`);
                        resolve(-1);
                    });
                    child.on('exit', code => {
                        print(`\nmig ${name} ended with exit code ${code ?? -1}.\n`);
                        resolve(code ?? -1);
                    });
                },
                // The author closes the terminal: a command that still runs is stopped.
                close: () => child?.kill(),
            },
        });
        terminal.show(true);
    });
}

function debugChannel(): vscode.LogOutputChannel {
    const log = (text: string) => console.log(`SERVER-OUTPUT ${text}`);
    const level = (...parts: unknown[]) => log(parts.map(String).join(' '));
    return {
        name: 'debug', append: log, appendLine: log, replace: log, clear: () => undefined, show: () => undefined, hide: () => undefined, dispose: () => undefined,
        error: level, warn: level, info: level, debug: level, trace: level, logLevel: 1, onDidChangeLogLevel: () => ({ dispose: () => undefined }),
    } as unknown as vscode.LogOutputChannel;
}

export async function deactivate(): Promise<void> {
    await Promise.all([...running.values()].map(each => each.client.stop()));
    running.clear();
}
