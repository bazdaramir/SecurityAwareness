import { useId, useMemo, useRef, useState } from "react";
import { monthLabel, pct } from "../lib/format";

/**
 * Minimal, dependency-free SVG charts following the dataviz method: one axis, thin marks, recessive grid,
 * legend for >= 2 series plus a sparing end-label, hover tooltip, and a table view for accessibility.
 */

export interface LineSeries {
  id: string;
  label: string;
  color: string;
  values: Array<number | null>;
}

export function LineChart({ labels, series, height = 220, format = (v: number) => pct(v), yMax = 1, caption }: {
  labels: string[];
  series: LineSeries[];
  height?: number;
  format?: (v: number) => string;
  yMax?: number;
  caption: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const [showTable, setShowTable] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const width = 640;
  const pad = { top: 12, right: 64, bottom: 26, left: 40 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const x = (i: number) => pad.left + (labels.length <= 1 ? innerW / 2 : (i / (labels.length - 1)) * innerW);
  const y = (v: number) => pad.top + innerH - (v / yMax) * innerH;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * yMax);
  const tableId = useId();

  const paths = series.map((s) => {
    let d = "";
    s.values.forEach((v, i) => {
      if (v === null) return;
      const prev = i > 0 ? s.values[i - 1] : null;
      d += `${prev === null || prev === undefined || d === "" ? "M" : "L"}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
    });
    return d;
  });

  const onMove = (event: React.MouseEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const px = ((event.clientX - rect.left) / rect.width) * width;
    const i = Math.round(((px - pad.left) / innerW) * (labels.length - 1));
    setHover(Math.max(0, Math.min(labels.length - 1, i)));
  };

  if (labels.length === 0) return <p className="muted small">No data for this period.</p>;

  return (
    <figure className="stack tight" style={{ margin: 0 }}>
      <div className="row between">
        {series.length > 1 ? (
          <div className="legend" aria-hidden>
            {series.map((s) => (
              <span key={s.id}>
                <span className="key" style={{ background: s.color }} />
                {s.label}
              </span>
            ))}
          </div>
        ) : (
          <span />
        )}
        <button className="btn ghost small" onClick={() => setShowTable((v) => !v)} aria-controls={tableId} aria-expanded={showTable}>
          {showTable ? "Show chart" : "Show table"}
        </button>
      </div>
      {showTable ? (
        <div className="table-wrap" id={tableId}>
          <table className="data">
            <caption className="sr-only">{caption}</caption>
            <thead>
              <tr>
                <th>Period</th>
                {series.map((s) => (
                  <th key={s.id} className="num">
                    {s.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {labels.map((l, i) => (
                <tr key={l}>
                  <td>{l}</td>
                  {series.map((s) => (
                    <td key={s.id} className="num">
                      {s.values[i] === null ? "—" : format(s.values[i]!)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="chart" ref={ref}>
          <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={caption} onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
            {ticks.map((t) => (
              <g key={t}>
                <line className={t === 0 ? "axisline" : "gridline"} x1={pad.left} x2={width - pad.right} y1={y(t)} y2={y(t)} />
                <text className="tick" x={pad.left - 8} y={y(t) + 4} textAnchor="end">
                  {format(t)}
                </text>
              </g>
            ))}
            {labels.map((l, i) =>
              labels.length <= 8 || i % Math.ceil(labels.length / 8) === 0 || i === labels.length - 1 ? (
                <text key={l} className="tick" x={x(i)} y={height - 6} textAnchor="middle">
                  {l}
                </text>
              ) : null,
            )}
            {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={pad.top} y2={pad.top + innerH} stroke="var(--baseline)" strokeWidth={1} />}
            {series.map((s, si) => (
              <g key={s.id}>
                <path d={paths[si]} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                {s.values.map((v, i) =>
                  v !== null && (i === lastIndex(s.values) || hover === i) ? (
                    <circle key={i} cx={x(i)} cy={y(v)} r={4} fill={s.color} stroke="var(--surface)" strokeWidth={2} />
                  ) : null,
                )}
              </g>
            ))}
            {series.length <= 4 &&
              series.map((s) => {
                const li = lastIndex(s.values);
                if (li < 0) return null;
                return (
                  <text key={s.id} x={x(li) + 8} y={y(s.values[li]!) + 4} fontSize={11} fill="var(--ink-2)">
                    {format(s.values[li]!)}
                  </text>
                );
              })}
          </svg>
          {hover !== null && (
            <div className="tooltip" style={{ left: `${Math.min(70, (x(hover) / width) * 100)}%`, top: 8 }}>
              <div style={{ fontWeight: 600, marginBottom: 4 }}>{labels[hover]}</div>
              {series.map((s) => (
                <div key={s.id} className="row between">
                  <span className="row" style={{ gap: 6 }}>
                    <span className="key" style={{ display: "inline-block", width: 10, height: 3, background: s.color, borderRadius: 2 }} />
                    {s.label}
                  </span>
                  <strong className="tabular">{s.values[hover] === null ? "—" : format(s.values[hover]!)}</strong>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </figure>
  );
}

function lastIndex(values: Array<number | null>): number {
  for (let i = values.length - 1; i >= 0; i--) if (values[i] !== null) return i;
  return -1;
}

export const monthLabels = (months: string[]) => months.map(monthLabel);

/** Horizontal bars for a single measure (e.g., unsafe-decision share by cue). */
export function BarList({ items, format = (v: number) => pct(v), max = 1, caption }: {
  items: Array<{ id: string; label: string; value: number | null; note?: string }>;
  format?: (v: number) => string;
  max?: number;
  caption: string;
}) {
  const [hover, setHover] = useState<string | null>(null);
  return (
    <div className="stack tight" role="list" aria-label={caption}>
      {items.map((item) => (
        <div key={item.id} role="listitem" className="stack tight" style={{ gap: 3 }} onMouseEnter={() => setHover(item.id)} onMouseLeave={() => setHover(null)}>
          <div className="row between small">
            <span>{item.label}</span>
            <span className="tabular secondary">
              {item.value === null ? "—" : format(item.value)}
              {item.note && hover === item.id ? <span className="muted xsmall"> · {item.note}</span> : null}
            </span>
          </div>
          <div style={{ height: 10, background: "var(--surface-sunken)", borderRadius: 4 }}>
            <div
              style={{
                width: `${Math.max(0, Math.min(1, (item.value ?? 0) / max)) * 100}%`,
                height: "100%",
                background: "var(--series-1)",
                borderRadius: 4,
                opacity: hover && hover !== item.id ? 0.55 : 1,
              }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

const LEVEL_KEYS = ["emerging", "developing", "proficient", "strong"] as const;
const LEVEL_NAMES: Record<(typeof LEVEL_KEYS)[number], string> = { emerging: "Emerging", developing: "Developing", proficient: "Proficient", strong: "Strong" };

/** 100% stacked bar of skill levels (ordinal ramp, 2px surface gaps, legend + tooltip). */
export function LevelDistribution({ rows }: { rows: Array<{ id: string; label: string; levels: Record<(typeof LEVEL_KEYS)[number], number> }> }) {
  const [hover, setHover] = useState<{ row: string; level: string } | null>(null);
  return (
    <div className="stack">
      <div className="legend">
        {LEVEL_KEYS.map((k, i) => (
          <span key={k}>
            <span className="swatch" style={{ background: `var(--level-${i + 1})` }} />
            {LEVEL_NAMES[k]}
          </span>
        ))}
      </div>
      {rows.map((row) => {
        const total = LEVEL_KEYS.reduce((sum, k) => sum + row.levels[k], 0);
        return (
          <div key={row.id} className="stack tight" style={{ gap: 3 }}>
            <div className="row between small">
              <span>{row.label}</span>
              <span className="xsmall muted tabular">{total} assessed</span>
            </div>
            <div style={{ display: "flex", gap: 2, height: 12, position: "relative" }}>
              {LEVEL_KEYS.map((k, i) =>
                row.levels[k] > 0 ? (
                  <div
                    key={k}
                    onMouseEnter={() => setHover({ row: row.id, level: k })}
                    onMouseLeave={() => setHover(null)}
                    title={`${LEVEL_NAMES[k]}: ${row.levels[k]} (${pct(row.levels[k] / total)})`}
                    style={{
                      flex: row.levels[k],
                      background: `var(--level-${i + 1})`,
                      borderRadius: i === 0 || LEVEL_KEYS.slice(0, i).every((p) => row.levels[p] === 0) ? "4px 0 0 4px" : undefined,
                      opacity: hover && (hover.row !== row.id || hover.level !== k) && hover.row === row.id ? 0.6 : 1,
                    }}
                  />
                ) : null,
              )}
              {hover?.row === row.id && (
                <div className="tooltip" style={{ top: 16, left: 0 }}>
                  <strong>{LEVEL_NAMES[hover.level as (typeof LEVEL_KEYS)[number]]}</strong>: {row.levels[hover.level as (typeof LEVEL_KEYS)[number]]} learners (
                  {pct(row.levels[hover.level as (typeof LEVEL_KEYS)[number]] / total)})
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Step history of a single skill's level over time (ordinal y). */
export function LevelHistory({ points, history }: { points?: Array<{ level: string; at: string }>; history?: Array<{ level: string; at: string }> }) {
  const pts = points ?? history ?? [];
  const rank: Record<string, number> = { insufficient_evidence: 0, emerging: 1, developing: 2, proficient: 3, strong: 4 };
  const evidenced = useMemo(() => pts.filter((p) => p && rank[p.level] !== undefined && rank[p.level] > 0), [pts]);
  if (evidenced.length < 2) return <span className="xsmall muted">—</span>;
  const w = 160;
  const h = 34;
  const x = (i: number) => 4 + (i / (evidenced.length - 1)) * (w - 8);
  const y = (r: number) => h - 4 - ((r - 1) / 3) * (h - 8);
  let d = "";
  evidenced.forEach((p, i) => {
    const r = rank[p.level] ?? 0;
    d += i === 0 ? `M${x(i)},${y(r)}` : `H${x(i)}V${y(r)}`;
  });
  const last = evidenced.at(-1)!;
  return (
    <svg width={w} height={h} role="img" aria-label={`Level history: ${evidenced.map((p) => p.level).join(", ")}`}>
      <line x1={0} x2={w} y1={h - 4} y2={h - 4} stroke="var(--grid)" />
      <path d={d} fill="none" stroke="var(--series-1)" strokeWidth={2} strokeLinejoin="round" />
      <circle cx={x(evidenced.length - 1)} cy={y(rank[last.level] ?? 0)} r={4} fill="var(--series-1)" stroke="var(--surface)" strokeWidth={2} />
    </svg>
  );
}
