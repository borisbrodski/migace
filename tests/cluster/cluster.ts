import { spawn, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { temporaryFolder } from '../../tools/testing/temporary-folder.js';

const HERE = fileURLToPath(new URL('.', import.meta.url));
export const KUBERNETES = path.join(HERE, '../../clients/kubernetes');

export interface Said { code: number | null, out: string, err: string }

function run(program: string, args: string[], input?: string): Said {
    const result = spawnSync(program, args, { encoding: 'utf8', input, maxBuffer: 64 * 1024 * 1024 });
    return { code: result.status, out: result.stdout ?? '', err: result.stderr ?? '' };
}

/** A command that must work; its output. One that fails is an error with what it said. */
function must(program: string, args: string[], input?: string): string {
    const said = run(program, args, input);
    if (said.code !== 0) {
        throw new Error(`${program} ${args.join(' ')} failed:\n${said.out}${said.err}`);
    }
    return said.out;
}

/** The namespace of one run of the tests. It enforces the level "restricted" of pod security, as OpenShift does by default. */
export class Namespace {
    readonly name: string;

    /** `suffix` tells the namespaces of one run apart: several of them can be made in the same millisecond. */
    constructor(suffix = '') {
        this.name = `migace-test-${Date.now().toString(36)}${suffix}`;
    }

    create(): void {
        must('kubectl', ['create', 'namespace', this.name]);
        must('kubectl', ['label', 'namespace', this.name, 'pod-security.kubernetes.io/enforce=restricted', 'pod-security.kubernetes.io/enforce-version=latest']);
    }

    remove(): void {
        run('kubectl', ['delete', 'namespace', this.name, '--wait=false']);
    }

    kubectl(...args: string[]): string {
        return must('kubectl', ['-n', this.name, ...args]);
    }

    /** A command of kubectl that may fail, with what it said. */
    tried(...args: string[]): Said {
        return run('kubectl', ['-n', this.name, ...args]);
    }

    apply(yaml: string): void {
        must('kubectl', ['-n', this.name, 'apply', '-f', '-'], yaml);
    }

    helm(...args: string[]): Said {
        return run('helm', ['-n', this.name, ...args]);
    }

    /** The names of the pods with a label, in the order of their names. */
    pods(selector: string): string[] {
        return this.kubectl('get', 'pods', '-l', selector, '-o', 'jsonpath={range .items[*]}{.metadata.name}{"\\n"}{end}').split('\n').filter(name => name.length > 0).sort();
    }

    /**
     * Follows the logs of the pods that have a label now, until they end or `stop` is called. A pod that a rollout
     * takes away is gone with its log; what it wrote until then is kept here.
     */
    follow(selector: string): { text: () => string, stop: () => void } {
        const child = spawn('kubectl', ['-n', this.name, 'logs', '-f', '-l', selector, '--all-containers', '--prefix', '--tail=-1', '--max-log-requests=20']);
        let text = '';
        child.stdout.on('data', (data: Buffer) => { text += data.toString('utf8'); });
        return { text: () => text, stop: () => { child.kill(); } };
    }

    /** The log of every container of the pods with a label. */
    logs(selector: string): string {
        return this.tried('logs', '-l', selector, '--all-containers', '--tail=-1', '--prefix').out;
    }
}

/** Waits until a check says yes, and fails with what was last seen when the time is over. */
export async function eventually(what: string, seconds: number, check: () => boolean | string): Promise<void> {
    const until = Date.now() + seconds * 1000;
    let last: boolean | string = false;
    while (Date.now() < until) {
        last = check();
        if (last === true) {
            return;
        }
        await new Promise(resolve => setTimeout(resolve, 2000));
    }
    throw new Error(`Not within ${seconds} s: ${what}.${typeof last === 'string' ? `\n${last}` : ''}`);
}

/**
 * Builds the image of a release of the sample from its JAR and brings it into the cluster. Returns its name.
 *
 * How an image gets into a cluster depends on the cluster. MIGACE_CLUSTER_LOAD is a command that does it, with
 * {image} for the name: "kind load docker-image {image} --name migace" or "k3d image import {image} -c migace".
 * With MIGACE_CLUSTER_REGISTRY the image is pushed to that registry instead. Without either, a cluster of kind is
 * taken from the name of the current context.
 */
export function image(jar: string, tag: string): string {
    const registry = process.env.MIGACE_CLUSTER_REGISTRY;
    const name = `${registry ? `${registry.replace(/\/$/, '')}/` : ''}migace-test-bookshop:${tag}`;
    const folder = temporaryFolder('migace-image-');
    try {
        fs.copyFileSync(jar, path.join(folder, 'bookshop.jar'));
        fs.copyFileSync(path.join(HERE, 'Dockerfile'), path.join(folder, 'Dockerfile'));
        must('docker', ['build', '--quiet', '--tag', name, folder]);
    } finally {
        fs.rmSync(folder, { recursive: true, force: true });
    }
    const load = process.env.MIGACE_CLUSTER_LOAD;
    if (registry) {
        must('docker', ['push', '--quiet', name]);
    } else if (load) {
        // The command is one of a shell, as the developer wrote it: it may have quotes and a pipe.
        const loaded = spawnSync(load.split('{image}').join(name), { shell: true, encoding: 'utf8' });
        if (loaded.status !== 0) {
            throw new Error(`The command of MIGACE_CLUSTER_LOAD failed:\n${loaded.stdout}${loaded.stderr}`);
        }
    } else {
        const context = must('kubectl', ['config', 'current-context']).trim();
        if (!context.startsWith('kind-')) {
            throw new Error(`The tests do not know how to bring an image into the cluster of the context ${context}. `
                + 'Set MIGACE_CLUSTER_LOAD to a command with {image}, or MIGACE_CLUSTER_REGISTRY to a registry that the cluster reads. clients/kubernetes/README.md has examples.');
        }
        must('kind', ['load', 'docker-image', name, '--name', context.slice('kind-'.length)]);
    }
    return name;
}

/** The example chart with the library chart of the repository inside it, in a folder of its own: what "helm install" takes. */
export function chart(): string {
    const folder = path.join(temporaryFolder('migace-chart-'), 'bookshop');
    fs.cpSync(path.join(KUBERNETES, 'example/bookshop'), folder, { recursive: true });
    fs.cpSync(path.join(KUBERNETES, 'chart/migace'), path.join(folder, 'charts/migace'), { recursive: true });
    return folder;
}

/**
 * A small deployment with marks of its own, for the pods that a test puts beside the application. With the image of
 * a release it is an instance of that release; without one it is a pod that only waits.
 */
export function workload(name: string, marks: { setup?: string, fingerprint?: string }, container: { image?: string, env?: string } = {}): string {
    const application = container.image !== undefined;
    return `apiVersion: apps/v1
kind: Deployment
metadata:
  name: ${name}
spec:
  replicas: 1
  selector:
    matchLabels: { app: ${name} }
  template:
    metadata:
      labels:
        app: ${name}${marks.setup === undefined ? '' : `\n        migace.openbrod.org/setup: ${marks.setup}`}
      annotations: {${marks.fingerprint === undefined ? '' : ` migace.openbrod.org/fingerprint: "${marks.fingerprint}" `}}
    spec:
      securityContext:
        runAsNonRoot: true${application ? '' : '\n        runAsUser: 65535'}
        seccompProfile: { type: RuntimeDefault }
      containers:
        - name: main
          image: ${container.image ?? 'registry.k8s.io/pause:3.10'}
          imagePullPolicy: IfNotPresent
          securityContext:
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true
            capabilities: { drop: ["ALL"] }
${application ? `          env:
            - { name: BOOKSHOP_DB_URL, value: "jdbc:postgresql://postgresql:5432/bookshop" }
            - { name: BOOKSHOP_DB_USER, value: bookshop }
            - { name: BOOKSHOP_DATABASE, value: check }
            - name: BOOKSHOP_DB_PASSWORD
              valueFrom: { secretKeyRef: { name: bookshop-database, key: password } }
${container.env ?? ''}          readinessProbe:
            tcpSocket: { port: 8080 }
          volumeMounts:
            - { name: tmp, mountPath: /tmp }
      volumes:
        - { name: tmp, emptyDir: {} }
` : ''}`;
}

/** The two variables of the marks, as the helper of the chart writes them into a pod template. */
export const MARKS_ENV = `            - name: MIGACE_SETUP
              valueFrom: { fieldRef: { fieldPath: "metadata.labels['migace.openbrod.org/setup']" } }
            - name: MIGACE_FINGERPRINT
              valueFrom: { fieldRef: { fieldPath: "metadata.annotations['migace.openbrod.org/fingerprint']" } }
`;

/**
 * A pod that reads and writes books through the Service of the application, one request after the other, until
 * the file /tmp/stop is there. Its last line counts the answers: those of the first release, which knows no
 * language of a book, those of the second, and the errors.
 */
export const CLIENT = `apiVersion: v1
kind: Pod
metadata:
  name: client
  labels: { app: client }
spec:
  restartPolicy: Never
  securityContext:
    runAsNonRoot: true
    runAsUser: 100
    seccompProfile: { type: RuntimeDefault }
  containers:
    - name: client
      image: curlimages/curl:8.11.1
      securityContext:
        allowPrivilegeEscalation: false
        readOnlyRootFilesystem: true
        capabilities: { drop: ["ALL"] }
      command: ["sh", "-c"]
      args:
        - |
          old=0; new=0; errors=0
          while [ ! -f /tmp/stop ]; do
            written=$(curl -s -m 20 -w ' status %{http_code}' -H 'content-type: application/json' -d '{"title":"The Trial","author":"Franz Kafka","priceCents":1290,"stock":3}' http://bookshop/books)
            code=$?
            id=$(echo "$written" | sed -n 's/.*"id":\\([0-9]*\\).*/\\1/p')
            if [ -z "$id" ]; then errors=$((errors + 1)); echo "no answer to a write: curl ended with $code and got: $written"; sleep 0.2; continue; fi
            book=$(curl -s -m 20 "http://bookshop/books/$id")
            case "$book" in
              *'"language"'*) new=$((new + 1)) ;;
              *'"title":"The Trial"'*) old=$((old + 1)) ;;
              *) errors=$((errors + 1)); echo "no book $id: $book" ;;
            esac
            sleep 0.2
          done
          echo "answers: old=$old new=$new errors=$errors"
      volumeMounts:
        - { name: tmp, mountPath: /tmp }
  volumes:
    - { name: tmp, emptyDir: {} }
`;
