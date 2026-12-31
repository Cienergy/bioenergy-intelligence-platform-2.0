export type PlatformModule = {
  id: string;
  number: string;
  title: string;
  navLabel: string;
  subtitle: string;
  to: string;
  match: string[];
};

export const PLATFORM_MODULES: PlatformModule[] = [
  {
    id: "overview",
    number: "00",
    title: "Overview",
    navLabel: "Overview",
    subtitle: "Technology-driven decisions, from feedstock to carbon value",
    to: "/",
    match: ["/"],
  },
  {
    id: "feedstock",
    number: "01",
    title: "Feedstock & Location Intelligence",
    navLabel: "Feedstock & Location Intelligence",
    subtitle: "Assess Tehsil-level biomass supply, competition and demand",
    to: "/feedstock",
    match: ["/feedstock", "/ga"],
  },
  {
    id: "scoring",
    number: "02",
    title: "Location Scoring",
    navLabel: "Location Scoring",
    subtitle: "Balance feedstock availability, delivered cost, biofuel offtake and infrastructure access",
    to: "/scoring",
    match: ["/scoring", "/compare"],
  },
  {
    id: "plant",
    number: "03",
    title: "Plant Configuration",
    navLabel: "Plant Configuration",
    subtitle: "Select process configurations against feedstock and operating conditions",
    to: "/plant",
    match: ["/plant", "/inventory", "/earthworks"],
  },
  {
    id: "economics",
    number: "04",
    title: "Project Economics",
    navLabel: "Project economics",
    subtitle: "Scenario-led economics with transparent assumptions and sensitivities",
    to: "/economics",
    match: ["/economics"],
  },
  {
    id: "carbon",
    number: "05",
    title: "Carbon & MRV",
    navLabel: "Carbon & MRV",
    subtitle: "",
    to: "/carbon",
    match: ["/carbon"],
  },
];

export function moduleForPath(pathname: string) {
  if (pathname === "/") return PLATFORM_MODULES[0];
  return PLATFORM_MODULES.find((mod) => mod.match.some((path) => path !== "/" && (pathname === path || pathname.startsWith(`${path}/`))));
}
