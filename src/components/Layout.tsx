import { NavLink, Outlet, Link, useLocation } from "react-router-dom";
import { useData } from "../lib/DataContext";
import { siteId, useSite } from "../lib/SiteContext";
import { moduleForPath, PLATFORM_MODULES } from "../lib/modules";
import { ErrorBoundary } from "./ErrorBoundary";
import { cn } from "../lib/utils";

export function Layout() {
  const { mode, setMode, ensureDataset } = useData();
  const { pins, site, activateSite, unpinSite } = useSite();
  const { pathname } = useLocation();
  const active = moduleForPath(pathname);

  return (
    <div className="min-h-screen bg-[#f4f7f8] text-ink">
      <header className="no-print sticky top-0 z-40 flex h-[68px] items-center justify-between border-b border-[#e6ecef] bg-white px-5">
        <Link to="/" className="flex items-center gap-3">
          <span className="h-8 w-[7px] rounded-sm bg-[#7ac943]" aria-hidden />
          <span className="text-[22px] font-semibold tracking-tight text-[#004870]">Cienergy</span>
          <span className="hidden text-[11px] font-semibold uppercase tracking-[0.18em] text-[#7b8d97] sm:inline">
            Bioenergy Intelligence
          </span>
        </Link>
        <div className="flex items-center gap-3">
          <div className="flex items-center rounded-full border border-line bg-[#f7fafb] p-0.5">
            <button
              type="button"
              className={cn("rounded-full px-3 py-1 text-xs font-semibold", mode === "cbg" ? "bg-navy text-white" : "text-muted")}
              onClick={() => setMode("cbg")}
            >
              CBG
            </button>
            <button
              type="button"
              className={cn("rounded-full px-3 py-1 text-xs font-semibold", mode === "pellet" ? "bg-navy text-white" : "text-muted")}
              onClick={() => setMode("pellet")}
            >
              Pellets
            </button>
          </div>
          <span className="hidden text-xs text-[#9aa8b0] md:inline">Platform concept · MVP shell</span>
        </div>
      </header>

      <div className="flex min-h-[calc(100dvh-68px)]">
        <aside className="no-print sticky top-[68px] hidden h-[calc(100dvh-68px)] w-[228px] shrink-0 flex-col bg-[#004870] px-3 py-4 text-white md:flex">
          <nav className="flex flex-1 flex-col gap-1">
            {PLATFORM_MODULES.map((mod) => {
              const selected = active?.id === mod.id;
              return (
                <NavLink
                  key={mod.id}
                  to={mod.to}
                  end={mod.to === "/"}
                  onMouseEnter={() => mod.to !== "/" && ensureDataset()}
                  className={cn(
                    "relative rounded-lg px-3 py-2.5 text-[13px] leading-snug text-white/85 transition hover:bg-white/10",
                    selected && "bg-[#0b6c76] font-semibold text-white"
                  )}
                >
                  {selected ? <span className="absolute inset-y-2 left-0 w-[3px] rounded-full bg-[#7ac943]" /> : null}
                  <span className="mr-2 text-[11px] font-semibold text-[#7ac943]">{mod.number}</span>
                  {mod.navLabel}
                </NavLink>
              );
            })}
          </nav>
          <div className="space-y-2 px-2 pb-1 text-[11px] text-white/70">
            {pins.map((pin) => {
              const id = siteId(pin);
              const on = site ? siteId(site) === id : false;
              return (
                <div key={id} className={cn("flex items-center justify-between gap-2 rounded-md px-2 py-1", on && "bg-white/10")}>
                  <button type="button" className="truncate text-left" onClick={() => activateSite(id)}>
                    {pin.label}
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
            <div className="flex flex-wrap gap-x-3 gap-y-1 pt-1">
              <Link to="/compare" className="hover:text-white">
                Compare
              </Link>
              <Link to="/inventory" className="hover:text-white">
                Inventory
              </Link>
              <Link to="/ga" className="hover:text-white">
                GA
              </Link>
            </div>
            <div>Cienergy CoE</div>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <nav className="no-print flex gap-2 overflow-x-auto border-b border-line bg-white px-3 py-2 md:hidden">
            {PLATFORM_MODULES.map((mod) => (
              <NavLink
                key={mod.id}
                to={mod.to}
                end={mod.to === "/"}
                className={({ isActive }) =>
                  cn("whitespace-nowrap rounded-full px-3 py-1 text-xs", isActive ? "bg-navy text-white" : "bg-mist text-navy")
                }
              >
                {mod.number} {mod.navLabel}
              </NavLink>
            ))}
          </nav>
          <main className="min-w-0 flex-1 px-4 py-5 md:px-7">
            <ErrorBoundary label="This page hit a problem" resetKey={pathname}>
              <Outlet />
            </ErrorBoundary>
          </main>
        </div>
      </div>
    </div>
  );
}
