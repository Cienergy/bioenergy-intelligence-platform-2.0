import type { CSSProperties } from "react";
import { NavLink, Outlet, Link, useLocation } from "react-router-dom";
import { useAuth } from "../lib/AuthContext";
import { useData } from "../lib/DataContext";
import { siteId, useSite } from "../lib/SiteContext";
import { moduleForPath, PLATFORM_MODULES } from "../lib/modules";
import { ErrorBoundary } from "./ErrorBoundary";
import { cn } from "../lib/utils";

export function Layout() {
  const { mode, setMode, ensureDataset } = useData();
  const { logout } = useAuth();
  const { pins, site, activateSite, unpinSite } = useSite();
  const { pathname } = useLocation();
  const active = moduleForPath(pathname);

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-[#f6f8f7] text-ink">
      <header className="no-print flex h-[52px] shrink-0 items-center justify-between border-b border-[#e1ebe8] bg-white px-4">
        <Link to="/" className="flex items-center gap-3">
          <span className="h-7 w-2.5 border border-[#76c943] bg-[#8dd255]" aria-hidden />
          <span aria-label="Cienergy" className="text-[26px] font-bold leading-none text-[#004870]">C<span className="text-[#8dd255]">i</span>energy</span>
          <span className="ml-2 hidden text-[10px] font-bold uppercase tracking-[0.15em] text-[#404040] sm:inline">
            Bioenergy Intelligence
          </span>
        </Link>
        <div className="flex min-w-0 items-center gap-3">
          {site ? (
            <div className="hidden min-w-0 items-center gap-2 rounded-full border border-[#e1ebe8] bg-[#f4f7f6] px-3 py-1 text-xs text-[#004870] md:flex" title={`${site.label}, ${site.district}, ${site.state}`}>
              <span className="max-w-[180px] truncate font-bold">{site.label}</span>
              <span className="text-[#647780]">{site.district}</span>
              <span className="text-[#647780]">{site.radiusKm} km</span>
            </div>
          ) : null}
          <div className="flex items-center rounded-lg border border-[#e1ebe8] bg-[#f4f7f6] p-0.5">
            <button
              type="button"
              className={cn("rounded-md px-3 py-1 text-xs font-bold", mode === "cbg" ? "bg-leaf text-white shadow-sm" : "text-muted hover:text-navy")}
              onClick={() => setMode("cbg")}
            >
              CBG
            </button>
            <button
              type="button"
              className={cn("rounded-md px-3 py-1 text-xs font-bold", mode === "pellet" ? "bg-leaf text-white shadow-sm" : "text-muted hover:text-navy")}
              onClick={() => setMode("pellet")}
            >
              Pellets
            </button>
          </div>
          <button type="button" className="rounded-md px-2 py-1 text-xs font-bold text-[#004870] hover:bg-[#f4f7f6]" onClick={() => void logout()}>
            Sign out
          </button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <aside className="no-print mb-3 ml-4 hidden w-[200px] shrink-0 flex-col rounded-[12px] border border-[#06466c] bg-[#004870] px-2.5 py-4 text-white shadow-deck md:flex">
          <nav className="flex flex-1 flex-col gap-2">
            {PLATFORM_MODULES.map((mod) => {
              const selected = active?.id === mod.id;
              return (
                <NavLink
                  key={mod.id}
                  to={mod.to}
                  end={mod.to === "/"}
                  onMouseEnter={() => mod.to !== "/" && ensureDataset()}
                  className={cn(
                    "relative flex items-center gap-2 overflow-hidden rounded-lg border border-transparent px-3 py-2.5 text-[13px] leading-tight text-white transition hover:bg-white/10",
                    selected && "border-[#17668a] bg-[#0b6c76] font-bold hover:bg-[#0b6c76]"
                  )}
                >
                  {selected ? <span className="absolute -inset-y-px -left-px w-[5px] bg-[#8dd255]" /> : null}
                  <span className={cn("text-[11px] font-bold", selected && "text-[#8dd255]")}>{mod.number}</span>
                  {mod.navLabel}
                </NavLink>
              );
            })}
          </nav>
          <div className="space-y-2 px-2 pb-1 text-[11px] text-[#a9c7d4]">
            {pins.map((pin) => {
              const id = siteId(pin);
              const on = site ? siteId(site) === id : false;
              return (
                <div key={id} className={cn("flex items-center justify-between gap-2 rounded-md px-2 py-1.5", on && "bg-white/10")}>
                  <button type="button" className="min-w-0 truncate text-left" onClick={() => activateSite(id)}>
                    <span className="block truncate">{on ? "Active · " : "Select · "}{pin.label}</span>
                    <span className="block truncate text-[10px] text-[#8fb4c4]">{pin.district} · {pin.radiusKm} km</span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Unpin ${pin.label}`}
                    className="grid h-6 w-6 shrink-0 place-items-center rounded text-sm"
                    onClick={() => unpinSite(id)}
                  >
                    ×
                  </button>
                </div>
              );
            })}
            <div>Cienergy CoE</div>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          {site ? (
            <div className="no-print truncate border-b border-[#e1ebe8] bg-[#f7faf9] px-3 py-1.5 text-xs text-[#004870] md:hidden">
              <span className="font-bold">{site.label}</span>
              <span className="text-[#647780]"> · {site.district} · {site.radiusKm} km</span>
            </div>
          ) : null}
          <nav className="no-print flex gap-2 overflow-x-auto border-b border-line bg-white px-3 py-2 md:hidden">
            {PLATFORM_MODULES.map((mod) => (
              <NavLink
                key={mod.id}
                to={mod.to}
                end={mod.to === "/"}
                className={({ isActive }) =>
                  cn("whitespace-nowrap rounded-md px-3 py-1 text-xs", isActive ? "bg-navy text-white" : "bg-mist text-navy")
                }
              >
                {mod.number} {mod.navLabel}
              </NavLink>
            ))}
          </nav>
          <main style={{ "--desk-header": "52px" } as CSSProperties} className="min-h-0 min-w-0 flex-1 overflow-auto px-4 pb-3 pt-1 md:px-6">
            <ErrorBoundary label="This page hit a problem" resetKey={pathname}>
              <Outlet />
            </ErrorBoundary>
          </main>
        </div>
      </div>
    </div>
  );
}
