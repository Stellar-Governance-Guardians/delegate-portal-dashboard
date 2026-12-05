# Roadmap

Every item below is an open issue in this repository, linked by number. No
dates are promised.

## Next

- **#22** `/proposals` list page backed by the indexer, with a source label per
  row and explicit error/empty/unprojected states.
- **#23** `/delegate/[address]` with raw counts, published formulas and power
  over time — no composite score.
- **#24** Explicit indexer-outage and staleness states on every data route.

## Then

- **#7** Axe accessibility checks in Playwright for every route, light and dark.
- **#8** Nonce-based CSP allowing only the configured RPC/indexer origins.

## Later

- **#6** Side-by-side proposal comparison.
- **#5** Delegation graph with a table fallback and raw amounts.
- **#9** Shareable risk-summary image that keeps the source and unverified
  labels visible.

## Not planned

- Wallet connection, transaction submission, or any write path. The dashboard
  is read-only by design and holds no keys.
