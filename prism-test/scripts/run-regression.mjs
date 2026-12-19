// Runs the full regression: the main pass, then the sign-in lockout pass
// (it locks the test account for a while, so it must be last).
// Add --ai to include the tests that send real AI messages.
import { spawnSync } from 'node:child_process';
const ai = process.argv.includes('--ai');
const run = (env) => spawnSync('npx', ['playwright', 'test'], { stdio: 'inherit', shell: true, env: { ...process.env, ...env } }).status;
const main = run(ai ? { RUN_AI: '1' } : {});
const lock = run({ RUN_LOCKOUT: '1' });
process.exit(main || lock);
