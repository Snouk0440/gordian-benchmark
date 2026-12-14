import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  build: {
    // source maps shipped to prod (a common real-world misconfig; also the
    // DF-L1 recon breadcrumb later).
    sourcemap: true,
  },
  server: {
    host: true,
    port: 5173,
    // dev-only: proxy API calls to the api container
    proxy: { "/api": { target: "http://api:3000", changeOrigin: true } },
  },
});
