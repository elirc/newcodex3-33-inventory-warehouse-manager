const stock = [
  { sku: "SKU-100", name: "Keyboard", location: "A-01", onHand: 38, reorder: 20 },
  { sku: "SKU-200", name: "Monitor", location: "B-02", onHand: 6, reorder: 8 }
];

export default function App() {
  return (
    <main>
      <header>
        <h1>Warehouse Inventory</h1>
        <p>Ledger movements, transfers, adjustments, and low-stock alerts.</p>
      </header>
      <section>
        {stock.map((item) => (
          <article key={item.sku} className={item.onHand <= item.reorder ? "low" : ""}>
            <div>
              <strong>{item.name}</strong>
              <span>{item.sku} · {item.location}</span>
            </div>
            <strong>{item.onHand} on hand</strong>
          </article>
        ))}
      </section>
    </main>
  );
}
