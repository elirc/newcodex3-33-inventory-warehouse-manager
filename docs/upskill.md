# Inventory & Warehouse Manager Upskill Lab

This guide turns the inventory app into a training lab for ledger-style stock: append-only movements, derived on-hand quantities, paired transfers, and low-stock signals. The whole backend is [server/src/index.ts](../server/src/index.ts), 44 lines long. This guide traces every line, then builds concept chapters, an exercise ladder, review findings, and debugging drills on that code.

How to read it:

- **Code beats prose.** Line numbers refer to the committed files.
- **Verified versus inferred.** HTTP behaviour quoted here comes from actually running the server (see [Verification Notes](#verification-notes)). Install and dev commands are inferred from `package.json` and were not run.

## 1. What Is Actually Here

| Capability | In running code? | Where |
| --- | --- | --- |
| Products with a reorder point | Yes, two hardcoded | [index.ts:11-14](../server/src/index.ts) |
| Movement ledger | Yes, an in-memory array of three seed movements | [index.ts:15-19](../server/src/index.ts) |
| Stock summary with `onHand` and `lowStock` | Yes, per product across **all** locations | [index.ts:23-28](../server/src/index.ts) |
| Append any movement | Yes, with no rules on type or sign | [index.ts:30-34](../server/src/index.ts) |
| Transfer as a paired movement | Yes, with **no availability check** | [index.ts:36-42](../server/src/index.ts) |
| Per-location stock | **No.** `locationId` is stored but never queried | none |
| Locations as entities | **No.** Any string is accepted | none |
| Purchase orders / receiving | **No.** Model only | [schema.prisma:48-55](../server/prisma/schema.prisma) |
| Adjustments with reasons or approvals | **No.** `ADJUST` exists in the schema enum only | [schema.prisma:15](../server/prisma/schema.prisma) |
| Who made a movement (`createdById`) | **No.** Required in the schema, absent at runtime | [schema.prisma:42](../server/prisma/schema.prisma) |
| Authentication | **None** | whole file |
| UI calling the API | **No.** Hardcoded rows | [App.tsx:1-4](../client/src/App.tsx) |

The earlier docs described "concurrency-safe adjustments" and "stock reconciliation". Neither exists in code. They are the curriculum's targets, and the exercises below build toward them.

## 2. Fast Track

| Goal | Command | Status |
| --- | --- | --- |
| Install | `npm install` from the parent monorepo root | Inferred, not run |
| Run API | `npm run dev -w @learning/inventory-warehouse-manager-server` (port 4033 or `$PORT`) | Inferred |
| Run UI | `npm run dev -w @learning/inventory-warehouse-manager-client` | Inferred |
| Seed | `npm run seed -w @learning/inventory-warehouse-manager-server` | Inferred. [seed.ts](../server/prisma/seed.ts) only exports a constant and writes nothing |

Standalone caveats: both `tsconfig.json` files extend `../../../tsconfig.base.json`, which exists only in the parent `newcodex3` monorepo. The server's `package.json` lists `@learning/shared`, but the code never imports it.

Reading order: [index.ts](../server/src/index.ts), then [schema.prisma](../server/prisma/schema.prisma) for the intended model, then [App.tsx](../client/src/App.tsx).

## 3. Complete Backend Trace

### 3.1 Boot (lines 1-9)

The boot section loads `helmet()`, `cors()` (any origin), and `express.json()`. There is no error middleware, so a thrown `ZodError` becomes Express's default 500 HTML page.

### 3.2 Seed data (lines 11-19)

```ts
const movements = [
  { productId: "prod-1", locationId: "loc-a", quantity: 50, type: "RECEIVE", reference: "po-1" },
  { productId: "prod-1", locationId: "loc-a", quantity: -12, type: "SHIP", reference: "ord-1" },
  { productId: "prod-2", locationId: "loc-b", quantity: 6, type: "RECEIVE", reference: "po-2" }
];
```

The **sign** of `quantity` carries the direction: receipts are positive and shipments negative. `type` is a label that nothing enforces. The array literal infers `type: string`, not a union, so TypeScript also accepts any type label.

Keyboard: 50 - 12 = 38 on hand against a reorder point of 20, so it is not low. Monitor: 6 against 8, so it is low. The UI mock's numbers (38 and 6) agree with this ledger, which is a nice consistency check. The UI's location codes (`A-01`, `B-02`) come from [seed.ts](../server/prisma/seed.ts), while the API uses `loc-a` and `loc-b`.

### 3.3 `GET /api/stock` (lines 23-28)

```ts
const onHand = movements.filter((item) => item.productId === product.id).reduce((sum, item) => sum + item.quantity, 0);
return { ...product, onHand, lowStock: onHand <= product.reorderPoint };
```

- On-hand is **derived** on every request by summing the ledger. Nothing stores a balance, so the number can never drift from history. That is the core idea of the app.
- The sum ignores `locationId`, so a product's stock is one number across all warehouses.
- `lowStock` uses `<=`, so stock exactly at the reorder point counts as low.
- Cost: for P products and M movements this is O(P x M) per request. That is fine for three movements; at scale you need an index (the schema has `@@index([productId, locationId])`, line 45) and eventually a balance table.
- Movements for products that are not in `products` are stored but never appear here.

### 3.4 `POST /api/movements` (lines 30-34)

```ts
const input = z.object({ productId: z.string(), locationId: z.string(), quantity: z.number().int(), type: z.string(), reference: z.string() }).parse(req.body);
movements.push(input);
```

This route is effectively "edit inventory however you like":

- `type` is any string. `"BANANA"` was accepted (verified).
- `quantity` must be an integer (`1.5` returned 500 with `ZodError`, verified), but its sign is not tied to its type. A `RECEIVE` of `-100` was accepted and drove Keyboard to **-62 on hand** (verified).
- `productId` and `locationId` are not checked against anything. `prod-999` at `nowhere` was accepted (verified).
- Extra keys are stripped by zod (`"extra"` was dropped, verified), so the stored object has exactly the five fields.
- The response echoes the input. It has no `id` and no `createdAt`, so a movement cannot be referenced later.

### 3.5 `POST /api/transfers` (lines 36-42)

```ts
const reference = `transfer-${Date.now()}`;
movements.push({ ..., locationId: input.fromLocationId, quantity: -input.quantity, type: "TRANSFER_OUT", reference });
movements.push({ ..., locationId: input.toLocationId,   quantity:  input.quantity, type: "TRANSFER_IN",  reference });
```

What it gets right:

- A transfer is **two movements sharing one reference**, never an in-place edit of two balances.
- `quantity` must be a positive integer (`0` returned 500 with `ZodError`, verified). The sign is applied by the server, so clients cannot invert it.
- Both pushes happen synchronously with no `await` between them. In this in-memory version the pair cannot be split by another request. That guarantee disappears the moment the pushes become database writes, which is why the pattern card says "must be transactional".

What it misses:

- **No availability check.** Transferring 1000 Monitors out of `loc-z`, a location that never held any, returned 201 (verified).
- **`from === to` is allowed.** A transfer from `loc-b` to `loc-b` returned 201 and wrote two cancelling rows (verified).
- **The product-level summary cannot see either problem.** A transfer adds `-q` and `+q` for the same product, so the product total is unchanged: Monitor stayed at 6 after the 1000-unit phantom transfer, while `loc-z` sits at -1000. This is the most important lesson in the file. **An aggregate that is invariant under an operation cannot be used to validate that operation.**
- `transfer-${Date.now()}` is unique only if two transfers never land in the same millisecond. Five calls to `Date.now()` in a tight loop gave one unique value (verified with plain node). Under load, two transfers could share a reference, and "find both halves by reference" would return four rows. The .NET twin uses `Guid.NewGuid()`.

## 4. Concept Chapters

### 4.1 Ledger versus mutable quantity

The fake-code contrast from the original guide still holds:

```ts
// Illustrative, not repo code.
product.quantity -= order.quantity;   // what happened, and why? nobody knows
```

The ledger alternative stores *why* stock changed (`type`, `reference`) and derives *how much* from the sum. Its benefits are audit, replay ("what was on hand last Tuesday?"), and reconciliation. Its cost is that every rule must be enforced **at write time**, because nothing can be "fixed" later without another movement. This repo shows the cost clearly. Section 3.4's -62 is a permanent fact in the ledger, and the only correction is a compensating `ADJUST` row.

### 4.2 Invariants a ledger needs

| Invariant | Enforced here? | Where it should live |
| --- | --- | --- |
| Sign matches type (`RECEIVE` > 0, `SHIP` < 0, ...) | No | Write path (E3) |
| Type is from a known set | No (any string) | zod enum mirroring `MovementType` (E2) |
| Product and location exist | No | Lookup or FK (`schema.prisma:36,38`) |
| Location never goes negative | No | Transfer and ship paths (E5) |
| Transfer halves share a unique reference | Partly (`Date.now()`) | UUID (E6) |
| Movements are immutable | Yes, by omission: no update or delete routes | Keep it that way |
| Every movement has an author and time | No | `createdById`, `createdAt` (E8) |

### 4.3 Aggregation level and invariance

Stock is naturally keyed by `(productId, locationId)`. Section 3.5 showed that summing at the product level hides transfer bugs. The general rule: validate at the **finest grain the operation touches**. A transfer touches two locations, so check the source location's balance, not the product's.

### 4.4 Atomicity, now and later

Today, two `push` calls on one thread are atomic with respect to other requests. With Prisma, the equivalent must be one transaction:

```ts
// Sketch for the persistence exercise; not repo code.
await prisma.$transaction(async (tx) => {
  // 1. read the source balance (with a lock or serializable isolation)
  // 2. reject if insufficient
  // 3. create both movements with the same reference
});
```

Without the lock, two concurrent transfers can both read "6 available", both pass the check, and together move 12. This is the classic check-then-act race. It cannot happen in the current single-threaded in-memory code, but it is the first bug the persisted version will have.

### 4.5 Derived alerts

`lowStock` is computed at read time, so it is never stale, which is the benefit the original pattern card worried about. The trade-off is that nothing *pushes* a low-stock signal. If buyers need an email when stock crosses the reorder point, you need a write-time hook: after a movement is appended, compare the old and new balance against the threshold. Note also that the reorder point is per product (`schema.prisma:22`), not per location.

### 4.6 Schema versus runtime drift

| Concept | schema.prisma | index.ts |
| --- | --- | --- |
| Movement type | enum of 5 | any string |
| `createdById`, `createdAt`, `id` | required | absent |
| `Location` model with unique `code` | yes | free-form strings |
| `Product.sku` unique | yes | two hardcoded products, no create route |
| `PurchaseOrder` with `lines Json` | yes | absent |
| Index on `(productId, locationId)` | yes | per-location reads do not exist yet |

## 5. Feature Traces

### Flow: Calculate On-Hand Stock

| Step | Owner | File:line | What happens | Risk |
| --- | --- | --- | --- | --- |
| Iterate products | handler | index.ts:24 | Only the two known products | Movements for unknown products are invisible |
| Filter + sum | domain | index.ts:25 | Sum of signed quantities across all locations | No per-location view; O(P x M) |
| Flag | domain | index.ts:26 | `onHand <= reorderPoint` | Global threshold only |
| Show | UI | App.tsx:15 | Same rule, hardcoded data | UI does not call API |

### Flow: Transfer Stock

| Step | Owner | File:line | What happens | Risk |
| --- | --- | --- | --- | --- |
| Validate | zod | index.ts:37 | Positive integer, strings | `from === to` allowed |
| Reference | handler | index.ts:38 | `transfer-<ms timestamp>` | Same-millisecond collision |
| Out | handler | index.ts:39 | Negative row at source | No availability check |
| In | handler | index.ts:40 | Positive row at destination | Atomic only because in-memory |
| Respond | handler | index.ts:41 | 201 with reference | No movement IDs returned |

### Flow: Raw Movement

| Step | Owner | File:line | What happens | Risk |
| --- | --- | --- | --- | --- |
| Validate | zod | index.ts:31 | Integer quantity, string type | Sign and type unchecked |
| Append | memory | index.ts:32 | Stored as given | Negative inventory possible |

## 6. Pattern Cards

### Pattern: Append-Only Movement Ledger

**Problem:** Stock changes need history and explainability.
**In this repo:** the `movements` array plus the `StockMovement` model. There are no update or delete routes, which keeps the ledger append-only.
**Failure modes:** a "fix" implemented as an edit to an old row; raw writes with unchecked signs (section 3.4).

### Pattern: Paired Transfer

**Problem:** Moving stock changes two locations, and both must change or neither.
**In this repo:** `/api/transfers` (index.ts:36-42), with a shared reference.
**Failure modes:** a split pair once writes are async; a missing source check; a non-unique reference.

### Pattern: Derived Low-Stock Alert

**Problem:** Buyers need replenishment signals.
**In this repo:** `lowStock` computed in `/api/stock`.
**Failure modes:** the wrong aggregation grain (global instead of per location); no push notification on crossing the threshold.

## 7. Exercise Ladder

Each exercise has a **Goal** and a **Check**. Items marked *(plain node)* need only Node 22; the reference solutions for E1, E3, E4, and E5 were run with `node --test` (4 tests passing). The others need the monorepo install.

**E1. Re-derive the seed numbers** *(plain node)*
Goal: copy the seed `movements` and line 25 into `ledger.mjs` and export `onHand(movements, productId)`.
Check: `onHand(seed, "prod-1") === 38` and `onHand(seed, "prod-2") === 6`, matching [App.tsx](../client/src/App.tsx).

**E2. Constrain the type**
Goal: replace `type: z.string()` with `z.enum(["RECEIVE","SHIP","TRANSFER_OUT","TRANSFER_IN","ADJUST"])`.
Check: `"BANANA"` is rejected. Decide whether clients should be allowed to post `TRANSFER_*` directly or only via `/api/transfers`, and justify your answer.

**E3. Sign matches type** *(plain node)*
Goal: write `signOk(movement)` where `RECEIVE` and `TRANSFER_IN` must be positive, `SHIP` and `TRANSFER_OUT` negative, and `ADJUST` any non-zero value.
Check: `signOk({type:"RECEIVE",quantity:-100}) === false` and `signOk({type:"ADJUST",quantity:-2}) === true`. Then use it in the route with a `.refine`.

**E4. Prove the invariance trap** *(plain node)*
Goal: apply the transfer logic (lines 38-40) to the seed with `from: "loc-z", to: "loc-b", quantity: 1000`.
Check: assert that the product total for `prod-2` is still `6` while `onHandAt(m, "prod-2", "loc-z") === -1000`. Explain in one sentence why the product-level check could never catch this.

**E5. Guard the transfer** *(plain node, then wire it in)*
Goal: write `onHandAt(m, productId, locationId)` and reject transfers where `from === to` or the source balance is less than the quantity.
Check: transferring 7 Monitors from `loc-b` fails, transferring 6 succeeds, and exactly two rows share the new reference. In the route, return 409 like the .NET twin.

**E6. Unique references**
Goal: replace `Date.now()` with `crypto.randomUUID()` (built into Node).
Check: generate 10,000 references in a loop and assert that the set size is 10,000. With `Date.now()` the same loop collapsed to 20 distinct values in the verification run (the exact number depends on machine speed); with `randomUUID()` it gave 10,000.

**E7. Per-location stock endpoint**
Goal: add `GET /api/stock/:productId/locations` returning `[{ locationId, onHand }]`.
Check: after E4's phantom transfer (on an unguarded copy), the endpoint shows `loc-z: -1000`. This is the view that makes the bug visible.

**E8. Author and time**
Goal: add `id`, `createdAt`, and `createdById` to every movement (take the author from an `x-user-id` header for now).
Check: `POST /api/movements` returns all three. A movement without the header is rejected with 401.

**E9. Adjustments with reasons**
Goal: add `POST /api/adjustments` with a required `reasonCode` from a fixed list and write an `ADJUST` movement.
Check: an adjustment without a reason is rejected, and the stored movement's `reference` points to the reason.

**E10. Receive a purchase order**
Goal: model a `PurchaseOrder` in memory (shape from `schema.prisma:48-55`) and add `POST /api/purchase-orders/:id/receive`, which writes one `RECEIVE` movement per line and sets `receivedAt`.
Check: receiving twice is rejected (409), so stock is not double-counted.

**E11. Low-stock crossing events**
Goal: after each append, detect when a product's balance goes from above the reorder point to at or below it, and record an alert.
Check: shipping one Keyboard from 21 to 20 records exactly one alert. Shipping again from 20 to 19 records none, because the threshold was already crossed.

**E12. Design the persisted transfer**
Goal: write (do not run) a Prisma `$transaction` version of E5 and name the isolation level or lock you rely on.
Check: walk through the two-concurrent-transfers race from section 4.4 and show which statement blocks the second transfer.

## 8. Senior Review Findings

| ID | Finding | Evidence | Impact | Fix |
| --- | --- | --- | --- | --- |
| F1 | No availability check on transfers | index.ts:36-41; 1000-unit transfer from an empty location returned 201 | Negative location stock | E5 |
| F2 | Raw movement route has no type or sign rules | index.ts:31; `RECEIVE -100` drove Keyboard to -62 | Inventory can be corrupted by any caller | E2/E3 |
| F3 | Product-level `onHand` hides transfer errors | index.ts:25; Monitor still showed 6 after the phantom transfer | Monitoring cannot detect the F1 bug | E7 |
| F4 | `from === to` accepted | index.ts:37 | Noise in the ledger | E5 |
| F5 | Reference from `Date.now()` | index.ts:38; 5 same-ms calls gave 1 value | Ambiguous transfer pairs | E6 |
| F6 | Validation errors return 500 HTML | no error middleware; `1.5` and `0` both returned 500 | Client bugs look like outages | JSON error handler |
| F7 | No auth or author on movements | no middleware; `createdById` missing | No accountability for stock changes | E8 |
| F8 | Unknown products and locations accepted | index.ts:31 | Orphan rows invisible in the summary | Existence checks |

Strengths to keep: the ledger is append-only by design (no update or delete routes), on-hand is derived rather than stored, transfer quantities must be positive and the server applies the sign, and zod strips unknown keys.

## 9. Cross-Stack Comparison (TypeScript vs the `-net` twin)

| Concern | TypeScript (this repo) | .NET twin `Program.cs` |
| --- | --- | --- |
| Routes | `/health`, stock, movements, transfers | stock, movements, transfers (no health) |
| Movement type | any string | `MovementType` enum |
| Availability check on transfer | **none** | per-location sum, 409 `Conflict` if insufficient |
| `from === to` | allowed | allowed |
| Transfer reference | `Date.now()` | `Guid.NewGuid():N` |
| Raw movement sign rules | none | none |
| Quantity validation | integer, positive on transfers | `int` binding only; a zero or negative quantity passes the `onHand < q` check whenever the source balance is zero or more |
| Atomic pair | yes, single thread | **no**: `List<T>.Add` from concurrent requests is not thread-safe, and check-then-add is a race |
| Bad input | 500 HTML (verified) | 400 binding failure (*verify*) |

Interesting asymmetry: the .NET twin has the availability check but would accept a **negative** transfer quantity, which reverses the direction of the transfer. The TypeScript app blocks negatives with `.positive()` but has no availability check. Each needs the other's rule.

## 10. Debugging Scenarios

1. **"Stock went negative."** List the movements for the product and look for a `RECEIVE` with a negative quantity, or a `SHIP` posted with a positive one (F2). The ledger tells you exactly which call did it, because nothing is ever overwritten.
2. **"Location totals do not add up, but product totals look fine."** That is the invariance trap (F3). Group the ledger by `(productId, locationId)` (E7) and look for a location below zero.
3. **"A transfer's reference matches four rows."** Two transfers landed in the same millisecond (F5).
4. **"Low-stock flag on for a product that has plenty."** Check `<=` versus `<` and whether the reorder point should be per location (schema.prisma:22).
5. **"My movement was accepted but it is not in `/api/stock`."** The `productId` is not one of the two hardcoded products (F8).
6. **"Posting a movement returns a 500."** Read the body for `ZodError`. Usually `quantity` is a float or a numeric string such as `"5"`. `z.number()` does not coerce.

## 11. Contribution Practice

Good first tickets: E2, E6, a JSON error handler, a `GET /api/movements?productId=` history route, and wiring the UI to `/api/stock`.

Mid-level tickets: E5 + E7, adjustments with reason codes (E9), purchase-order receiving (E10), and moving to Prisma with transactional transfers (E12).

Senior projects: balance-table caching with a rebuild-from-ledger job, multi-warehouse allocation for orders, cycle counts and reconciliation workflows with approvals.

## 12. Interview Prep From This App

- **System design:** "Design inventory for Shopify-lite." Cover the ledger, derived versus cached balances, transfer atomicity, reservations, and reconciliation.
- **Code review:** given lines 36-41, find the three missing checks (availability, same location, unique reference).
- **Concept:** "Why could the stock summary never detect the phantom transfer?" (aggregate invariance, section 4.3).
- **Concurrency:** explain the check-then-act race for transfers and how `SELECT ... FOR UPDATE` or serializable isolation prevents it.

## 13. Risk Register

| Risk | Evidence | Impact | Confidence | Suggested fix |
| --- | --- | --- | --- | --- |
| No insufficient-stock check | index.ts:36-41, probe | Negative inventory | High (run) | E5, then a transactional check |
| Transfer atomicity once persisted | index.ts:39-40 are two writes | Imbalanced stock | High (design) | DB transaction |
| Reorder point global only | schema.prisma:22 | Bad location alerts | Medium | Per-location settings |
| Unvalidated raw movements | index.ts:31, probe | Corrupt ledger | High (run) | E2/E3 + roles |

## Verification Notes

Refined on 2026-10-06 against the committed code.

What was run:

- `server/src/index.ts` was copied to a scratch folder, its imports were pointed at already-installed Express 4.22, zod 3.25, and cors 2.8, and helmet was replaced by a pass-through stub (helmet is not installed locally, so security headers were **not** verified). The copy was run with `node --experimental-strip-types` (Node 22.16) and probed with `fetch`. All quoted status codes and numbers (38, 6, -62, the 201 on a 1000-unit phantom transfer, the 500s for `1.5` and `0`) come from that run.
- The `Date.now()` collision was shown with a five-iteration plain-node loop.
- The E1, E3, E4, and E5 reference solutions passed with `node --test`.

Not run: `npm install`, `tsc`, Prisma, Vite, the React client, and the .NET twin.
