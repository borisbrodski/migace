import { defineConfig, mergeConfig } from 'vitest/config';
import fast from './vitest.config.js';

/**
 * Both stages, for a command that names its test files: a series of deliberate breaks runs the tests that notice a
 * break, and some of them are of the fast stage and some of the slow one. Nobody runs this without naming files.
 */
export default mergeConfig({ ...fast, test: { ...fast.test, include: [], exclude: [] } }, defineConfig({
    test: { include: ['test/**/*.test.ts'], exclude: ['test/llm-real/**'] },
}));
