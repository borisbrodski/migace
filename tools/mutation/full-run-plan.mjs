// The plan of a full mutation run in chunks, and the reading of its reports. tools/mutation/full-run.mjs runs it.
import * as fs from 'node:fs';
import * as path from 'node:path';

/** The TypeScript files of the patterns of a package in stryker.config.mjs: "dir/**\/*.ts", and "!dir/**" or "!file" to leave out. */
export function filesOf(patterns, root) {
    const excluded = patterns.filter(pattern => pattern.startsWith('!')).map(pattern => pattern.slice(1));
    const isExcluded = file => excluded.some(pattern => (pattern.endsWith('/**') ? file.startsWith(pattern.slice(0, -2)) : file === pattern));
    const walk = folder => fs.readdirSync(path.join(root, folder), { withFileTypes: true }).flatMap(entry => {
        const file = `${folder}/${entry.name}`;
        return entry.isDirectory() ? walk(file) : entry.name.endsWith('.ts') ? [file] : [];
    });
    return patterns.filter(pattern => !pattern.startsWith('!'))
        .flatMap(pattern => walk(pattern.replace(/\/\*\*\/\*\.ts$/, '')))
        .filter(file => !isExcluded(file))
        .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** Files in their order, grouped up to a number of lines. */
export function chunksOf(files, maxLines) {
    const chunks = [];
    let lines = 0;
    for (const file of files) {
        if (chunks.length === 0 || lines + file.lines > maxLines) {
            chunks.push([]);
            lines = 0;
        }
        chunks.at(-1).push(file.path);
        lines += file.lines;
    }
    return chunks;
}

/** A step for every chunk of every package, then the Java runner if there is a JDK. */
export function planOf(commit, packages, withJava) {
    const steps = packages.flatMap(each => each.chunks.map((files, index) =>
        ({ id: `${each.package}-${index + 1}`, kind: 'stryker', package: each.package, files, done: false })));
    return { commit, steps: withJava ? [...steps, { id: 'java', kind: 'java', done: false }] : steps };
}

export function nextStep(plan) {
    return plan.steps.find(step => !step.done);
}

/** One report of Stryker from the reports of the chunks of a package. */
export function mergeReports(reports) {
    return {
        ...reports[0],
        files: Object.assign({}, ...reports.map(report => report.files)),
        testFiles: Object.assign({}, ...reports.map(report => report.testFiles ?? {})),
    };
}

const mutantsOf = report => Object.entries(report.files).flatMap(([file, { mutants }]) => mutants.map(mutant => ({ file, ...mutant })));

/** The score as Stryker counts it: killed and timed out, of those and the ones that survived or that no test reaches. */
export function scoreOf(report) {
    const statuses = mutantsOf(report).map(mutant => mutant.status);
    const detected = statuses.filter(status => status === 'Killed' || status === 'Timeout').length;
    return { detected, total: detected + statuses.filter(status => status === 'Survived' || status === 'NoCoverage').length };
}

export function survivorsOf(report) {
    return mutantsOf(report).filter(mutant => mutant.status === 'Survived' || mutant.status === 'NoCoverage')
        .map(mutant => `${mutant.file}:${mutant.location.start.line} ${mutant.status} ${mutant.mutatorName}: ${mutant.replacement}`);
}

/** The score of the mutations.xml of PIT. */
export function javaScoreOf(xml) {
    const mutations = xml.match(/<mutation [^>]*>/g) ?? [];
    return { detected: mutations.filter(tag => /detected='true'/.test(tag)).length, total: mutations.length };
}
