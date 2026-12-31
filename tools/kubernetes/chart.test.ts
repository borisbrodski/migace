import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { readVersion } from '../version/version.mjs';
import { CHART, EXAMPLE, hasHelm, PLAIN, plainFiles, render as rendered } from './render.mjs';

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
describe.skipIf(!hasHelm)('The chart of MIG-Ace, with the phase start as a Job', () => {
    // M7.14-AC-04: the way of M7.10, now chosen with a value.
    const render = (values: Record<string, unknown> = {}) => rendered({ 'migace.start': 'job', ...values });

    // M7.10-AC-09
    test('gives the phase start as a Job that Helm runs before it installs or upgrades the release', () => {
        const start = one(render(), 'Job', 'bookshop-migace-start');

        expect(start.metadata.annotations).toEqual({ 'helm.sh/hook': 'pre-install,pre-upgrade', 'helm.sh/hook-weight': '0', 'helm.sh/hook-delete-policy': 'before-hook-creation' });
        expect(start.spec.backoffLimit).toBe(0);
        expect(start.spec.template.spec.restartPolicy).toBe('Never');
        expect(start.spec.template.spec.containers[0].command).toEqual(['java', '-cp', '/app/lib/*', 'org.openbrod.migace.Main']);
        // M7.14-AC-12: on helm install the run may install an empty database.
        expect(argsOf(start)).toEqual(['--url', 'jdbc:postgresql://postgresql:5432/bookshop?autosave=conservative', '--user', 'bookshop', '--schema', 'public', '--phase', 'start', '--install', '--packed']);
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
        const role = one(objects, 'Role', 'bookshop-migace-hook');
        const binding = one(objects, 'RoleBinding', 'bookshop-migace-hook');
        const account = one(objects, 'ServiceAccount', 'bookshop-migace-hook');

        expect(role.rules).toEqual([
            { apiGroups: [''], resources: ['pods'], verbs: ['get', 'list'] },
            { apiGroups: ['apps'], resources: ['deployments', 'statefulsets'], verbs: ['get', 'list'] },
        ]);
        expect(binding.roleRef).toEqual({ apiGroup: 'rbac.authorization.k8s.io', kind: 'Role', name: 'bookshop-migace-hook' });
        expect(binding.subjects).toEqual([{ kind: 'ServiceAccount', name: 'bookshop-migace-hook', namespace: 'shop' }]);
        for (const object of [account, role, binding]) {
            expect(object.metadata.namespace).toBe('shop');
            expect(object.metadata.annotations).toEqual({ 'helm.sh/hook': 'pre-install,pre-upgrade', 'helm.sh/hook-weight': '-10', 'helm.sh/hook-delete-policy': 'before-hook-creation' });
        }
        expect(objects.map(object => object.kind).filter(kind => kind.startsWith('Cluster'))).toEqual([]);
        expect(podsOf(objects).filter(({ of }) => of.includes('migace')).map(({ pod }) => pod.spec.serviceAccountName)).toEqual(['bookshop-migace-hook', 'bookshop-migace-hook']);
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

    // M7.17-AC-03: Helm creates a hook and forgets it. An object of the release with the same name could not be installed
    // next to it, so a release whose way changes would stop; the rights of the Job have a name of their own.
    test('names the rights that are hooks apart from those that are objects of the release in the other ways', () => {
        expect(named(render(), 'ServiceAccount').map(account => account.metadata.name)).toEqual(['bookshop-migace-hook']);
        expect(named(rendered(), 'ServiceAccount').map(account => account.metadata.name)).toEqual(['bookshop-migace']);
        const long = rendered({ 'migace.start': 'job' }, 'a-release-of-the-bookshop-with-a-name-of-fifty-three');
        expect(one(long, 'ServiceAccount').metadata.name.length).toBeLessThanOrEqual(63);
        expect(one(long, 'ServiceAccount').metadata.name).toMatch(/-hook$/);
    });

    // M7.10-AC-06, M7.10-AC-07
    test('passes the two switches on: no check of the cluster to the phase finish, a strict setup to the phase start', () => {
        const objects = rendered({ 'migace.start': 'job', 'migace.clusterCheck': false, 'migace.strictSetup': true }, 'bookshop', 'shop', { upgrade: true });

        expect(argsOf(one(objects, 'CronJob'))).toContain('--no-cluster-check');
        expect(argsOf(one(objects, 'CronJob'))).not.toContain('--strict-setup');
        expect(argsOf(one(objects, 'Job'))).toContain('--strict-setup');
        expect(argsOf(one(objects, 'Job'))).not.toContain('--no-cluster-check');
        const plain = render();
        expect([...argsOf(one(plain, 'CronJob')), ...argsOf(one(plain, 'Job'))].filter(arg => arg === '--no-cluster-check' || arg === '--strict-setup')).toEqual([]);
    });

    // M7.17-AC-02: before the first install no workload carries the label of the setup, so the strict check could only fail
    test('leaves the strict check of the setup out on helm install, where the Job runs before the workload exists, and a value forces it', () => {
        const start = (strict: unknown, upgrade: boolean) => argsOf(one(rendered({ 'migace.start': 'job', 'migace.strictSetup': strict }, 'bookshop', 'shop', { upgrade }), 'Job'));

        expect(start(true, false)).not.toContain('--strict-setup');
        expect(start(true, true)).toContain('--strict-setup');
        expect(start('always', false)).toContain('--strict-setup');
        expect(start('always', true)).toContain('--strict-setup');
        expect(start(false, true)).not.toContain('--strict-setup');
        expect(() => start('sometimes', false)).toThrow('migace.strictSetup is true, false or always, not sometimes');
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

    // M7.28-AC-09: to ask a condition again is the word of a person at a command, never of a cluster.
    test('has no value that lets a run ask the conditions of its parts again', () => {
        const templates = fs.readdirSync(path.join(CHART, 'templates')).map(name => fs.readFileSync(path.join(CHART, 'templates', name), 'utf8')).join('\n');

        expect(templates).not.toMatch(/decide[-_]again/i);
        expect(fs.readFileSync(path.join(EXAMPLE, 'values.yaml'), 'utf8')).not.toMatch(/decide/i);
    });

    test('says which value is missing', () => {
        expect(() => render({ 'migace.setup': null })).toThrow('migace.setup is the name of the setup: the "name" of migace.yaml');
        expect(() => render({ 'migace.fingerprint': null })).toThrow('migace.fingerprint is the fingerprint of the migration script of the image');
        expect(() => render({ 'migace.image': null })).toThrow('migace.image is the image with the runner and the migration script');
        expect(() => render({ 'migace.database.url': null })).toThrow('migace.database.url is the JDBC address of the database');
        expect(() => render({ 'migace.database.passwordSecret': null })).toThrow('migace.database.passwordSecret.name is the Secret with the password of the database');
    });

});

const DATABASE = ['--url', 'jdbc:postgresql://postgresql:5432/bookshop?autosave=conservative', '--user', 'bookshop', '--schema', 'public'];
const RESTRICTED = { allowPrivilegeEscalation: false, readOnlyRootFilesystem: true, capabilities: { drop: ['ALL'] } };

// M7.14-AC-01
describe.skipIf(!hasHelm)('The chart of MIG-Ace, with the phase start in an init container of every pod', () => {
    test('is the default: every pod of the application has an init container with the runner and the phase start, and no Job of start', () => {
        const objects = rendered();
        const { spec } = one(objects, 'Deployment').spec.template;

        expect(spec.initContainers).toHaveLength(1);
        expect(spec.initContainers[0]).toMatchObject({
            name: 'migace-start', image: 'registry.example.org/bookshop:1.3.0', command: ['java', '-cp', '/app/lib/*', 'org.openbrod.migace.Main'],
            args: [...DATABASE, '--phase', 'start', '--install', '--packed'],
            env: [{ name: 'MIGACE_PASSWORD', valueFrom: { secretKeyRef: { name: 'bookshop-database', key: 'password' } } }],
            securityContext: RESTRICTED, volumeMounts: [{ name: 'tmp', mountPath: '/tmp' }],
        });
        expect(named(objects, 'Job')).toEqual([]);
        expect(named(objects, 'CronJob').map(job => job.metadata.name)).toEqual(['bookshop-migace-finish']);
    });

    // M7.14-AC-08: the check of the setup runs in a pod of the application, which asks the cluster with the account of the chart
    test('is the way of a chart that does not name one', () => {
        const objects = rendered({ 'migace.start': null });

        expect(one(objects, 'Deployment').spec.template.spec.initContainers.map((container: { name: string }) => container.name)).toEqual(['migace-start']);
        expect(objects.filter(object => object.kind === 'Job')).toEqual([]);
    });

    test('lets the pod of the application ask the cluster: it runs with the service account of the chart, and the init container gets the switches of the phase start', () => {
        const objects = rendered({ 'migace.strictSetup': true, 'migace.namespaces': ['reports'] });
        const { spec } = one(objects, 'Deployment').spec.template;

        expect(spec.serviceAccountName).toBe('bookshop-migace');
        expect(one(objects, 'ServiceAccount').metadata.name).toBe('bookshop-migace');
        expect(spec.initContainers[0].args).toEqual([...DATABASE, '--phase', 'start', '--namespaces', 'reports', '--strict-setup', '--install', '--packed']);
    });

    // M7.17-AC-02: the workload exists when its init container runs, so the strict check passes on a first install too
    test('keeps the strict check of the setup on helm install: the init container runs in a pod of the workload', () => {
        const args = (upgrade: boolean) => one(rendered({ 'migace.strictSetup': true }, 'bookshop', 'shop', { upgrade }), 'Deployment').spec.template.spec.initContainers[0].args as string[];

        expect(args(false)).toContain('--strict-setup');
        expect(args(true)).toContain('--strict-setup');
    });

    // M7.17-AC-03
    test('has the service account, the role and the role binding as ordinary objects of the release, which helm uninstall removes', () => {
        const objects = rendered({ 'migace.namespaces': ['reports'] });
        const rights = [...named(objects, 'ServiceAccount'), ...named(objects, 'Role'), ...named(objects, 'RoleBinding')];

        expect(rights.map(object => `${object.kind} ${object.metadata.namespace}/${object.metadata.name}`)).toEqual([
            'ServiceAccount shop/bookshop-migace', 'Role shop/bookshop-migace', 'Role reports/bookshop-migace', 'RoleBinding shop/bookshop-migace', 'RoleBinding reports/bookshop-migace',
        ]);
        expect(rights.map(object => object.metadata.annotations)).toEqual([undefined, undefined, undefined, undefined, undefined]);
        // The Job of the phase finish runs with them.
        expect(one(objects, 'CronJob').spec.jobTemplate.spec.template.spec.serviceAccountName).toBe('bookshop-migace');
    });

    // M7.14-AC-01
    test('gives the application an access of its own, which can be a user with fewer rights than the one that migrates', () => {
        const objects = rendered({ 'database.user': 'bookshop_app', 'database.passwordSecret': { name: 'bookshop-app', key: 'password' } });
        const { spec } = one(objects, 'Deployment').spec.template;
        const env = Object.fromEntries(spec.containers[0].env.map((each: KubernetesObject) => [each.name, each.value ?? each.valueFrom]));

        expect(env.BOOKSHOP_DB_USER).toBe('bookshop_app');
        expect(env.BOOKSHOP_DB_PASSWORD).toEqual({ secretKeyRef: { name: 'bookshop-app', key: 'password' } });
        expect(spec.initContainers[0].args.slice(2, 4)).toEqual(['--user', 'bookshop']);
        expect(spec.initContainers[0].env[0].valueFrom.secretKeyRef.name).toBe('bookshop-database');
    });

    // M7.14-AC-01
    test('without rolling upgrades the init container runs the whole script, and there is no phase finish', () => {
        const objects = rendered({ 'migace.rolling': false });

        expect(one(objects, 'Deployment').spec.template.spec.initContainers[0].args).toEqual([...DATABASE, '--install', '--packed']);
        expect(named(objects, 'CronJob')).toEqual([]);
    });

    // M7.14-AC-12
    test('allows the install into an empty database on helm install and not on helm upgrade, and a value forces either', () => {
        const args = (values: Record<string, unknown>, upgrade: boolean) => one(rendered(values, 'bookshop', 'shop', { upgrade }), 'Deployment').spec.template.spec.initContainers[0].args as string[];

        expect(args({}, false)).toContain('--install');
        expect(args({}, true)).not.toContain('--install');
        expect(args({ 'migace.install': 'always' }, true)).toContain('--install');
        expect(args({ 'migace.install': 'never' }, false)).not.toContain('--install');
        expect(() => rendered({ 'migace.install': 'perhaps' })).toThrow('migace.install is auto, always or never');
        // The Job of start gets the same, and the phase finish never installs.
        const job = (upgrade: boolean) => rendered({ 'migace.start': 'job' }, 'bookshop', 'shop', { upgrade });
        expect(argsOf(one(job(false), 'Job'))).toContain('--install');
        expect(argsOf(one(job(true), 'Job'))).not.toContain('--install');
        expect(argsOf(one(job(false), 'CronJob'))).not.toContain('--install');
    });
});

// M7.14-AC-02
describe.skipIf(!hasHelm)('The chart of MIG-Ace, with the phase start run by hand', () => {
    const MANUAL = { 'migace.start': 'manual', 'migace.wait': { user: 'bookshop_reader', passwordSecret: { name: 'bookshop-reader', key: 'password' } } };

    test('gives every pod of the application an init container that only waits: the check, again and again, with an access that reads the meta table', () => {
        const { spec } = one(rendered(MANUAL), 'Deployment').spec.template;

        expect(spec.initContainers).toHaveLength(1);
        expect(spec.initContainers[0]).toMatchObject({
            name: 'migace-wait', image: 'registry.example.org/bookshop:1.3.0',
            args: ['--url', 'jdbc:postgresql://postgresql:5432/bookshop?autosave=conservative', '--user', 'bookshop_reader', '--schema', 'public', '--wait', '--packed'],
            env: [{ name: 'MIGACE_PASSWORD', valueFrom: { secretKeyRef: { name: 'bookshop-reader', key: 'password' } } }],
            securityContext: RESTRICTED,
        });
        expect(spec.serviceAccountName).toBeUndefined();
    });

    // M7.17-AC-03
    test('has the service account, the role and the role binding as ordinary objects of the release', () => {
        const objects = rendered(MANUAL);

        for (const kind of ['ServiceAccount', 'Role', 'RoleBinding']) {
            expect(one(objects, kind, 'bookshop-migace').metadata.annotations).toBeUndefined();
        }
    });

    test('has no object with an access that may change the schema: no Job, no CronJob, and no word of the Secret of the user that migrates', () => {
        const objects = rendered({ ...MANUAL, 'database.user': 'bookshop_app', 'database.passwordSecret': { name: 'bookshop-app', key: 'password' } });

        expect(named(objects, 'Job')).toEqual([]);
        expect(named(objects, 'CronJob')).toEqual([]);
        expect(JSON.stringify(objects)).not.toContain('bookshop-database');
        expect(JSON.stringify(objects)).not.toMatch(/"--user","bookshop"[,\]]/);
    });

    test('takes a time limit for the wait, and has none by default', () => {
        const args = (values: Record<string, unknown>) => one(rendered({ ...MANUAL, ...values }), 'Deployment').spec.template.spec.initContainers[0].args as string[];

        expect(args({})).not.toContain('--wait-timeout');
        expect(args({ 'migace.wait.timeout': 600 }).slice(-4)).toEqual(['--wait', '--wait-timeout', '600', '--packed']);
    });

    test('says which value is missing, and refuses a way that is none', () => {
        expect(() => rendered({ 'migace.start': 'manual' })).toThrow('migace.wait.user is the user with which a pod waits for the migration: one that may read the meta table and nothing else');
        expect(() => rendered({ 'migace.start': 'later' })).toThrow('migace.start is init-container, manual or job');
    });
});

// M7.14-AC-14
describe.skipIf(!hasHelm)('The two ready sets of values of the example', () => {
    const withSet = (name: string) => rendered({}, 'bookshop', 'shop', { values: [path.join(EXAMPLE, name)] });

    test('values-automated.yaml: the init container migrates, finish is one command, and the cluster has its veto', () => {
        const objects = withSet('values-automated.yaml');

        expect(one(objects, 'Deployment').spec.template.spec.initContainers[0].name).toBe('migace-start');
        expect(argsOf(one(objects, 'CronJob', 'bookshop-migace-finish'))).not.toContain('--no-cluster-check');
        expect(named(objects, 'Job')).toEqual([]);
    });

    test('values-manual.yaml: no container may change the schema, the pods wait, and a host runs start and finish', () => {
        const objects = withSet('values-manual.yaml');

        expect(one(objects, 'Deployment').spec.template.spec.initContainers[0].name).toBe('migace-wait');
        expect(named(objects, 'Job')).toEqual([]);
        expect(named(objects, 'CronJob')).toEqual([]);
    });
});

// M7.22-AC-08
describe.skipIf(!hasHelm)('The connection of the migration, beside that of the application', () => {
    const POOLER = 'jdbc:postgresql://pgbouncer:6432/bookshop?autosave=conservative';
    const PRIMARY = 'jdbc:postgresql://postgresql-rw:5432/bookshop';
    const addressOfTheApplication = (objects: KubernetesObject[]) => one(objects, 'Deployment').spec.template.spec.containers[0].env.find((each: KubernetesObject) => each.name === 'BOOKSHOP_DB_URL').value;
    const urlOf = (args: string[]) => args[args.indexOf('--url') + 1];

    test.each([
        ['init-container', {}],
        ['job', {}],
        ['manual', { 'migace.wait': { user: 'bookshop_reader', passwordSecret: { name: 'bookshop-reader' } } }],
    ])('with start: %s, the application takes its own address, and what migrates or waits takes the address of the migration', (way, more) => {
        const objects = rendered({ 'migace.start': way, 'database.url': POOLER, 'migace.database.url': PRIMARY, ...more });
        const pod = one(objects, 'Deployment').spec.template.spec;

        expect(addressOfTheApplication(objects)).toBe(POOLER);
        if (way === 'job') {
            expect(urlOf(argsOf(one(objects, 'Job', 'bookshop-migace-start')))).toBe(PRIMARY);
        } else {
            expect(urlOf(pod.initContainers[0].args)).toBe(PRIMARY);
        }
        if (way !== 'manual') {
            expect(urlOf(argsOf(one(objects, 'CronJob', 'bookshop-migace-finish')))).toBe(PRIMARY);
        }
    });

    test('values-pooler.yaml: the application is behind a pooler, and its init container and the phase finish connect to the primary; no password is a value', () => {
        const objects = rendered({}, 'bookshop', 'shop', { values: [path.join(EXAMPLE, 'values-pooler.yaml')] });
        const pod = one(objects, 'Deployment').spec.template.spec;

        expect(addressOfTheApplication(objects)).toBe('jdbc:postgresql://pgbouncer:6432/bookshop?autosave=conservative');
        expect(urlOf(pod.initContainers[0].args)).toBe('jdbc:postgresql://postgresql-rw:5432/bookshop');
        expect(urlOf(argsOf(one(objects, 'CronJob', 'bookshop-migace-finish')))).toBe('jdbc:postgresql://postgresql-rw:5432/bookshop');
        expect(pod.initContainers[0].env[0].valueFrom.secretKeyRef).toEqual({ name: 'bookshop-database', key: 'password' });
        expect(fs.readFileSync(path.join(EXAMPLE, 'values-pooler.yaml'), 'utf8')).not.toMatch(/^\s*password:/m);
    });

    // M7.30-AC-05
    describe('with the value database.pooler, which says that the application connects through a pooler', () => {
        const POOLER = 'jdbc:postgresql://pgbouncer:6432/bookshop?autosave=conservative';
        const behindAPooler = (values: Record<string, unknown> = {}) => rendered({ 'database.pooler': true, 'database.url': POOLER, 'migace.database.url': 'jdbc:postgresql://postgresql-rw:5432/bookshop', ...values });
        const REFUSAL = 'database.pooler says that the application connects through a pooler, and migace.database.url leads to the same address';

        test('values-pooler.yaml sets it, and the example without other values does not', () => {
            expect(fs.readFileSync(path.join(EXAMPLE, 'values-pooler.yaml'), 'utf8')).toMatch(/^database:\n( {2}.*\n)* {2}pooler: true\n/m);
            expect(fs.readFileSync(path.join(EXAMPLE, 'values.yaml'), 'utf8')).not.toMatch(/^ {2}pooler:/m);
        });

        test('renders when the migration has an address of its own', () => {
            const pod = one(behindAPooler(), 'Deployment').spec.template.spec;

            expect(urlOf(pod.initContainers[0].args)).toBe('jdbc:postgresql://postgresql-rw:5432/bookshop');
        });

        test('refuses a migration at the address of the application, and says why and what to set', () => {
            expect(() => behindAPooler({ 'migace.database.url': POOLER })).toThrow(`${REFUSAL} (pgbouncer:6432). A migration does not go through a pooler: it needs one session of its own on the server. Set migace.database.url to the address of PostgreSQL itself.`);
        });

        test('refuses the same server and port with another database or other parameters behind it', () => {
            expect(() => behindAPooler({ 'migace.database.url': 'jdbc:postgresql://pgbouncer:6432/bookshop' })).toThrow(REFUSAL);
            expect(() => behindAPooler({ 'migace.database.url': 'jdbc:postgresql://PgBouncer:6432/bookshop?ssl=true' })).toThrow(REFUSAL);
        });

        test('reads an address without a port as the port 5432', () => {
            expect(() => behindAPooler({ 'database.url': 'jdbc:postgresql://pooler/bookshop', 'migace.database.url': 'jdbc:postgresql://pooler:5432/bookshop' })).toThrow(`${REFUSAL} (pooler:5432)`);
            expect(() => behindAPooler({ 'database.url': 'jdbc:postgresql://pooler:6432/bookshop', 'migace.database.url': 'jdbc:postgresql://pooler/bookshop' })).not.toThrow();
        });

        test('refuses in the way with a Job too, where the Job and the phase finish would go through the pooler', () => {
            expect(() => behindAPooler({ 'migace.start': 'job', 'migace.database.url': POOLER })).toThrow(REFUSAL);
        });

        test('refuses nothing in the manual way, where no object of the chart migrates and a pod only waits with the start check', () => {
            const values = { 'migace.start': 'manual', 'migace.database.url': POOLER, 'migace.wait': { user: 'bookshop_reader', passwordSecret: { name: 'bookshop-reader', key: 'password' } } };

            expect(urlOf(one(behindAPooler(values), 'Deployment').spec.template.spec.initContainers[0].args)).toBe(POOLER);
        });

        test('says which value is missing when the chart cannot compare', () => {
            expect(() => behindAPooler({ 'database.url': null })).toThrow('database.url is the address of the application, which database.pooler says leads through a pooler: the chart holds migace.database.url against it');
            expect(() => behindAPooler({ 'migace.database.url': null })).toThrow('migace.database.url is the JDBC address of the database');
        });

        test('refuses nothing without the value: one server for both is the example', () => {
            expect(() => rendered({ 'database.pooler': false })).not.toThrow();
        });
    });

    test('the example without other values has one server and no pooler: both addresses are that server', () => {
        const objects = rendered();

        expect(addressOfTheApplication(objects)).toBe('jdbc:postgresql://postgresql:5432/bookshop?autosave=conservative');
        expect(urlOf(one(objects, 'Deployment').spec.template.spec.initContainers[0].args)).toBe('jdbc:postgresql://postgresql:5432/bookshop?autosave=conservative');
    });
});

describe.skipIf(!hasHelm)('The plain YAML of the example', () => {
    // M7.10-AC-09
    test('is there as plain YAML too: the files of clients/kubernetes/plain/ are its rendering, without what only Helm reads', () => {
        const files = plainFiles();

        expect(Object.keys(files)).toEqual(['rbac.yaml', 'finish-cronjob.yaml', 'deployment.yaml']);
        for (const [file, text] of Object.entries(files)) {
            expect(fs.readFileSync(path.join(PLAIN, file), 'utf8'), `${file}: run "node tools/kubernetes/render.mjs"`).toBe(text);
            expect(text).not.toContain('helm.sh/');
        }
        expect(fs.readdirSync(PLAIN).sort()).toEqual(Object.keys(files).sort());
    });
});
