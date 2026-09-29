import cors from "cors";
import express from "express";
import helmet from "helmet";
import { z } from "zod";

const app = express();
app.use(helmet());
app.use(cors());
app.use(express.json());

const products = [
  { id: "prod-1", sku: "SKU-100", name: "Keyboard", reorderPoint: 20 },
  { id: "prod-2", sku: "SKU-200", name: "Monitor", reorderPoint: 8 }
];
const movements = [
  { productId: "prod-1", locationId: "loc-a", quantity: 50, type: "RECEIVE", reference: "po-1" },
  { productId: "prod-1", locationId: "loc-a", quantity: -12, type: "SHIP", reference: "ord-1" },
  { productId: "prod-2", locationId: "loc-b", quantity: 6, type: "RECEIVE", reference: "po-2" }
];

app.get("/health", (_req, res) => res.json({ ok: true, service: "inventory-warehouse-manager" }));

app.get("/api/stock", (_req, res) => {
  res.json(products.map((product) => {
    const onHand = movements.filter((item) => item.productId === product.id).reduce((sum, item) => sum + item.quantity, 0);
    return { ...product, onHand, lowStock: onHand <= product.reorderPoint };
  }));
});

app.post("/api/movements", (req, res) => {
  const input = z.object({ productId: z.string(), locationId: z.string(), quantity: z.number().int(), type: z.string(), reference: z.string() }).parse(req.body);
  movements.push(input);
  res.status(201).json(input);
});

app.post("/api/transfers", (req, res) => {
  const input = z.object({ productId: z.string(), fromLocationId: z.string(), toLocationId: z.string(), quantity: z.number().int().positive() }).parse(req.body);
  const reference = `transfer-${Date.now()}`;
  movements.push({ productId: input.productId, locationId: input.fromLocationId, quantity: -input.quantity, type: "TRANSFER_OUT", reference });
  movements.push({ productId: input.productId, locationId: input.toLocationId, quantity: input.quantity, type: "TRANSFER_IN", reference });
  res.status(201).json({ reference });
});

app.listen(process.env.PORT ?? 4033, () => console.log("Inventory Warehouse API listening"));
