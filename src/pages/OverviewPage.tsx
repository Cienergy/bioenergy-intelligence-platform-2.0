import { Link } from "react-router-dom";
import { useData } from "../lib/DataContext";
import { useSite } from "../lib/SiteContext";
import { PLATFORM_MODULES } from "../lib/modules";

function count(value: number | null | undefined) {
  return value == null ? "—" : value.toLocaleString("en-IN");
}

export function OverviewPage() {
  const { meta, ensureDataset } = useData();
  const { site } = useSite();
  const modules = PLATFORM_MODULES.filter((mod) => mod.id !== "overview");

  return (
    <div>
      <h1 className="text-[28px] font-semibold leading-tight tracking-tight text-[#004870] md:text-[40px]">
        Bioenergy Intelligence Platform<sup className="ml-1 text-base">TM</sup>
      </h1>
      <p className="mt-2 text-base text-[#3d5563]">Technology-driven decisions, from feedstock to carbon value</p>

      <div className="mt-6 grid gap-3 sm:mt-8 sm:grid-cols-2 sm:gap-4 xl:grid-cols-5">
        {modules.map((mod) => (
          <Link
            key={mod.id}
            to={mod.to}
            onMouseEnter={() => ensureDataset()}
            className="flex min-h-[88px] flex-col rounded-2xl bg-[#008a76] p-4 text-white shadow-[0_10px_24px_rgba(0,72,112,0.12)] transition hover:bg-[#007866] sm:min-h-[148px]"
          >
            <span className="text-xs font-semibold text-[#d7f6ef]">{String(modules.indexOf(mod) + 1).padStart(2, "0")}</span>
            <span className="mt-3 text-lg font-semibold leading-snug">{mod.title}</span>
          </Link>
        ))}
      </div>

      <dl className="mt-8 grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          ["States", count(meta?.stateCount)],
          ["Districts", count(meta?.districtCount)],
          ["Talukas", count(meta?.talukaCount)],
          ["CBG plants", count(meta?.plantCount)],
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl border border-[#e1e8eb] bg-white px-4 py-3">
            <dt className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#7b8d97]">{label}</dt>
            <dd className="mt-1 text-2xl font-semibold text-[#004870]">{value}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-6 rounded-xl bg-[#e7f6f3] px-4 py-3 text-sm text-[#004870]">
        <span className="font-semibold">Recommended next action. </span>
        {site
          ? `${site.label}, ${site.district} is the active site. Continue from feedstock through carbon on that catchment.`
          : "Complete feedstock catchment screening before locking the project site."}
      </div>
    </div>
  );
}
