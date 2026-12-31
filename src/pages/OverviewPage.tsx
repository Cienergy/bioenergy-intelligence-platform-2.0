import { useState } from "react";
import { Link } from "react-router-dom";
import { useData } from "../lib/DataContext";
import { PLATFORM_MODULES } from "../lib/modules";
import { cn } from "../lib/utils";

export function OverviewPage() {
  const { ensureDataset } = useData();
  const [marked, setMarked] = useState("feedstock");
  const modules = PLATFORM_MODULES.filter((mod) => mod.id !== "overview");

  return (
    <div className="fit-page text-[#004870] md:px-2 md:pt-4">
      <h1 className="text-3xl font-bold leading-tight tracking-tight md:text-[44px]">
        Bioenergy Intelligence Platform<sup className="text-xl md:text-2xl">TM</sup>
      </h1>
      <p className="mt-2 text-base text-[#3d6574] md:text-lg">Technology-driven decisions, from feedstock to carbon value</p>

      <div className="mt-8 grid gap-4 sm:grid-cols-2 md:my-auto md:py-8 lg:grid-cols-5">
        {modules.map((mod, index) => (
          <div key={mod.id} className="relative">
            <Link
              to={mod.to}
              onMouseEnter={() => {
                ensureDataset();
                setMarked(mod.id);
              }}
              onFocus={() => setMarked(mod.id)}
              className={cn(
                "flex h-full min-h-[88px] flex-col rounded-[18px] border p-4 text-white shadow-deck transition hover:-translate-y-0.5 hover:shadow-[0_10px_24px_rgb(0_72_112/0.16)] lg:min-h-[170px]",
                index % 2 ? "border-[#0b6c76] bg-[#00a38c]" : "border-[#0b6c76] bg-[#008a76]"
              )}
            >
              <span className="text-xs font-bold">{mod.number}</span>
              <span className="mt-3 text-[15px] font-bold leading-tight">{mod.title}</span>
            </Link>
            {marked === mod.id ? (
              <svg viewBox="0 0 32 26" className="absolute -bottom-12 left-1/2 hidden h-7 w-8 -translate-x-1/2 lg:block" aria-hidden>
                <path d="M16 1 31 25H1Z" fill="#8dd255" stroke="#3fa119" />
              </svg>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}
