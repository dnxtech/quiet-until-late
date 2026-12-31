// The published site loads and carries the deployed contract address.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const url = readFileSync(new URL('../web/site-url.txt', import.meta.url), 'utf8').trim();
const { loans } = JSON.parse(readFileSync(new URL('../web/src/deployment.json', import.meta.url), 'utf8'));
const page = await fetch(url);
assert.equal(page.status, 200);
const html = await page.text();
assert.match(html, /<title>Quiet Until Late<\/title>/);
const script = /src="([^"]+\.js)"/.exec(html);
assert.ok(script, 'the page loads no script');
const bundle = await (await fetch(new URL(script[1], page.url))).text();
assert.ok(bundle.includes(loans), `the published build does not use ${loans}`);
console.log(`SITE PASS ${url}`);
