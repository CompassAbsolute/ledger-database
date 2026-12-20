# Ledger Database

A small database that records money moving between accounts, built for banks and hotels. Zero dependencies: Node 20 or newer is all you need.

- **Every transaction balances.** Money only moves; it is never created or lost. Entries must add up to zero, or nothing is written.
- **Survives a crash.** Each transaction is on disk before it is confirmed. A write cut off by a power cut is dropped cleanly on the next start.
- **Shows tampering.** Every record carries a fingerprint (a SHA-256 hash) of itself and of every record before it. Change one old number and the ledger refuses to open, naming the record.
- **Safe to retry.** Sending the same transaction twice (say, after a network timeout) applies it once.
- **No rounding errors.** Amounts are whole cents, never decimals.

## Who it is for

| | Bank | Hotel |
|---|---|---|
| Accounts | customer accounts, cash, fees | guest folios, room revenue, deposits |
| Example | transfer between two customers | charge a night to a guest's folio |
| Why it matters | auditors can prove no record was changed | a double-clicked "charge" button bills once |

### More use cases

Anything that moves a countable thing between parties fits: money, points, stock, seats or hours.

1. **Online shops:** store credit and gift cards. Refunds move value back, and nothing is spent twice.
2. **Loyalty programs:** points earned and redeemed, with balances that can't drift.
3. **Ride-share and delivery apps:** each fare split between the driver, the platform and tax.
4. **Marketplaces:** seller money held until delivery, then released.
5. **School canteen cards:** parents top up and students spend, with every deduction provable.
6. **Games:** in-game coins and purchases, so a retried request can't duplicate items.
7. **Warehouses:** stock units moved between locations, with counts that always reconcile.
8. **Co-ops and credit unions:** member shares and dues, tamper-evident for the annual meeting.
9. **Event ticketing:** seats move from available to held to sold, and are never sold twice.
10. **Coworking and rentals:** prepaid hours bought, then used up by each session.

## Setup

```sh
git clone <this repo>
cd ledger-database
npm test          # 6 tests
npm link          # optional: puts the `ledger` command on your PATH
```

## Use it from the command line

```sh
ledger book.log post r1 cash:-12000 guest:204:12000 --memo "Room 204, 1 night"
ledger book.log balance guest:204     # 12000
ledger book.log history guest:204
ledger book.log accounts
ledger book.log verify                # checks every fingerprint
```

Without `npm link`, use `node src/cli.js` in place of `ledger`.

## Use it from code

```js
import { Ledger } from './src/ledger.js';

const book = Ledger.open('book.log');
book.post({
  id: 'transfer-881',
  entries: [
    { account: 'customer:alice', amount: -5000 },
    { account: 'customer:bob', amount: 5000 },
  ],
  memo: 'Rent share',
});
book.balance('customer:bob'); // 5000
book.close();
```

`post` returns `true` when it writes and `false` when that exact transaction was already posted. It throws a `LedgerError` for anything invalid, including reusing an id for a different transaction.

## How it works

```mermaid
flowchart LR
  A[post transaction] --> B{valid and balanced?}
  B -- no --> X[LedgerError, nothing written]
  B -- yes --> C{id seen before?}
  C -- same content --> R[return false: already done]
  C -- different content --> X
  C -- new --> D[hash = sha256 of previous hash + record]
  D --> E[append line to file]
  E --> F[fsync: on disk]
  F --> G[update balances in memory]
  G --> H[return true]
```

```mermaid
flowchart TD
  O[open file] --> L[take lock file]
  L --> R[read next line]
  R --> Q{hash matches the chain?}
  Q -- yes --> P[replay into balances] --> R
  Q -- no, last line --> T[torn write from a crash: cut it off]
  Q -- no, earlier line --> E[refuse to open: corrupt or altered]
  R -- end of file --> Ready[ready]
  T --> Ready
```

The file is plain text, one transaction per line: `<hash> <json>`. You can read it with any text editor; you just cannot change it unnoticed.

## Limits

- One process opens a ledger at a time (a lock file enforces this). Run it behind your own server for many users.
- Balances are rebuilt in memory on start, so start-up time grows with the number of transactions. Fine for millions of rows; past that, add snapshots.
- The hash chain proves records were not changed. It does not stop someone with file access from deleting the whole file, so keep backups.

## License

MIT
