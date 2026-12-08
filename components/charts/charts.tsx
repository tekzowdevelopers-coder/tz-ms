"use client";

import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

// Validated categorical order (blue, orange, aqua): passes CVD separation on white.
// Orange and aqua are below 3:1 contrast, so every chart ships a legend, tooltip and table view.
export const SERIES_COLORS = ["#257de0", "#f47230", "#00b894"] as const;
const GRID = "#eef0f4";
const AXIS = "#94a3b8";

export type SeriesDef = { key: string; label: string };
type Row = Record<string, string | number>;

const compact = (v: number) =>
  new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 1 }).format(v);
const INR = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });

/** Formats are named, not functions, so server components can pass them to these client charts. */
export type ValueFormat = "number" | "inr";
const FORMATS: Record<ValueFormat, { value: (v: number) => string; axis: (v: number) => string }> = {
  number: { value: (v) => v.toLocaleString("en-IN"), axis: compact },
  inr: { value: (v) => INR.format(v), axis: (v) => `₹${compact(v)}` },
};

function ChartTooltip({
  active,
  payload,
  label,
  format,
}: {
  active?: boolean;
  payload?: { name?: string; value?: number; color?: string }[];
  label?: string;
  format: (v: number) => string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg">
      <p className="mb-1 font-medium text-slate-700">{label}</p>
      {payload.map((p) => (
        <p key={p.name} className="flex items-center gap-2 text-slate-600">
          <span className="h-2 w-2 rounded-full" style={{ background: p.color }} />
          {p.name}: <span className="font-medium text-slate-800 tabular-nums">{format(Number(p.value ?? 0))}</span>
        </p>
      ))}
    </div>
  );
}

function DataTable({ data, xKey, series, format }: { data: Row[]; xKey: string; series: SeriesDef[]; format: (v: number) => string }) {
  return (
    <details className="mt-2 text-xs">
      <summary className="cursor-pointer text-slate-400 hover:text-slate-600">View as table</summary>
      <div className="mt-2 overflow-x-auto">
        <table className="table">
          <thead>
            <tr>
              <th>{xKey}</th>
              {series.map((s) => <th key={s.key} className="text-right!">{s.label}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data.map((r) => (
              <tr key={String(r[xKey])}>
                <td>{r[xKey]}</td>
                {series.map((s) => <td key={s.key} className="text-right tabular-nums">{format(Number(r[s.key] ?? 0))}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

/** Grouped column chart (≤3 series). Thin bars with rounded data-ends, single baseline. */
export function ColumnChart({
  data,
  xKey,
  series,
  height = 260,
  valueFormat = "number",
}: {
  data: Row[];
  xKey: string;
  series: SeriesDef[];
  height?: number;
  valueFormat?: ValueFormat;
}) {
  const { value: format, axis: formatAxis } = FORMATS[valueFormat];
  return (
    <div>
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} barGap={2} barCategoryGap="28%" margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke={GRID} />
            <XAxis dataKey={xKey} tickLine={false} axisLine={{ stroke: GRID }} tick={{ fill: AXIS, fontSize: 12 }} />
            <YAxis tickLine={false} axisLine={false} tick={{ fill: AXIS, fontSize: 12 }} tickFormatter={formatAxis} width={48} />
            <Tooltip cursor={{ fill: "#f1f5f9" }} content={<ChartTooltip format={format} />} />
            {series.length > 1 && <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, color: "#475569" }} />}
            {series.map((s, i) => (
              <Bar key={s.key} dataKey={s.key} name={s.label} fill={SERIES_COLORS[i]} radius={[4, 4, 0, 0]} maxBarSize={24} />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <DataTable data={data} xKey={xKey} series={series} format={format} />
    </div>
  );
}

/** Line chart for change over time (≤3 series): 2px lines, 8px end markers on hover. */
export function TrendChart({
  data,
  xKey,
  series,
  height = 260,
  valueFormat = "number",
}: {
  data: Row[];
  xKey: string;
  series: SeriesDef[];
  height?: number;
  valueFormat?: ValueFormat;
}) {
  const { value: format, axis: formatAxis } = FORMATS[valueFormat];
  return (
    <div>
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke={GRID} />
            <XAxis dataKey={xKey} tickLine={false} axisLine={{ stroke: GRID }} tick={{ fill: AXIS, fontSize: 12 }} />
            <YAxis tickLine={false} axisLine={false} tick={{ fill: AXIS, fontSize: 12 }} tickFormatter={formatAxis} width={48} />
            <Tooltip cursor={{ stroke: "#cbd5e1" }} content={<ChartTooltip format={format} />} />
            {series.length > 1 && <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, color: "#475569" }} />}
            {series.map((s, i) => (
              <Line
                key={s.key}
                type="monotone"
                dataKey={s.key}
                name={s.label}
                stroke={SERIES_COLORS[i]}
                strokeWidth={2}
                dot={false}
                activeDot={{ r: 5, stroke: "#fff", strokeWidth: 2 }}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <DataTable data={data} xKey={xKey} series={series} format={format} />
    </div>
  );
}
