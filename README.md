# Ledger Database

A small database that records money moving between accounts, built for banks and hotels. Zero dependencies: Node 20 or newer is all you need.

- **Every transaction balances.** Money only moves; it is never created or lost. Entries must add up to zero, or nothing is written.
- **Survives a crash.** Each transaction is on disk before it is confirmed. A write cut off by a power cut is dropped cleanly on the next start.
- **Shows tampering.** Every record carries a fingerprint (a SHA-256 hash) of itself and of every record before it. Edit a number in the file and the ledger refuses to open, naming the record. Save the latest fingerprint somewhere else and you can also prove nobody rewrote or deleted records since (see [Proving nothing changed](#proving-nothing-changed)).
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

## Run it on your computer

Works the same on Windows, macOS and Linux. Nothing to install apart from Node.

**1. Install Node 20 or newer.** Download the LTS version from [nodejs.org](https://nodejs.org). Check it worked:

```sh
node --version    # should print v20 or higher
```

**2. Download the code.** With git:

```sh
git clone https://github.com/CompassAbsolute/ledger-database.git
cd ledger-database
```

No git? On the GitHub page click **Code → Download ZIP**, unzip it, and open a terminal in that folder.

**3. Check it works.**

```sh
npm test          # all tests should pass
```

There is no `npm install` step: the project has no dependencies.

**4. Try it.** This walks through a hotel stay. Every amount is in cents, so `12000` is 120.00.

```sh
node src/cli.js book.log post stay-1 guest:204:12000 revenue:rooms:-12000 --memo "Room 204, 1 night"
node src/cli.js book.log post pay-1 cash:12000 guest:204:-12000 --memo "Paid at checkout"
node src/cli.js book.log post pay-1 cash:12000 guest:204:-12000 --memo "Paid at checkout"   # retry: skipped
node src/cli.js book.log accounts     # every balance
node src/cli.js book.log history guest:204
node src/cli.js book.log verify       # checks every fingerprint, prints the latest one
```

Your ledger is the file `book.log`. Open it in any text editor to see the records. Delete it to start over (also delete `book.log.lock` if a run was killed).

**Optional:** run `npm link` once to use `ledger` in place of `node src/cli.js`.

## Commands

| Command | What it does |
|---|---|
| `post <id> <account>:<cents> ... [--memo "text"]` | Records a transaction. Amounts must add up to 0. |
| `balance <account>` | Prints one account's balance. |
| `history <account>` | Lists every transaction that touched the account. |
| `accounts` | Lists every account and balance. |
| `verify [saved-head]` | Checks every fingerprint. With a saved head, also checks no records were rewritten or removed since. |

Account names use lowercase letters, digits and `: _ -`, for example `guest:204` or `customer:alice`. An amount can be at most 10,000,000,000,000 cents (100 billion).

## Proving nothing changed

The fingerprints catch anyone who edits the file by hand. Someone who knows how the fingerprints are made could still rewrite the end of the file and recompute them, or simply delete the newest records. To catch that too:

1. Each day, run `verify` and keep the printed chain head somewhere the ledger's server cannot change: an email, another database, a printout.
2. Later, run `verify <that head>`. If it fails, records were rewritten or removed after you saved it.

```mermaid
sequenceDiagram
  participant Ops as You (daily)
  participant L as Ledger
  participant Safe as Somewhere else<br/>(email, printout)
  Ops->>L: verify
  L-->>Ops: ok, chain head 3f3c...
  Ops->>Safe: store 3f3c...
  Note over L: weeks pass, more transactions
  Ops->>Safe: read 3f3c...
  Ops->>L: verify 3f3c...
  alt 3f3c... is still in the chain
    L-->>Ops: ok: nothing before it changed
  else records were rewritten or deleted
    L-->>Ops: error: saved head is not in this ledger
  end
```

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

### Double entry: money only moves

Every transaction takes money out of some accounts and puts the same amount into others. The hotel walkthrough above, as money flow:

```mermaid
flowchart LR
  R[revenue:rooms<br/>-12000] -- stay-1: 1 night --> G[guest:204<br/>+12000 then 0]
  G -- pay-1: paid at checkout --> C[cash<br/>+12000]
```

Add up every balance in the ledger and you always get 0. If a transaction's entries don't add up to 0, it is refused.

### The file: a chain of fingerprints

```mermaid
flowchart LR
  G0[start<br/>000...000] --> H1
  subgraph r1 [line 1]
    H1[hash1 = sha256 of start + tx1]
  end
  subgraph r2 [line 2]
    H2[hash2 = sha256 of hash1 + tx2]
  end
  subgraph r3 [line 3]
    H3[hash3 = sha256 of hash2 + tx3]
  end
  H1 --> H2 --> H3 --> Head[chain head<br/>printed by verify]
```

Change one number in line 1 and hash1 no longer matches, so neither do hash2 or hash3. That is why an edit anywhere is caught on open.

### Posting a transaction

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
  E -. write fails .-> U[cut file back, throw]
  F -. fsync fails .-> U
  F --> G[update balances in memory]
  G --> H[return true]
```

### Opening the ledger

```mermaid
flowchart TD
  O[open file] --> L[take lock file]
  L --> R[read next line]
  R --> Q{hash matches the chain?}
  Q -- yes --> P[replay into balances] --> R
  Q -- no, unfinished last line --> T[torn write from a crash: cut it off]
  Q -- no, complete line --> E[refuse to open: corrupt or altered]
  R -- end of file --> Ready[ready]
  T --> Ready
```

### One writer at a time

```mermaid
flowchart TD
  S[open] --> W{create book.log.lock<br/>exclusively}
  W -- created --> OK[this process owns the ledger]
  W -- already exists --> P{is the process in the lock still running?}
  P -- yes --> NO[refuse: ledger is open in process N]
  P -- no, it crashed --> D[delete stale lock] --> W2{create exclusively again}
  W2 -- created --> OK
  W2 -- another process won --> NO2[refuse: being opened elsewhere]
  OK --> C[close removes the lock]
```

The file is plain text, one transaction per line: `<hash> <json>`. You can read it with any text editor; you just cannot change it unnoticed.

## Limits

- One process opens a ledger at a time (a lock file enforces this). Run it behind your own server for many users.
- Balances are rebuilt in memory on start, and the whole file is read at once. That works up to about 2 million transactions; past that, add snapshots.
- The fingerprints prove records were not changed. They do not stop someone with file access from deleting the whole file, so keep backups.

## License

MIT
