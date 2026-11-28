/** Lightweight SVG bar chart (no chart library needed for placeholders). */
export function BarChart({ data }: { data: { day: string; count: number }[] }) {
  const max = Math.max(1, ...data.map((d) => d.count));
  const w = 640;
  const h = 200;
  const pad = 28;
  const bw = (w - pad * 2) / data.length;
  return (
    <svg viewBox={`0 0 ${w} ${h + 24}`} className="h-auto w-full" role="img" aria-label="Sign-ins per day">
      {[0, 0.5, 1].map((t) => (
        <g key={t}>
          <line x1={pad} x2={w - pad} y1={h - t * (h - 20)} y2={h - t * (h - 20)} stroke="#e2e8f0" />
          <text x={pad - 6} y={h - t * (h - 20) + 4} fontSize="11" textAnchor="end" fill="#94a3b8">{Math.round(max * t)}</text>
        </g>
      ))}
      {data.map((d, i) => {
        const bh = (d.count / max) * (h - 20);
        return (
          <g key={d.day}>
            <rect x={pad + i * bw + bw * 0.2} y={h - bh} width={bw * 0.6} height={bh} rx="3" fill="#3b82f6">
              <title>{`${d.day}: ${d.count}`}</title>
            </rect>
            {i % 2 === 0 && <text x={pad + i * bw + bw / 2} y={h + 16} fontSize="11" textAnchor="middle" fill="#94a3b8">{d.day.slice(5)}</text>}
          </g>
        );
      })}
    </svg>
  );
}
