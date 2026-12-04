#!/usr/bin/env node
// The mig command. Everything it does is in out/main.js, which `npm run build` writes.
import { main, processEnvironment } from '../out/main.js';

process.exitCode = await main(process.argv.slice(2), processEnvironment());
