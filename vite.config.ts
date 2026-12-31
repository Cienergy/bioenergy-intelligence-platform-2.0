import { defineConfig, type Connect, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
// @ts-expect-error no types for api/*.js
import { agroHandler } from "./api/agro.js";
// @ts-expect-error no types for api/*.js
import { bhuvanHandler } from "./api/bhuvan.js";
// @ts-expect-error no types for api/*.js
import { dataHandler } from "./api/data.js";
// @ts-expect-error no types for api/*.js
import { authHandler } from "./api/auth.js";
// @ts-expect-error no types for api/*.js
import { usersHandler } from "./api/users.js";

const API_ROUTES: [string, (req: unknown, res: unknown) => Promise<void>][] = [
  ["/api/agro", agroHandler],
  ["/api/bhuvan", bhuvanHandler],
  ["/api/data", dataHandler],
  ["/api/auth", authHandler],
  ["/api/users", usersHandler],
];

const apiMiddleware: Connect.NextHandleFunction = async (req, res, next) => {
  const url = req.url || "";
  const route = API_ROUTES.find(([prefix]) => url === prefix || url.startsWith(`${prefix}?`));
  if (!route) return next();
  try {
    await route[1](req, res);
  } catch (e) {
    res.statusCode = 500;
    res.end(String(e));
  }
};

function apiPlugin(): Plugin {
  return {
    name: "canopy-api",
    configureServer(server) {
      server.middlewares.use(apiMiddleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(apiMiddleware);
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), apiPlugin()],
  base: process.env.VITE_BASE || "/",
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (
            id.includes("node_modules/clsx/") ||
            id.includes("node_modules/tailwind-merge") ||
            id.includes("node_modules/react-dom/") ||
            id.includes("node_modules/react-router") ||
            id.includes("node_modules/react/") ||
            id.includes("node_modules/scheduler/")
          ) {
            return "react-vendor";
          }
          if (id.includes("node_modules/maplibre-gl")) return "maplibre";
        },
      },
    },
  },
});
