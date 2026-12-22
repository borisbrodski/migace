import * as fs from 'node:fs';
import * as path from 'node:path';
import { firstState, gradle, sampleCopy } from './support.js';

const SAMPLE = 'spring-boot-bookshop';
export const PROJECT = 'src/main/migace';
const SETTINGS = 'name: bookshop\nha:\n  enabled: true\n';

const failed = (what: string, output: string): never => {
    throw new Error(`${what} failed:\n${output}`);
};

/**
 * The sample as a project with rolling upgrades, in its two states. The sample itself has none; a copy gets them:
 * a name for its setup, `ha.enabled`, its release 1.0.0 written again as a relevant one, and that release as the
 * HA baseline. Each state is built once, with the proof of the build.
 */
export const built: { first?: string, second?: string, proof?: string } = {};

export function first(): string {
    built.first ??= (() => {
        const folder = sampleCopy(SAMPLE, copy => {
            firstState(SAMPLE)(copy);
            fs.writeFileSync(path.join(copy, PROJECT, 'migace.yaml'), SETTINGS);
            // The release file of the sample holds the fingerprint of a script without phases. The release is written again.
            fs.rmSync(path.join(copy, PROJECT, 'releases/1.0.0.yaml'));
        });
        // On Windows the wrapper of Gradle is started by a shell, where an argument with a space needs quotes.
        const released = gradle(folder, 'migRelease', process.platform === 'win32' ? '--args="1.0.0 --ha-relevant"' : '--args=1.0.0 --ha-relevant');
        if (released.code !== 0) {
            failed('The release of the first state', released.output);
        }
        fs.writeFileSync(path.join(folder, PROJECT, 'migace.yaml'), `${SETTINGS}  baseline: 1.0.0\n`);
        const { code, output } = gradle(folder, 'build');
        return code === 0 ? folder : failed('The build of the first state', output);
    })();
    return built.first;
}

export function second(): string {
    built.second ??= (() => {
        const folder = sampleCopy(SAMPLE, copy => {
            for (const file of ['migace.yaml', 'releases/1.0.0.yaml']) {
                fs.copyFileSync(path.join(first(), PROJECT, file), path.join(copy, PROJECT, file));
            }
        });
        const { code, output } = gradle(folder, 'build');
        built.proof = output;
        return code === 0 ? folder : failed('The build of the second state', output);
    })();
    return built.second;
}

/** The fingerprint file that a build packed into its JAR. */
export function packed(folder: string): { fingerprint: string, name?: string, compatible?: string[] } {
    return JSON.parse(fs.readFileSync(path.join(folder, 'build/resources/main/META-INF/migace/migration-script-pg.json'), 'utf8')) as ReturnType<typeof packed>;
}
