import { defineConfig, mergeConfig } from 'vitest/config';
import fast from './vitest.config.js';

/**
 * The slow stage of the scenarios with the built command, "npm run test:slow": those that follow a whole manual on a
 * project, command after command. They run before every push, and in the workflow.
 */
export default mergeConfig({ ...fast, test: { ...fast.test, include: [], exclude: [] } }, defineConfig({
    test: { include: ['**/*.slow.test.ts'] },
}));
