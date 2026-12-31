// Conformance check for the R1-web-app README schema: stamp, headings, order.
import { readFileSync } from 'node:fs';

const want = [
  '# Quiet Until Late', '## Demo', '## What it does', '## Quickstart', '## Built at BNB Privacy Hackathon',
  '## How it works', '## Tech stack', '## Run locally', '## Contract addresses', '## Roadmap', '## License',
];
const lines = readFileSync(new URL('../README.md', import.meta.url), 'utf8').split('\n');
let fenced = false;
const got = [];
for (const line of lines) {
  if (line.startsWith('```')) fenced = !fenced;
  else if (!fenced && /^#{1,2} /.test(line)) got.push(line.trimEnd());
}
const ok = lines[0] === '<!-- readme-schema: R1-web-app v1 -->' && JSON.stringify(got) === JSON.stringify(want);
console.log(ok ? 'PASS' : `FAIL ${JSON.stringify(got)}`);
process.exit(ok ? 0 : 1);
