import { Link } from "react-router-dom";
import { useData } from "../lib/DataContext";
import { PLATFORM_MODULES } from "../lib/modules";

export function OverviewPage() {
  const { ensureDataset } = useData();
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
            <span className="text-xs font-semibold text-[#d7f6ef]">{mod.number}</span>
            <span className="mt-3 text-lg font-semibold leading-snug">{mod.title}</span>
          </Link>
        ))}
      </div>
    </div>
  );
}
