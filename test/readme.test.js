// The README walkthrough is what a newcomer runs first. Run it exactly as written,
// so a CLI change that breaks the instructions fails here instead of for them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8').replace(/\r\n/g, '\n');

// shortcut: handles only plain words and "double quoted" args, which is all the README uses.
const args = (line) => [...line.matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2]);

test('README "Try it" walkthrough runs as written', () => {
  const block = readme.match(/\*\*4\. Try it\.\*\*[\s\S]*?```sh\n([\s\S]*?)```/);
  assert.ok(block, 'README lost its "**4. Try it.**" sh block');
  const lines = block[1].split('\n').map((l) => l.replace(/\s+#.*$/, '').trim()).filter(Boolean);
  assert.ok(lines.length >= 3);
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'readme-'));
  const out = lines.map((line) => {
    const [node, script, ...rest] = args(line);
    assert.equal(`${node} ${script}`, 'node src/cli.js', `walkthrough line must use node src/cli.js: ${line}`);
    return execFileSync(process.execPath, [path.join(root, script), ...rest], { cwd, encoding: 'utf8' });
  }).join('');
  assert.match(out, /already posted/, 'the walkthrough should show a retry being skipped');
  assert.match(out, /^ok: /m, 'the walkthrough should end with a passing verify');
});

test('README states no hard-coded test count', () => {
  assert.doesNotMatch(readme, /\d+ tests/, 'write "all tests should pass" instead; a count goes stale');
});
