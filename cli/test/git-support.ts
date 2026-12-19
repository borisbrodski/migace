import * as fs from 'node:fs';
import * as path from 'node:path';
import { gitEnvironment as sharedEnvironment, runGit } from '../../tools/testing/git.js';
import { temporaryFolder } from './support.js';

/** The environment of git in a test, with a home folder of its own. */
export function gitEnvironment(): Record<string, string> {
    return sharedEnvironment(temporaryFolder());
}

/** A git repository in a temporary folder, for the tests of the commands that read a revision. */
export class TestRepository {
    readonly env = gitEnvironment();

    constructor(readonly folder: string = temporaryFolder()) {
        this.git('init', '--quiet', '--initial-branch=main');
        this.git('config', 'core.autocrlf', 'false');
    }

    git(...args: string[]): string {
        return runGit(this.folder, this.env, ...args);
    }

    write(files: Record<string, string>): this {
        for (const [file, text] of Object.entries(files)) {
            fs.mkdirSync(path.dirname(path.join(this.folder, file)), { recursive: true });
            fs.writeFileSync(path.join(this.folder, file), text);
        }
        return this;
    }

    remove(...files: string[]): this {
        files.forEach(file => fs.rmSync(path.join(this.folder, file), { recursive: true }));
        return this;
    }

    /** Commits everything, and gives the commit a tag when one is named. The result is the commit id. */
    commit(message: string, tag?: string): string {
        this.git('add', '--all');
        this.git('commit', '--quiet', '--allow-empty', '-m', message);
        if (tag) {
            this.git('tag', tag);
        }
        return this.git('rev-parse', 'HEAD').trim();
    }

    /** What must be the same before and after a command that only reads the history. */
    state(): { status: string, head: string, files: Record<string, string> } {
        const files: Record<string, string> = {};
        const walk = (at: string) => {
            for (const entry of fs.readdirSync(path.join(this.folder, at), { withFileTypes: true })) {
                const file = path.posix.join(at, entry.name);
                if (entry.isDirectory()) {
                    if (file !== '.git') {
                        walk(file);
                    }
                } else {
                    files[file] = fs.readFileSync(path.join(this.folder, file)).toString('base64');
                }
            }
        };
        walk('');
        return { status: this.git('status', '--porcelain'), head: `${this.git('rev-parse', 'HEAD').trim()} ${this.git('symbolic-ref', 'HEAD').trim()}`, files };
    }
}
