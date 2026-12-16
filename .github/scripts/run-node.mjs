import { spawnSync } from 'node:child_process';
import { reporterArgs } from './node-results.mjs';

const files = process.argv.slice(2);
if (!files.length) throw Error('Specify at least one test path');
const result = spawnSync(process.execPath, ['--test', ...reporterArgs(), ...files], { stdio: 'inherit' });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
