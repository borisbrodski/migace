import type { DatabaseProvider } from '@openbrod/migace-core';
import { type Command, EXIT, type Invocation } from './command.js';
import { PROJECT_OPTIONS, projectOf } from './project.js';
import { shownValue } from './settings.js';

/** `mig config`: every setting in use, its value and where it comes from, and the PostgreSQL in which the tool works. */
export function configCommand(databases: DatabaseProvider): Command {
    return {
        name: 'config',
        summary: 'Shows the settings in use and where each comes from.',
        usage: 'mig config',
        options: PROJECT_OPTIONS,
        async run(invocation: Invocation) {
            const project = await projectOf(invocation, databases);
            const rows = project.settings.all.map(setting => [setting.name, shownValue(setting), setting.source]);
            const widths = [0, 1].map(column => Math.max(...rows.map(row => row[column].length)));
            invocation.environment.stdout.write([
                ...rows.map(row => `${row[0].padEnd(widths[0])}  ${row[1].padEnd(widths[1])}  ${row[2]}`),
                '',
                `MIG-Ace proves on ${project.engine.text}.`,
                '',
            ].join('\n'));
            return EXIT.done;
        },
    };
}
