import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { readVersion } from '../version/version.mjs';
import { CHART, hasHelm, PLAIN, plainFiles, render } from './render.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));

/* eslint-disable @typescript-eslint/no-explicit-any -- the objects of a cluster, as YAML gives them */
type KubernetesObject = Record<string, any>;

const named = (objects: KubernetesObject[], kind: string, name?: string) => objects.filter(object => object.kind === kind && (name === undefined || object.metadata.name === name));
const one = (objects: KubernetesObject[], kind: string, name?: string): KubernetesObject => {
    const found = named(objects, kind, name);
    expect(found.map(object => object.metadata.name), `${kind} ${name ?? ''}`).toHaveLength(1);
    return found[0];
};
/** The pod template of every workload of a rendering, with the object it belongs to. */
const podsOf = (objects: KubernetesObject[]) => objects.flatMap(object => {
    const template = object.kind === 'CronJob' ? object.spec.jobTemplate.spec.template : object.spec?.template;
    return template ? [{ of: `${object.kind} ${object.metadata.name}`, pod: template }] : [];
});
const argsOf = (job: KubernetesObject): string[] => (job.kind === 'CronJob' ? job.spec.jobTemplate.spec.template : job.spec.template).spec.containers[0].args;

test('the chart has the version of MIG-Ace', () => {
    expect(fs.readFileSync(path.join(CHART, 'Chart.yaml'), 'utf8')).toContain(`\nversion: ${readVersion(ROOT)}\n`);
    expect(fs.readFileSync(path.join(ROOT, 'clients/kubernetes/example/bookshop/Chart.yaml'), 'utf8')).toContain(`  - name: migace\n    version: ${readVersion(ROOT)}\n`);
});

// The tests below render the chart with Helm. A computer without Helm leaves them out, as one without a JDK leaves out the tests of the Java runner.
describe.skipIf(!hasHelm)('The chart of MIG-Ace', () => {
    // M7.10-AC-09
    test('gives the phase start as a Job that Helm runs before it installs or upgrades the release', () => {
        const start = one(render(), 'Job', 'bookshop-migace-start');

        expect(start.metadata.annotations).toEqual({ 'helm.sh/hook': 'pre-install,pre-upgrade', 'helm.sh/hook-weight': '0', 'helm.sh/hook-delete-policy': 'before-hook-creation' });
        expect(start.spec.backoffLimit).toBe(0);
        expect(start.spec.template.spec.restartPolicy).toBe('Never');
        expect(start.spec.template.spec.containers[0].command).toEqual(['java', '-cp', '/app/lib/*', 'org.openbrod.migace.Main']);
        expect(argsOf(start)).toEqual(['--url', 'jdbc:postgresql://postgresql:5432/bookshop?autosave=conservative', '--user', 'bookshop', '--schema', 'public', '--phase', 'start', '--packed']);
    });

    // M7.10-AC-09
    test('gives the phase finish as a CronJob that never runs by itself, so that an operator starts it; no Job of finish by default', () => {
        const objects = render();
        const finish = one(objects, 'CronJob', 'bookshop-migace-finish');

        expect(finish.spec).toMatchObject({ suspend: true, schedule: '0 0 31 2 *', concurrencyPolicy: 'Forbid' });
        expect(finish.metadata.annotations).toBeUndefined();
        expect(argsOf(finish)).toEqual(['--url', 'jdbc:postgresql://postgresql:5432/bookshop?autosave=conservative', '--user', 'bookshop', '--schema', 'public', '--phase', 'finish', '--packed']);
        expect(named(objects, 'Job').map(job => job.metadata.name)).toEqual(['bookshop-migace-start']);
    });

    // M7.10-AC-09
    test('runs the phase finish after the upgrade when the value migace.finish.run says so', () => {
        const finish = one(render({ 'migace.finish.run': true }), 'Job', 'bookshop-migace-finish');

        expect(finish.metadata.annotations).toEqual({ 'helm.sh/hook': 'post-install,post-upgrade', 'helm.sh/hook-weight': '0', 'helm.sh/hook-delete-policy': 'before-hook-creation' });
        expect(argsOf(finish)).toContain('finish');
    });

    // M7.10-AC-09
    test('gives a service account with the right to get and list pods, deployments and stateful sets in its namespace, created before the Job of start, and no right for the whole cluster', () => {
        const objects = render();
        const role = one(objects, 'Role', 'bookshop-migace');
        const binding = one(objects, 'RoleBinding', 'bookshop-migace');
        const account = one(objects, 'ServiceAccount', 'bookshop-migace');

        expect(role.rules).toEqual([
            { apiGroups: [''], resources: ['pods'], verbs: ['get', 'list'] },
            { apiGroups: ['apps'], resources: ['deployments', 'statefulsets'], verbs: ['get', 'list'] },
        ]);
        expect(binding.roleRef).toEqual({ apiGroup: 'rbac.authorization.k8s.io', kind: 'Role', name: 'bookshop-migace' });
        expect(binding.subjects).toEqual([{ kind: 'ServiceAccount', name: 'bookshop-migace', namespace: 'shop' }]);
        for (const object of [account, role, binding]) {
            expect(object.metadata.namespace).toBe('shop');
            expect(object.metadata.annotations).toEqual({ 'helm.sh/hook': 'pre-install,pre-upgrade', 'helm.sh/hook-weight': '-10', 'helm.sh/hook-delete-policy': 'before-hook-creation' });
        }
        expect(objects.map(object => object.kind).filter(kind => kind.startsWith('Cluster'))).toEqual([]);
        expect(podsOf(objects).filter(({ of }) => of.includes('migace')).map(({ pod }) => pod.spec.serviceAccountName)).toEqual(['bookshop-migace', 'bookshop-migace']);
        // The message of the runner for a missing right shows the same rules.
        const runner = fs.readFileSync(path.join(ROOT, 'clients/java/src/main/java/org/openbrod/migace/ClusterCheck.java'), 'utf8');
        for (const rule of role.rules) {
            expect(runner).toContain(`resources: [${rule.resources.map((each: string) => `\\"${each}\\"`).join(', ')}]`);
        }
    });

    // M7.10-AC-02, M7.10-AC-09
    test('with more namespaces, gives the same right in each of them and names them to the runner', () => {
        const objects = render({ 'migace.namespaces': ['reports', 'tools'] });

        expect(named(objects, 'Role').map(role => role.metadata.namespace)).toEqual(['shop', 'reports', 'tools']);
        expect(named(objects, 'RoleBinding').map(binding => [binding.metadata.namespace, binding.subjects[0].namespace])).toEqual([['shop', 'shop'], ['reports', 'shop'], ['tools', 'shop']]);
        expect(named(objects, 'ServiceAccount')).toHaveLength(1);
        expect(argsOf(one(objects, 'Job'))).toEqual(expect.arrayContaining(['--namespaces', 'reports,tools']));
        expect(argsOf(one(objects, 'CronJob'))).toEqual(expect.arrayContaining(['--namespaces', 'reports,tools']));
    });

    // M7.10-AC-06, M7.10-AC-07
    test('passes the two switches on: no check of the cluster to the phase finish, a strict setup to the phase start', () => {
        const objects = render({ 'migace.clusterCheck': false, 'migace.strictSetup': true });

        expect(argsOf(one(objects, 'CronJob'))).toContain('--no-cluster-check');
        expect(argsOf(one(objects, 'CronJob'))).not.toContain('--strict-setup');
        expect(argsOf(one(objects, 'Job'))).toContain('--strict-setup');
        expect(argsOf(one(objects, 'Job'))).not.toContain('--no-cluster-check');
        const plain = render();
        expect([...argsOf(one(plain, 'CronJob')), ...argsOf(one(plain, 'Job'))].filter(arg => arg === '--no-cluster-check' || arg === '--strict-setup')).toEqual([]);
    });

    test('gives the password of the database to the runner from a Secret, never as an argument', () => {
        const { pod } = podsOf(render()).find(({ of }) => of === 'Job bookshop-migace-start')!;

        expect(pod.spec.containers[0].env).toEqual([{ name: 'MIGACE_PASSWORD', valueFrom: { secretKeyRef: { name: 'bookshop-database', key: 'password' } } }]);
        expect(JSON.stringify(pod.spec.containers[0].args)).not.toMatch(/password/i);
        // A Secret without a named key has the key "password".
        const withoutKey = podsOf(render({ 'migace.database.passwordSecret.key': null })).find(({ of }) => of === 'Job bookshop-migace-start')!;
        expect(withoutKey.pod.spec.containers[0].env[0].valueFrom.secretKeyRef).toEqual({ name: 'bookshop-database', key: 'password' });
        const otherKey = podsOf(render({ 'migace.database.passwordSecret.key': 'owner-password' })).find(({ of }) => of === 'Job bookshop-migace-start')!;
        expect(otherKey.pod.spec.containers[0].env[0].valueFrom.secretKeyRef.key).toBe('owner-password');
    });

    // M7.10-AC-09
    test('has helpers that write the label of the setup, the annotation of the fingerprint and the two variables into a pod template', () => {
        const deployment = one(render({ 'migace.fingerprint': `s1:${'ab12'.repeat(16)}` }), 'Deployment');
        const { metadata, spec } = deployment.spec.template;

        expect(metadata.labels['migace.openbrod.org/setup']).toBe('bookshop');
        expect(metadata.annotations).toEqual({ 'migace.openbrod.org/fingerprint': `s1:${'ab12'.repeat(16)}` });
        expect(spec.containers[0].env.slice(0, 2)).toEqual([
            { name: 'MIGACE_SETUP', valueFrom: { fieldRef: { fieldPath: "metadata.labels['migace.openbrod.org/setup']" } } },
            { name: 'MIGACE_FINGERPRINT', valueFrom: { fieldRef: { fieldPath: "metadata.annotations['migace.openbrod.org/fingerprint']" } } },
        ]);
        // The pods of the Jobs are no instances of the application: they carry no mark, and the phase finish does not count them.
        for (const { of, pod } of podsOf(render()).filter(each => each.of.includes('migace'))) {
            expect(pod.metadata.labels['migace.openbrod.org/setup'], of).toBeUndefined();
        }
    });

    // M7.10-AC-10: the level "restricted" of pod security, and the default rule of OpenShift.
    test('lets every pod run with any user id, without root, without a capability, with a read-only root file system and /tmp as the only place to write', () => {
        const pods = podsOf(render({ 'migace.finish.run': true }));

        expect(pods.map(({ of }) => of)).toEqual(['Deployment bookshop', 'CronJob bookshop-migace-finish', 'Job bookshop-migace-start', 'Job bookshop-migace-finish']);
        for (const { of, pod } of pods) {
            expect(pod.spec.securityContext, of).toEqual({ runAsNonRoot: true, seccompProfile: { type: 'RuntimeDefault' } });
            expect(pod.spec.containers, of).toHaveLength(1);
            expect(pod.spec.initContainers, of).toBeUndefined();
            expect(pod.spec.containers[0].securityContext, of).toEqual({ allowPrivilegeEscalation: false, readOnlyRootFilesystem: true, capabilities: { drop: ['ALL'] } });
            expect(pod.spec.volumes, of).toEqual([{ name: 'tmp', emptyDir: {} }]);
            expect(pod.spec.containers[0].volumeMounts, of).toEqual([{ name: 'tmp', mountPath: '/tmp' }]);
            for (const forbidden of ['hostNetwork', 'hostPID', 'hostIPC']) {
                expect(pod.spec[forbidden], `${of} ${forbidden}`).toBeUndefined();
            }
        }
    });

    test('says which value is missing', () => {
        expect(() => render({ 'migace.setup': null })).toThrow('migace.setup is the name of the setup: the "name" of migace.yaml');
        expect(() => render({ 'migace.fingerprint': null })).toThrow('migace.fingerprint is the fingerprint of the migration script of the image');
        expect(() => render({ 'migace.image': null })).toThrow('migace.image is the image with the runner and the migration script');
        expect(() => render({ 'migace.database.url': null })).toThrow('migace.database.url is the JDBC address of the database');
        expect(() => render({ 'migace.database.passwordSecret': null })).toThrow('migace.database.passwordSecret.name is the Secret with the password of the database');
    });

    // M7.10-AC-09
    test('is there as plain YAML too: the files of clients/kubernetes/plain/ are its rendering, without what only Helm reads', () => {
        const files = plainFiles();

        expect(Object.keys(files)).toEqual(['rbac.yaml', 'start-job.yaml', 'finish-cronjob.yaml', 'deployment.yaml']);
        for (const [file, text] of Object.entries(files)) {
            expect(fs.readFileSync(path.join(PLAIN, file), 'utf8'), `${file}: run "node tools/kubernetes/render.mjs"`).toBe(text);
            expect(text).not.toContain('helm.sh/');
        }
        expect(fs.readdirSync(PLAIN).sort()).toEqual(Object.keys(files).sort());
    });
});
