// What would be published: no secrets, and none of the internal notes.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const listed = execFileSync('sh', ['-c', 'git archive --worktree-attributes HEAD | tar -t'], { encoding: 'utf8' })
  .split('\n')
  .filter((path) => path && !path.endsWith('/'));
const banned = listed.filter(
  (path) => /(^|\/)\.env(\..+)?$/.test(path) && !path.endsWith('.env.example'),
);
assert.deepEqual(banned, [], 'env files in the export');
const internal = listed.filter((path) => /^docs\//.test(path));
assert.deepEqual(internal, [], 'internal notes in the export');
const secret = /(PK|PRIVATE_KEY|MNEMONIC)[ \t]*=[ \t]*['"]?(0x)?[0-9a-fA-F]{64}/;
const leaks = listed.filter((path) => secret.test(readFileSync(path, 'utf8')));
assert.deepEqual(leaks, [], 'a private key is committed');
assert.ok(listed.includes('README.md') && listed.includes('LICENSE'));
console.log(`EXPORT PASS ${listed.length} files`);
