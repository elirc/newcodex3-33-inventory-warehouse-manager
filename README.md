# 33. Inventory & Warehouse Manager

A JS/React/TypeScript/Node learning app about ledger-style inventory: stock is never stored as a number to edit. It is derived by summing append-only movements (receipts, shipments, and transfers between locations).

This repo is one app from the `newcodex3` learning monorepo (`apps/33-inventory-warehouse-manager`). Its sibling `newcodex3-33-inventory-warehouse-manager-net` implements the same API in ASP.NET Core.

## What is inside

| Path | What it is | Status |
| --- | --- | --- |
| `server/src/index.ts` | The whole Express API in 44 lines: a stock summary derived from the ledger, raw movement append, and paired transfers | Runs. In-memory arrays |
| `server/prisma/schema.prisma` | Intended model: `Product`, `Location`, `StockMovement` (typed by `MovementType`), `PurchaseOrder` | Design only; not used by the API |
| `server/prisma/seed.ts` | A constant listing demo locations and products | Writes nothing |
| `client/src/App.tsx` | A warehouse dashboard mock with a low-stock highlight | Hardcoded; does not call the API |
| `docs/upskill.md` | Full code trace, ledger concepts, exercises, review findings, and debugging drills | Start here |

Not implemented: per-location stock views, purchase-order receiving, adjustments with reason codes, location entities, authentication, and the availability check on transfers.

## Running it

The app needs the parent monorepo: the `tsconfig.json` files extend `../../../tsconfig.base.json`, and the server declares (but never imports) `@learning/shared`. The inferred, unverified commands are:

```bash
npm install
npm run dev -w @learning/inventory-warehouse-manager-server   # API on port 4033
npm run dev -w @learning/inventory-warehouse-manager-client   # Vite UI
```

## Known behaviour worth knowing first

These were verified by running the server:

- A transfer of 1000 units out of a location that never held stock succeeds, and the product total does not change. Transfers add `-q` and `+q` to the same product, so the summary cannot reveal the problem.
- `POST /api/movements` accepts any `type` string and any signed integer, so a `RECEIVE` of `-100` drives stock negative.
- Invalid input returns a 500 HTML page rather than a 400, because there is no error middleware.

See [docs/upskill.md](docs/upskill.md).
