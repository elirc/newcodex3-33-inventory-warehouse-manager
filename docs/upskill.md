# Inventory & Warehouse Manager Upskill Lab

This guide turns the inventory app into a training lab for ledger-style stock, purchase receiving, warehouse locations, transfers, adjustments, low-stock alerts, and reconciliation.

## Fast Track

| Goal | Command | Status |
| --- | --- | --- |
| Install | `npm install` from repo root | Inferred, not run |
| Run API | `npm run dev -w @learning/inventory-warehouse-manager-server` | Inferred, not run |
| Run UI | `npm run dev -w @learning/inventory-warehouse-manager-client` | Inferred, not run |
| Seed | `npm run seed -w @learning/inventory-warehouse-manager-server` | Inferred, not run |

First files to open:

1. [schema.prisma](../server/prisma/schema.prisma) - products, locations, stock movements, purchase orders.
2. [index.ts](../server/src/index.ts) - stock summary, movement append, transfer pair.
3. [App.tsx](../client/src/App.tsx) - low-stock dashboard.

## Key Flows

### Flow: Calculate On-Hand Stock

| Step | Owner | File | What happens | Risk |
| --- | --- | --- | --- | --- |
| Read movements | Domain | [index.ts](../server/src/index.ts) | Filters movements by product | Slow without aggregates at scale |
| Sum quantity | Domain | [index.ts](../server/src/index.ts) | Positive and negative movements produce on-hand | Sign bugs corrupt stock |
| Flag low stock | Domain/UI | [index.ts](../server/src/index.ts), [App.tsx](../client/src/App.tsx) | Compares on-hand to reorder point | Reorder point may vary by location |

### Flow: Transfer Stock

| Step | Owner | File | What happens | Risk |
| --- | --- | --- | --- | --- |
| Validate transfer | API | [index.ts](../server/src/index.ts) | Requires product, locations, positive quantity | No on-hand check in scaffold |
| Append out movement | Domain | [index.ts](../server/src/index.ts) | Writes negative movement at source | Must be transactional |
| Append in movement | Domain | [index.ts](../server/src/index.ts) | Writes positive movement at destination | Pair can split if not atomic |

## Stack Mastery

**Ledger modeling:** [StockMovement](../server/prisma/schema.prisma) is append-only. You do not “set inventory to 42” casually; you record why stock changed.

**Transactions:** Transfers must write two movements atomically.

**Reconciliation:** Physical counts are adjustments with reason codes, approvers, and audit records.

**Performance:** On-hand can be computed from ledger for correctness, then cached in balance tables for speed.

## Pattern Cards

### Pattern: Append-Only Movement Ledger

**Problem:** Stock changes need history and explainability.
**Real example:** [schema.prisma](../server/prisma/schema.prisma).
**Failure modes:** mutable quantity field with no audit.

### Pattern: Paired Transfer

**Problem:** Moving stock changes two locations.
**Real example:** `/api/transfers` in [index.ts](../server/src/index.ts).
**Failure modes:** source decremented but destination not incremented.

### Pattern: Derived Low-Stock Alert

**Problem:** Buyers need replenishment signals.
**Real example:** `/api/stock` in [index.ts](../server/src/index.ts).
**Failure modes:** stale alert if movement changes do not recalculate.

## Code Reading Gym

1. Annotate [index.ts](../server/src/index.ts): all places quantity sign matters.
2. Annotate [schema.prisma](../server/prisma/schema.prisma): where indexes support stock reads.
3. Annotate [App.tsx](../client/src/App.tsx): low-stock visual state.

Fake-code contrast:

```ts
// Illustrative fake code: not from this repo.
product.quantity -= order.quantity;
```

Better shape: append a `SHIP` movement inside a transaction and derive stock from movements.

## Quality Engineering

Testing recipes:

- Receiving stock increases on-hand.
- Shipping stock decreases on-hand.
- Transfer creates exactly two movements with one reference.
- Transfer fails when source has insufficient stock.
- Low-stock flag updates after movement.

Debug scenarios:

1. Negative stock appears: inspect missing availability check.
2. Transfer imbalance: inspect transaction boundaries.
3. Low-stock false positive: inspect location-specific reorder point.

Security checklist:

- Require warehouse role for adjustments.
- Audit manual adjustments.
- Validate quantity limits and reason codes.
- Protect bulk import endpoints.

## Contribution Practice

Good first tickets: add product CRUD, add location list, add movement history UI.

Mid-level tickets: add purchase order receiving, add cycle counts, add stock reservation.

Senior projects: design balance cache rebuild, design multi-warehouse allocation, design audit-compliant adjustments.

## Interview Prep From This App

System design: Design inventory for Shopify-lite. Mid-level focus: transactions, ledgers, reconciliation, transfer atomicity.

Code review: Block direct mutation of a product quantity without movement history.

## Risk Register

| Risk | Evidence | Impact | Confidence | Suggested fix |
| --- | --- | --- | --- | --- |
| No insufficient-stock check | [index.ts](../server/src/index.ts) | Negative inventory | High | Transactional availability check |
| Transfer not persisted atomically | [index.ts](../server/src/index.ts) | Imbalanced stock | High | DB transaction |
| Reorder point global only | [schema.prisma](../server/prisma/schema.prisma) | Bad location alerts | Medium | ProductLocation settings |

## Verification Notes

Created on 2026-07-05. No installs, builds, database migrations, or inventory calculations against a real DB were run.
