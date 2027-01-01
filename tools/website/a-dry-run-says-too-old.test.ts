import { describe, expect, test } from 'vitest';
import { docsPages } from './pages.js';

// M7.40-AC-11
describe('A database that is too old, before the upgrade', () => {
    test('the page of the host says that status and a dry run name the refusal and the release to install first, and end with an error code', () => {
        const page = docsPages().find(each => each.url === '/docs/host/database-too-old/')?.text ?? '';
        const section = page.slice(page.indexOf('\n## How to avoid it\n'));

        expect(section).toContain('Look before the evening of the upgrade: `migace-runner status` and `migace-runner migrate --dry-run` say the same refusal, with the release to install first, and change nothing.');
        expect(section).toContain('Both end with the exit code 1, so a script of yours can ask too.');
    });
});
