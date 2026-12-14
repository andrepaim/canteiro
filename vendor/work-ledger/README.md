# Work Ledger source

These 15 TypeScript files are unmodified copies from [Work Ledger at 968c94c](https://github.com/andrepaim/work-ledger/tree/968c94c30dcd16e7a72eea8b16ab7afaf760be08/src). They include the ledger and its domain types, integer money and calendar helpers, the read-only Saldo and WhatsApp connectors and their dependencies. The upstream [MIT license](LICENSE) applies.

To verify against a sibling checkout with that revision available, run from the Canteiro root.

```bash
for file in vendor/work-ledger/src/*/*.ts vendor/work-ledger/LICENSE; do
  git -C ../work-ledger show "968c94c30dcd16e7a72eea8b16ab7afaf760be08:${file#vendor/work-ledger/}" | cmp - "$file" || exit 1
done
```

When upgrading, review the upstream changes, update the pinned revision and license as needed, and rerun the entire Canteiro suite. Canteiro uses its own SQLite database.
