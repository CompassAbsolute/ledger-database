# ledger-database: agent rules

Zero-dependency double-entry ledger in one append-only file. Run `npm test` (same command as CI) before every commit.

| Rule | Enforced by |
|------|-------------|
| Only `Ledger.post` in `src/ledger.js` writes to the ledger file. A failed or short write, or a failed fsync, cuts the file back to its previous size before throwing, so the file never holds a line that memory does not. | Architecture (single writer, private `#fd`) + test "a failed disk write leaves no trace…" |
| On open, only a last line with no newline is a crash and gets dropped. Any complete line with a bad hash throws, including the last one. | `#recover` + tests "a write torn by a crash…", "editing the newest record…", "editing an old record…" |
| Amounts are whole cents, non-zero, at most `MAX_AMOUNT`; entries sum to 0. Validate in `validate`, nowhere else. | `validate` + tests "rejects bad input…", "amounts above the cap…" |
| The hash chain alone cannot catch a rewritten tail or deleted records; that needs a head saved elsewhere (`verify <saved-head>`, `Ledger.contains`). Never claim more in docs. | Test "a saved chain head exposes records removed later"; docs claims: judgment |
| The README walkthrough must run as written, and the README states no test count. | `test/readme.test.js` |
| Line endings are LF. | `.gitattributes` |
| Tests pass on Node 20 and 24, Linux and Windows. | `.github/workflows/test.yml` |
| Commits are authored by DiNeoVinci and credit CompassAbsolute with a `Co-authored-by` trailer. | Author: repo-local `git config`. Trailer: `.githooks/prepare-commit-msg` (run `git config core.hooksPath .githooks` once per clone) |
