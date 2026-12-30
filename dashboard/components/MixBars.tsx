type MixItem = {
  id: string;
  label: string;
  value: number;
  detail: string;
};

export function MixBars({ items }: { items: MixItem[] }) {
  const max = Math.max(1, ...items.map((item) => item.value));
  const total = items.reduce((sum, item) => sum + item.value, 0);

  if (!items.length) {
    return <p className="mix-body" style={{ color: "var(--ink-subtle)", margin: 0 }}>No data in this window.</p>;
  }

  return (
    <div className="mix-body">
      {items.map((item) => {
        const share = total ? Math.round((item.value / total) * 100) : 0;
        return (
          <div key={item.id} className="mix-row" title={`${item.detail} · ${share}%`}>
            <div className="mix-meta tabular">
              <span>{item.label}</span>
              <span>{item.value}</span>
            </div>
            <div className="bar-track" aria-hidden="true">
              <div className="bar-fill" style={{ width: `${(item.value / max) * 100}%` }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
