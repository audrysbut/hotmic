import { defineConfig, type PluginOption } from "vite";
import preact from "@preact/preset-vite";
import tailwindcss from "@tailwindcss/vite";
import basicSsl from "@vitejs/plugin-basic-ssl";

// Relative base works for GitHub Pages project sites, user sites and local dev
// alike — safe because routing is query-param only (/?c=CODE), never path-based.
const plugins: PluginOption[] = [preact(), tailwindcss()];

// `bun run dev:lan` enables a self-signed HTTPS server so real phones on the
// LAN can use getUserMedia (insecure origins are blocked by browsers).
if (process.env.LAN) plugins.push(basicSsl());

export default defineConfig({
  base: process.env.VITE_BASE_PATH ?? "./",
  plugins,
  // `host: true` exposes the dev server on the LAN so phones/other machines
  // can reach it (use `bun run dev:lan` when the browser needs HTTPS, e.g.
  // getUserMedia on a phone).
  server: { host: true, port: 4200 },
  preview: { host: true, port: 4200 },
});
