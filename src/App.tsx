import { lazy, Suspense } from "react";
import { HashRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider, useAuth } from "./lib/AuthContext";
import { DataProvider } from "./lib/DataContext";
import { SiteProvider } from "./lib/SiteContext";
import { Layout } from "./components/Layout";
import { OverviewPage } from "./pages/OverviewPage";
import { FirstPasswordPage, LoginPage } from "./pages/LoginPage";
import "./index.css";

const FeedstockPage = lazy(() => import("./pages/FeedstockPage").then((m) => ({ default: m.FeedstockPage })));
const ScoringPage = lazy(() => import("./pages/ScoringPage").then((m) => ({ default: m.ScoringPage })));
const PlantConfigPage = lazy(() => import("./pages/PlantConfigPage").then((m) => ({ default: m.PlantConfigPage })));
const EconomicsPage = lazy(() => import("./pages/EconomicsPage").then((m) => ({ default: m.EconomicsPage })));
const CarbonMrvPage = lazy(() => import("./pages/CarbonMrvPage").then((m) => ({ default: m.CarbonMrvPage })));
const ComparePinsPage = lazy(() => import("./pages/ComparePinsPage").then((m) => ({ default: m.ComparePinsPage })));
const InventoryPage = lazy(() => import("./pages/InventoryPage").then((m) => ({ default: m.InventoryPage })));
const GaPage = lazy(() => import("./pages/GaPage").then((m) => ({ default: m.GaPage })));
const EarthworksPage = lazy(() => import("./pages/EarthworksPage").then((m) => ({ default: m.EarthworksPage })));

function RouteFallback() {
  return <div className="flex min-h-[40vh] items-center justify-center text-sm text-muted">Loading workspace…</div>;
}

function DeskApp() {
  const { state } = useAuth();
  if (state.status === "checking") {
    return <div className="flex min-h-screen items-center justify-center text-sm text-muted">Loading…</div>;
  }
  if (state.status === "signedOut") return <LoginPage configured={state.configured} />;
  if (state.user.mustChangePassword) return <FirstPasswordPage />;

  return (
    <DataProvider>
      <SiteProvider>
        <Suspense fallback={<RouteFallback />}>
          <Routes>
            <Route element={<Layout />}>
              <Route index element={<OverviewPage />} />
              <Route path="feedstock" element={<FeedstockPage />} />
              <Route path="scoring" element={<ScoringPage />} />
              <Route path="plant" element={<PlantConfigPage />} />
              <Route path="economics" element={<EconomicsPage />} />
              <Route path="carbon" element={<CarbonMrvPage />} />
              <Route path="compare" element={<ComparePinsPage />} />
              <Route path="inventory" element={<InventoryPage />} />
              <Route path="ga" element={<GaPage />} />
              <Route path="earthworks" element={<EarthworksPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        </Suspense>
      </SiteProvider>
    </DataProvider>
  );
}

export default function App() {
  return (
    <HashRouter>
      <AuthProvider>
        <DeskApp />
      </AuthProvider>
    </HashRouter>
  );
}
