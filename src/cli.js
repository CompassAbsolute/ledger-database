#!/usr/bin/env node
import { Ledger, LedgerError } from './ledger.js';

const USAGE = `Usage:
  ledger <file> post <id> <account>:<cents> <account>:<cents> [...] [--memo "text"]
  ledger <file> balance <account>
  ledger <file> history <account>
  ledger <file> accounts
  ledger <file> verify [saved-head]`;

const [file, cmd, ...args] = process.argv.slice(2);
if (!file || !cmd || (['balance', 'history'].includes(cmd) && !args[0])) { console.error(USAGE); process.exit(2); }

let ledger;
try {
  ledger = Ledger.open(file);
  if (cmd === 'post') {
    const memoAt = args.indexOf('--memo');
    const memo = memoAt === -1 ? undefined : args[memoAt + 1];
    const [id, ...parts] = memoAt === -1 ? args : args.slice(0, memoAt);
    const entries = parts.map((p) => {
      const at = p.lastIndexOf(':');
      return { account: p.slice(0, at), amount: Number(p.slice(at + 1)) };
    });
    console.log(ledger.post({ id, entries, memo }) ? `posted ${id}` : `${id} already posted, nothing changed`);
  } else if (cmd === 'balance') {
    console.log(ledger.balance(args[0]));
  } else if (cmd === 'history') {
    for (const h of ledger.history(args[0])) console.log(`${h.id}\t${h.amount}\t${h.memo ?? ''}`);
  } else if (cmd === 'accounts') {
    for (const [a, b] of Object.entries(ledger.accounts())) console.log(`${a}\t${b}`);
  } else if (cmd === 'verify') {
    if (args[0] && !ledger.contains(args[0])) {
      throw new LedgerError(`saved head ${args[0]} is not in this ledger: records were rewritten or removed`);
    }
    console.log(`ok: ${ledger.size} transactions, chain head ${ledger.head}`);
  } else {
    console.error(USAGE); process.exitCode = 2;
  }
} catch (err) {
  if (!(err instanceof LedgerError)) throw err;
  console.error(`error: ${err.message}`);
  process.exitCode = 1;
} finally {
  ledger?.close();
}
