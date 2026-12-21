import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Ledger, LedgerError, MAX_AMOUNT } from '../src/ledger.js';

const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ledger-')), 'book.log');
const pay = (id, amount = 500) => ({ id, entries: [{ account: 'cash', amount: -amount }, { account: 'guest:42', amount }] });

test('posts balanced transactions and keeps them after reopening', () => {
  const file = tmp();
  let l = Ledger.open(file);
  assert.equal(l.post(pay('t1')), true);
  assert.equal(l.post(pay('t2', 250)), true);
  l.close();
  l = Ledger.open(file);
  assert.equal(l.balance('guest:42'), 750);
  assert.equal(l.balance('cash'), -750);
  assert.deepEqual(l.history('guest:42').map((h) => h.id), ['t1', 't2']);
  l.close();
});

test('rejects bad input without writing anything', () => {
  const file = tmp();
  const l = Ledger.open(file);
  const bad = [
    { id: 'u', entries: [{ account: 'a', amount: 5 }, { account: 'b', amount: -4 }] }, // unbalanced
    { id: 'f', entries: [{ account: 'a', amount: 0.1 }, { account: 'b', amount: -0.1 }] }, // fractions
    { id: 'o', entries: [{ account: 'a', amount: 5 }] }, // one side
    { id: 'bad id!', entries: pay('x').entries },
    { id: 'n', entries: [{ account: 'A B', amount: 5 }, { account: 'b', amount: -5 }] },
  ];
  for (const tx of bad) assert.throws(() => l.post(tx), LedgerError);
  assert.equal(fs.statSync(file).size, 0);
  l.close();
});

test('a retried transaction is not applied twice; a reused id is refused', () => {
  const l = Ledger.open(tmp());
  l.post(pay('t1'));
  assert.equal(l.post({ entries: pay('t1').entries, id: 't1' }), false);
  assert.equal(l.balance('guest:42'), 500);
  assert.throws(() => l.post(pay('t1', 999)), /already used/);
  l.close();
});

test('a write torn by a crash is dropped on reopen', () => {
  const file = tmp();
  let l = Ledger.open(file);
  l.post(pay('t1'));
  l.close();
  fs.appendFileSync(file, 'abc123 {"id":"t2","entr'); // crash mid-write
  l = Ledger.open(file);
  assert.equal(l.size, 1);
  l.post(pay('t2')); // and the ledger keeps working
  l.close();
  assert.equal(Ledger.open(file).size, 2);
});

test('editing an old record is detected', () => {
  const file = tmp();
  const l = Ledger.open(file);
  l.post(pay('t1'));
  l.post(pay('t2'));
  l.close();
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('-500', '-50'));
  assert.throws(() => Ledger.open(file), /record 1 is corrupt or was altered/);
});

test('editing the newest record is reported, not silently dropped', () => {
  const file = tmp();
  const l = Ledger.open(file);
  l.post(pay('t1'));
  l.post(pay('t2'));
  l.close();
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  lines[1] = lines[1].replace('-500', '-50');
  fs.writeFileSync(file, lines.join('\n'));
  assert.throws(() => Ledger.open(file), /record 2 is corrupt or was altered/);
});

test('a failed disk write leaves no trace and can be retried once', (t) => {
  const file = tmp();
  const l = Ledger.open(file);
  l.post(pay('t1'));
  const before = fs.statSync(file).size;
  const fsync = t.mock.method(fs, 'fsyncSync', () => { throw new Error('disk full'); });
  assert.throws(() => l.post(pay('t2')), /disk full/);
  fsync.mock.restore();
  assert.equal(fs.statSync(file).size, before);
  assert.equal(l.post(pay('t2')), true);
  l.close();
  assert.equal(Ledger.open(file).balance('guest:42'), 1000);
});

test('amounts above the cap are refused', () => {
  const l = Ledger.open(tmp());
  assert.throws(() => l.post(pay('big', MAX_AMOUNT + 1)), /at most/);
  assert.equal(l.post(pay('max', MAX_AMOUNT)), true);
  l.close();
});

test('a saved chain head exposes records removed later', () => {
  const file = tmp();
  let l = Ledger.open(file);
  l.post(pay('t1'));
  l.post(pay('t2'));
  const saved = l.head;
  l.close();
  const [first] = fs.readFileSync(file, 'utf8').split('\n');
  fs.writeFileSync(file, `${first}\n`); // someone deletes the newest record
  l = Ledger.open(file);
  assert.equal(l.contains(saved), false);
  l.close();
});

test('a lock left by a crashed process is taken over', () => {
  const file = tmp();
  fs.writeFileSync(`${file}.lock`, '999999999');
  Ledger.open(file).close();
});

test('only one process can open a ledger at a time', () => {
  const file = tmp();
  const l = Ledger.open(file);
  assert.throws(() => Ledger.open(file), /is open in process/);
  l.close();
  Ledger.open(file).close();
});
