// Append-only, double-entry ledger stored in one file.
// Each line is "<hash> <json>\n". hash = sha256(previous hash + json), so any edit
// to an old record breaks every hash after it.
import fs from 'node:fs';
import { createHash } from 'node:crypto';

const GENESIS = '0'.repeat(64);
const ACCOUNT = /^[a-z0-9][a-z0-9:_-]{0,63}$/;
const ID = /^[A-Za-z0-9_-]{1,64}$/;

export class LedgerError extends Error {}

const sha = (prev, json) => createHash('sha256').update(prev).update(json).digest('hex');

function validate(tx) {
  if (!tx || typeof tx !== 'object') throw new LedgerError('transaction must be an object');
  if (!ID.test(tx.id ?? '')) throw new LedgerError('id must be 1-64 letters, digits, _ or -');
  if (!Array.isArray(tx.entries) || tx.entries.length < 2) throw new LedgerError('need at least 2 entries');
  let sum = 0;
  for (const e of tx.entries) {
    if (!ACCOUNT.test(e?.account ?? '')) throw new LedgerError(`bad account name: ${e?.account}`);
    // Amounts are whole minor units (cents) so no floating-point rounding ever happens.
    if (!Number.isSafeInteger(e.amount) || e.amount === 0) throw new LedgerError(`amount must be a non-zero whole number of cents: ${e.amount}`);
    sum += e.amount;
  }
  if (sum !== 0) throw new LedgerError(`entries must sum to 0, got ${sum}`);
  if (tx.memo !== undefined && (typeof tx.memo !== 'string' || tx.memo.length > 500)) throw new LedgerError('memo must be a string up to 500 characters');
}

// Same content regardless of key order, so a retried request matches the original.
const canonical = (tx) => JSON.stringify({
  id: tx.id,
  entries: tx.entries.map((e) => ({ account: e.account, amount: e.amount })),
  ...(tx.memo !== undefined && { memo: tx.memo }),
});

function lock(file) {
  const lockFile = `${file}.lock`;
  try {
    fs.writeFileSync(lockFile, String(process.pid), { flag: 'wx' });
  } catch (err) {
    if (err.code !== 'EEXIST') throw err;
    const pid = Number(fs.readFileSync(lockFile, 'utf8'));
    let alive = true;
    try { process.kill(pid, 0); } catch (e) { alive = e.code === 'EPERM'; }
    if (alive) throw new LedgerError(`ledger is open in process ${pid}`);
    fs.writeFileSync(lockFile, String(process.pid)); // previous owner crashed
  }
  return lockFile;
}

export class Ledger {
  #fd; #lockFile; #head = GENESIS; #txs = new Map(); #balances = new Map(); #history = new Map();

  static open(file) { return new Ledger(file); }

  constructor(file) {
    this.#lockFile = lock(file);
    try {
      this.#fd = fs.openSync(file, fs.existsSync(file) ? 'r+' : 'w+');
      this.#recover();
    } catch (err) {
      if (this.#fd !== undefined) fs.closeSync(this.#fd);
      fs.rmSync(this.#lockFile, { force: true });
      throw err;
    }
  }

  #recover() {
    const data = fs.readFileSync(this.#fd, 'utf8');
    let offset = 0;
    while (offset < data.length) {
      const nl = data.indexOf('\n', offset);
      const line = nl === -1 ? data.slice(offset) : data.slice(offset, nl);
      const hash = line.slice(0, 64);
      const json = line.slice(65);
      let tx;
      try { tx = nl !== -1 && line[64] === ' ' && sha(this.#head, json) === hash && JSON.parse(json); } catch { tx = null; }
      if (!tx) {
        // A torn last line is a write that crashed before it was acknowledged: drop it.
        // Anything bad before the end is corruption or tampering: refuse to guess.
        if (nl === -1 || nl === data.length - 1) { fs.ftruncateSync(this.#fd, Buffer.byteLength(data.slice(0, offset))); break; }
        throw new LedgerError(`record ${this.#txs.size + 1} is corrupt or was altered`);
      }
      this.#apply(tx, hash);
      offset = nl + 1;
    }
  }

  #apply(tx, hash) {
    this.#head = hash;
    this.#txs.set(tx.id, JSON.stringify(tx));
    for (const { account, amount } of tx.entries) {
      this.#balances.set(account, (this.#balances.get(account) ?? 0) + amount);
      if (!this.#history.has(account)) this.#history.set(account, []);
      this.#history.get(account).push({ id: tx.id, amount, memo: tx.memo });
    }
  }

  // Returns true if written, false if this exact transaction was already posted (safe retry).
  post(tx) {
    if (this.#fd === undefined) throw new LedgerError('ledger is closed');
    validate(tx);
    const json = canonical(tx);
    const existing = this.#txs.get(tx.id);
    if (existing !== undefined) {
      if (existing === json) return false;
      throw new LedgerError(`id ${tx.id} was already used for a different transaction`);
    }
    const hash = sha(this.#head, json);
    fs.writeSync(this.#fd, `${hash} ${json}\n`, fs.fstatSync(this.#fd).size);
    fs.fsyncSync(this.#fd); // on disk before we say yes
    this.#apply(JSON.parse(json), hash);
    return true;
  }

  balance(account) { return this.#balances.get(account) ?? 0; }
  history(account) { return [...(this.#history.get(account) ?? [])]; }
  accounts() { return Object.fromEntries([...this.#balances].sort(([a], [b]) => a.localeCompare(b))); }
  get head() { return this.#head; }
  get size() { return this.#txs.size; }

  close() {
    if (this.#fd === undefined) return;
    fs.closeSync(this.#fd);
    this.#fd = undefined;
    fs.rmSync(this.#lockFile, { force: true });
  }
}
