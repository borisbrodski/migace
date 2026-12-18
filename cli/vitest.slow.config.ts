import { defineConfig, mergeConfig } from 'vitest/config';
import fast from './vitest.config.js';

/**
 * The slow stage, "npm run test:slow": the round trips of mig make, and the tests that run whole commands on the
 * bookshop many times. They run before every push, and after a change of what mig make is built on.
 */
export default mergeConfig({ ...fast, test: { ...fast.test, include: [], exclude: [] } }, defineConfig({
    test: { include: ['test/**/*.slow.test.ts'] },
}));
