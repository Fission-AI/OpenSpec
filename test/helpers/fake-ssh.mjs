// Stands in for `ssh` in tests: see fake-git-host.ts.
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';

const { FAKE_SSH_ROOT, FAKE_SSH_LOG, FAKE_SSH_FAILURE } = process.env;
const args = process.argv.slice(2);
fs.appendFileSync(FAKE_SSH_LOG, `${args.join(' ')}\n`);

const failures = {
  offline: 'ssh: Could not resolve hostname git.example.com: nodename nor servname provided',
  denied: 'git@git.example.com: Permission denied (publickey).',
};
if (FAKE_SSH_FAILURE) {
  console.error(failures[FAKE_SSH_FAILURE]);
  process.exit(255);
}

const repo = /^git-upload-pack '\/?(.+)'$/.exec(args.at(-1))?.[1];
const dir = repo && path.join(FAKE_SSH_ROOT, repo);
if (!dir || !fs.existsSync(dir)) {
  console.error('ERROR: Repository not found.');
  process.exit(128);
}
const child = spawn('git', ['upload-pack', dir], { stdio: 'inherit' });
child.on('exit', (code) => process.exit(code ?? 1));
