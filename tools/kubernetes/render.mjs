// Renders the chart of MIG-Ace with Helm: for its tests, and for the plain YAML in clients/kubernetes/plain/, which is
// the rendering of the example for projects without Helm. Usage: node tools/kubernetes/render.mjs
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseAllDocuments, stringify } from 'yaml';

const KUBERNETES = fileURLToPath(new URL('../../clients/kubernetes', import.meta.url));
export const CHART = path.join(KUBERNETES, 'chart/migace');
export const EXAMPLE = path.join(KUBERNETES, 'example/bookshop');
export const PLAIN = path.join(KUBERNETES, 'plain');

/** Whether this computer has Helm. Without it the chart cannot be rendered, and its tests are left out. */
export const hasHelm = spawnSync('helm', ['version', '--short']).status === 0;

/**
 * The objects that Helm renders for the example chart, with the library chart as it is in the repository.
 * `values` are values as `--set-json` takes them: `{ 'migace.namespaces': ['reports'] }`. A rendering that Helm
 * refuses throws with what Helm said. `options.upgrade` renders as `helm upgrade` does, where `helm install` is the
 * default; `options.values` names files of values, as `--values` takes them.
 */
export function render(values = {}, release = 'bookshop', namespace = 'shop', options = {}) {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'migace-chart-'));
    try {
        const chart = path.join(folder, 'bookshop');
        fs.cpSync(EXAMPLE, chart, { recursive: true });
        fs.cpSync(CHART, path.join(chart, 'charts/migace'), { recursive: true });
        const sets = Object.entries(values).flatMap(([name, value]) => ['--set-json', `${name}=${JSON.stringify(value)}`]);
        const files = (options.values ?? []).flatMap(file => ['--values', file]);
        const helm = spawnSync('helm', ['template', release, chart, '--namespace', namespace, ...(options.upgrade ? ['--is-upgrade'] : []), ...files, ...sets], { encoding: 'utf8' });
        if (helm.status !== 0) {
            throw new Error(helm.stderr.trim());
        }
        return parseAllDocuments(helm.stdout).map(document => document.toJS()).filter(object => object !== null);
    } finally {
        fs.rmSync(folder, { recursive: true, force: true });
    }
}

/** The order in which the plain YAML lists the objects of a file, and the file of each kind. */
const FILES = [
    ['rbac.yaml', ['ServiceAccount', 'Role', 'RoleBinding'], 'The rights of the runner in a pod: a service account that may list the pods, deployments and stateful sets of the namespace.'],
    ['finish-cronjob.yaml', ['CronJob'], 'The phase finish. This CronJob never runs by itself; start the phase with: kubectl create job bookshop-finish-1 --from=cronjob/bookshop-migace-finish'],
    ['deployment.yaml', ['Deployment'], 'The application. Its init container runs the phase start. What MIG-Ace needs beside it is the label, the annotation and the two variables of its pod template.'],
];

/** The plain YAML of the example: the rendering without what only Helm reads, one file per kind of object. */
export function plainFiles() {
    const objects = render().map(object => {
        const annotations = Object.fromEntries(Object.entries(object.metadata.annotations ?? {}).filter(([name]) => !name.startsWith('helm.sh/')));
        const metadata = { ...object.metadata, annotations };
        if (Object.keys(annotations).length === 0) {
            delete metadata.annotations;
        }
        return { ...object, metadata };
    });
    return Object.fromEntries(FILES.map(([file, kinds, about]) => {
        const documents = kinds.flatMap(kind => objects.filter(object => object.kind === kind)).map(object => stringify(object, { lineWidth: 0 }));
        return [file, `# ${about}\n# Written by "node tools/kubernetes/render.mjs" from the chart of MIG-Ace. Change the chart, not this file.\n${documents.join('---\n')}`];
    }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    fs.rmSync(PLAIN, { recursive: true, force: true });
    fs.mkdirSync(PLAIN, { recursive: true });
    for (const [file, text] of Object.entries(plainFiles())) {
        fs.writeFileSync(path.join(PLAIN, file), text);
        console.log(`wrote clients/kubernetes/plain/${file}`);
    }
}
