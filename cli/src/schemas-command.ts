import type { DatabaseProvider } from '@openbrod/migace-core';
import { type Command, EXIT, type Invocation } from './command.js';
import { PROJECT_OPTIONS, projectOf } from './project.js';
import { SCHEMAS_FOLDER, schemaProblems, writeSchemas } from './schemas.js';
import { version } from './version.js';

/**
 * `mig schemas`: the JSON Schema of every YAML and JSON file of MIG-Ace, as files of the project, so that an editor
 * validates and completes these files without a network and without the language server.
 */
export function schemasCommand(databases: DatabaseProvider): Command {
    return {
        name: 'schemas',
        summary: `Writes the JSON Schemas of the files of MIG-Ace into ${SCHEMAS_FOLDER}/.`,
        usage: 'mig schemas [options]',
        options: [
            { name: 'check', description: 'Writes nothing: ends with exit code 1 when a schema is missing or not as this version writes it.' },
            ...PROJECT_OPTIONS,
        ],
        async run(invocation: Invocation) {
            const { stdout, stderr } = invocation.environment;
            const { folder } = (await projectOf(invocation, databases, {}, 'quiet')).settings;
            const upToDate = `The schemas in ${SCHEMAS_FOLDER}/ are up to date.\n`;
            if (invocation.options.has('check')) {
                const problems = schemaProblems(folder, version());
                if (problems.length > 0) {
                    stderr.write([
                        ...problems.map(({ file, problem }) => `${SCHEMAS_FOLDER}/${file}: ${problem === 'missing' ? 'missing' : 'not as this version of MIG-Ace writes it'}`),
                        'Write them again: mig schemas', '',
                    ].join('\n'));
                    return EXIT.problem;
                }
                stdout.write(upToDate);
                return EXIT.done;
            }
            const written = writeSchemas(folder, version());
            stdout.write(written.length === 0 ? upToDate : written.map(file => `wrote ${SCHEMAS_FOLDER}/${file}\n`).join(''));
            return EXIT.done;
        },
    };
}
