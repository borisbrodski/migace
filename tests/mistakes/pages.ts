import * as fs from 'node:fs';
import { fileURLToPath } from 'node:url';

/** The pages of the guide about a release with a mistake: one for the developer, one for the host. */
const PAGES = ['../../website/src/pages/docs/shipped-a-mistake.md', '../../website/src/pages/docs/host/upgrade-failed.md'].map(page => fileURLToPath(new URL(page, import.meta.url)));

/** A block of a page that a scenario stands behind: the comment `<!-- scenario <name>: <what> -->` and the fenced block after it. */
export interface PageBlock {
    page: string;
    scenario: string;
    /** What of the scenario the block shows: `the mistake`, `the repair`, `the proof of the repair`, or the name of an installation. */
    what: string;
    text: string;
}

/** Every such block of the two pages. A checkout without the website has none. */
export function pageBlocks(): PageBlock[] {
    return PAGES.filter(page => fs.existsSync(page)).flatMap(page => [...fs.readFileSync(page, 'utf8').matchAll(/<!-- scenario ([a-z0-9-]+): ([^>]+?) -->\n```[a-z]*\n([^]*?)\n```/g)]
        .map(([, scenario, what, text]) => ({ page, scenario, what, text })));
}

/**
 * A line of a page or of a transcript without what differs from run to run and from computer to computer: the start
 * of the command of the runner with its connection, a time, and the digits of a fingerprint or a checksum.
 */
export function withoutTheRun(line: string): string {
    return line.replace(/^\$ java .*?Main --url \S+ --user \S+ +/, '$ runner ').replace(/ +# the script of .*$/, '')
        .replace(/\d{4}-\d\d-\d\d \d\d:\d\d UTC/g, '<time>').replace(/\b([sv]1):[0-9a-f]+…?/g, '$1:…').trimEnd();
}

/**
 * The first line of a block that the text does not have, in the order of the block; nothing when the text has them
 * all. A line `…` of a block stands for lines that the page leaves out.
 */
export function missingLine(block: string, text: string): string | undefined {
    const lines = text.split('\n').map(withoutTheRun);
    let from = 0;
    for (const wanted of block.split('\n').map(withoutTheRun).filter(line => line !== '…' && line !== '')) {
        const found = lines.indexOf(wanted, from);
        if (found < 0) {
            return wanted;
        }
        from = found + 1;
    }
    return undefined;
}
