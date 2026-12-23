// Runs every end-to-end script at the same time: `npm test`. Scripts that need
// a running app get a dev server each, so they never meet in one lobby.
// SMOKE_SLOW=1 adds the long waits (about 2½ minutes instead of 2).

import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { OwnServer } from './lib.mjs';

const DIR = dirname(fileURLToPath(import.meta.url));
const JOBS = [
  { name: 'smoke: match', script: 'smoke.mjs', port: 8801, env: { SMOKE_PARTS: 'match' } },
  { name: 'smoke: reconnect', script: 'smoke.mjs', port: 8802, env: { SMOKE_PARTS: 'reconnect' } },
  { name: 'smoke: rest', script: 'smoke.mjs', port: 8803, env: { SMOKE_PARTS: 'challenge,heartbeat,silent' } },
  { name: 'smoke: ghost', script: 'smoke.mjs', port: 8805, env: { SMOKE_PARTS: 'ghost' } },
  { name: 'snakes', script: 'snakes.mjs', port: 8804 },
  { name: 'restart', script: 'restart.mjs' },
  { name: 'sleep', script: 'sleep.mjs' },
  { name: 'limits', script: 'limits.mjs' },
];

async function runJob({ name, script, port, env = {} }) {
  const server = port ? new OwnServer(port) : null;
  let output = '';
  let ok = false;
  try {
    await server?.start();
    const child = spawn(process.execPath, [join(DIR, script)], {
      env: { ...process.env, ...env, ...(server && { BASE_URL: server.base }) },
    });
    child.stdout.on('data', (d) => (output += d));
    child.stderr.on('data', (d) => (output += d));
    ok = (await new Promise((r) => child.once('close', r))) === 0;
  } catch (err) {
    output += String(err);
  }
  await server?.cleanup(!ok);
  console.log(`\n═══ ${name}: ${ok ? 'pass' : 'FAIL'} ═══\n${output.trim()}`);
  return ok;
}

const results = await Promise.all(JOBS.map(runJob));
const failed = JOBS.filter((_, i) => !results[i]).map((j) => j.name);
console.log(failed.length ? `\nFAILED: ${failed.join(', ')}` : '\nEVERYTHING PASSES');
process.exit(failed.length ? 1 : 0);
