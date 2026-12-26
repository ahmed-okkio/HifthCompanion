// postinstall: a fresh git worktree has no .env.local (it is gitignored), so take the main checkout's.
import { execSync } from 'node:child_process';
import { copyFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

if (!existsSync('.env.local')) {
  try {
    const gitDir = execSync('git rev-parse --git-common-dir', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    const src = resolve(dirname(resolve(gitDir)), '.env.local');
    if (existsSync(src)) copyFileSync(src, '.env.local');
  } catch {} // no git (e.g. a deploy upload): nothing to copy
}
