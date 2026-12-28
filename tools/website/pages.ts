import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { temporaryFolder } from '../testing/temporary-folder.js';

export const DOCS = fileURLToPath(new URL('../../website/src/pages/docs', import.meta.url));

/** A page of the documentation: its file below the folder of the pages, its address, its front matter and its text behind it. */
export interface DocsPage {
    file: string;
    url: string;
    title: string;
    audience?: string;
    text: string;
}

/** Every page of the documentation, in the order of the files. */
export function docsPages(): DocsPage[] {
    return fs.readdirSync(DOCS, { recursive: true, encoding: 'utf8' }).filter(file => file.endsWith('.md')).map(file => file.split(path.sep).join('/')).sort().map(file => {
        const raw = fs.readFileSync(path.join(DOCS, file), 'utf8').replace(/\r\n/g, '\n');
        const [, front, text] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(raw) ?? [undefined, '', raw];
        const value = (key: string) => new RegExp(`^${key}: (.*)$`, 'm').exec(front ?? '')?.[1].trim();
        const address = file === 'index.md' ? '' : file.endsWith('/index.md') ? file.slice(0, -'index.md'.length) : `${file.slice(0, -'.md'.length)}/`;
        return { file, url: `/docs/${address}`, title: value('title') ?? '', audience: value('audience'), text: text ?? '' };
    });
}

/** The text of a page that a person reads as prose: without its blocks of code, the code inside a line, and the comments for the tests. */
export function proseOf(text: string): string {
    return text.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '').replace(/<!--[\s\S]*?-->/g, '');
}

/** The sentences of a prose, each on one line and without the marks of a list or a table around it. */
export function sentencesOf(prose: string): string[] {
    return prose.split(/\n\s*\n|\n(?=[-|#]|\d+\. )/).flatMap(block => block.replace(/\s+/g, ' ').split(/(?<=[.:?!])\s+(?=[A-Z*`[(])|\s*\|\s*/))
        .map(sentence => sentence.replace(/^[-#*\d. ]+(?=\S)/, match => (match.includes('**') ? '**' : '')).trim()).filter(sentence => sentence !== '' && !/^-+$/.test(sentence));
}

/** An entry of the navigation of the website, and a group of them for one kind of reader. */
export interface NavItem { title: string, href: string }
export interface NavGroup { title: string, audience: 'developer' | 'host' | 'both', items: NavItem[] }

/** What the navigation of the website exports, as far as the tests ask it. */
export interface Nav {
    docsNav: NavGroup[];
    pathOf(audience: 'developer' | 'host'): NavItem[];
}

/**
 * The navigation of the website, `website/src/lib/nav.ts`. The website is a project of its own, with its own install
 * and a tsconfig that names a package of that install; a computer that runs the tests of the tools has neither. So the
 * file is not imported: its text is turned into JavaScript here, which needs no settings, and that is loaded.
 */
export async function loadNav(): Promise<Nav> {
    const source = fileURLToPath(new URL('../../website/src/lib/nav.ts', import.meta.url));
    const { outputText } = ts.transpileModule(fs.readFileSync(source, 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
    const folder = temporaryFolder('migace-nav-');
    try {
        fs.writeFileSync(path.join(folder, 'nav.mjs'), outputText);
        return await import(pathToFileURL(path.join(folder, 'nav.mjs')).href) as Nav;
    } finally {
        fs.rmSync(folder, { recursive: true, force: true });
    }
}

