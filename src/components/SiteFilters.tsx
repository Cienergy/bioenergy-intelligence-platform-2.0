import { useMemo, useState, type ReactNode } from "react";
import { cn } from "../lib/utils";

export function PageHeading({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="mb-4">
      <h1 className="text-[26px] font-semibold leading-tight tracking-tight text-[#004870] md:text-[32px]">{title}</h1>
      <p className="mt-1 text-sm text-[#5d7380]">{subtitle}</p>
    </div>
  );
}

export function FilterBar({ children }: { children: ReactNode }) {
  return <div className="mb-5 flex flex-wrap items-end gap-3 border-b border-[#e6ecef] pb-4">{children}</div>;
}

export function FilterField({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={cn("flex min-w-[160px] flex-1 flex-col gap-1", className)}>
      <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#7b8d97]">{label}</span>
      {children}
    </label>
  );
}

export const selectClass =
  "h-10 w-full rounded-md border border-[#d5dee3] bg-[#f7f9fa] px-3 text-sm text-[#123044] outline-none focus:border-[#00a78e]";

export function ActionButton({
  children,
  onClick,
  disabled,
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="h-10 shrink-0 rounded-md bg-[#00a78e] px-5 text-sm font-semibold text-white transition hover:bg-[#00967f] disabled:cursor-not-allowed disabled:opacity-50"
    >
      {children}
    </button>
  );
}

export function KpiCard({
  value,
  label,
  detail,
  tone = 0,
  active,
  onClick,
}: {
  value: string;
  label: string;
  detail?: string;
  tone?: number;
  active?: boolean;
  onClick?: () => void;
}) {
  const tones = ["bg-[#02594c]", "bg-[#0b7d6c]", "bg-[#00a38c]", "bg-[#00c8ab]", "bg-[#00e2c2] text-[#004870]"];
  const darkText = tone >= 4;
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex min-h-[84px] w-full flex-col justify-center rounded-lg px-4 py-3 text-left shadow-sm md:min-h-[116px]",
        tones[Math.min(tone, tones.length - 1)],
        darkText ? "text-[#004870]" : "text-white",
        active && "ring-2 ring-[#004870] ring-offset-2"
      )}
    >
      <div className="text-base font-semibold leading-snug tabular-nums">{value}</div>
      <div className={cn("mt-1 text-xs", darkText ? "text-[#004870]/80" : "text-white/90")}>{label}</div>
      {detail ? <div className={cn("mt-0.5 text-[11px]", darkText ? "text-[#004870]/70" : "text-white/75")}>{detail}</div> : null}
    </button>
  );
}

export function DataTable({
  headers,
  rows,
  total,
  numeric = [],
  filterable = false,
}: {
  headers: string[];
  rows: string[][];
  total?: string[];
  numeric?: number[];
  filterable?: boolean;
}) {
  const [filters, setFilters] = useState<Record<number, string>>({});
  const [open, setOpen] = useState<number | null>(null);
  const numericSet = useMemo(() => new Set(numeric), [numeric]);
  const visible = rows.filter((row) =>
    headers.every((_, index) => {
      const chosen = filters[index];
      return !chosen || row[index] === chosen;
    })
  );
  const applied = Object.entries(filters)
    .filter(([, value]) => value)
    .map(([index, value]) => `${headers[Number(index)]}: ${value}`);

  return (
    <div>
      {applied.length ? (
        <div className="mb-2 text-[11px] text-[#5d7380]">Filtered by {applied.join(" · ")}</div>
      ) : null}
      <div className="max-h-[520px] overflow-auto rounded-lg border border-[#d7dee3] bg-white">
        <table className="min-w-full text-xs">
          <thead className="sticky top-0 bg-[#00a78e] text-white">
            <tr>
              {headers.map((header, index) => (
                <th
                  key={header}
                  className={cn("whitespace-nowrap px-3 py-2 font-semibold", numericSet.has(index) ? "text-center" : "text-left")}
                >
                  <span className="inline-flex items-center gap-1">
                    {header}
                    {filterable ? (
                      <button
                        type="button"
                        aria-label={`Filter ${header}`}
                        className="rounded px-1 text-[10px] text-white/80 hover:bg-white/15"
                        onClick={() => setOpen(open === index ? null : index)}
                      >
                        ▾
                      </button>
                    ) : null}
                  </span>
                  {filterable && open === index ? (
                    <select
                      className="mt-1 block w-full rounded border border-white/30 bg-white px-1 py-0.5 text-[11px] font-normal text-[#123044]"
                      value={filters[index] || ""}
                      onChange={(e) => {
                        setFilters((current) => ({ ...current, [index]: e.target.value }));
                        setOpen(null);
                      }}
                    >
                      <option value="">All</option>
                      {[...new Set(rows.map((row) => row[index]).filter(Boolean))].sort().map((value) => (
                        <option key={value}>{value}</option>
                      ))}
                    </select>
                  ) : null}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 ? (
              <tr>
                <td className="px-3 py-6 text-muted" colSpan={headers.length}>
                  No rows in this catchment.
                </td>
              </tr>
            ) : (
              visible.map((row, index) => (
                <tr key={index} className={index % 2 ? "bg-[#f4f7f8]" : "bg-white"}>
                  {row.map((cell, cellIndex) => (
                    <td
                      key={cellIndex}
                      className={cn(
                        "whitespace-nowrap px-3 py-2 text-[#123044]",
                        numericSet.has(cellIndex) && "text-center tabular-nums",
                        cell === "—" && "text-center text-[10px] text-[#9aa8b0]"
                      )}
                    >
                      {cell}
                    </td>
                  ))}
                </tr>
              ))
            )}
            {total ? (
              <tr className="bg-[#5d6b73] text-white">
                {total.map((cell, index) => (
                  <td
                    key={index}
                    className={cn("whitespace-nowrap px-3 py-2 font-semibold", numericSet.has(index) && "text-center tabular-nums")}
                  >
                    {cell}
                  </td>
                ))}
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function NeedSite({ text }: { text: string }) {
  return <div className="rounded-lg border border-dashed border-line bg-white px-5 py-10 text-center text-sm text-muted">{text}</div>;
}
