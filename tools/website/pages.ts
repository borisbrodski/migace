import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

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
