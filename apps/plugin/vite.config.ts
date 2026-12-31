import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { viteSingleFile } from "vite-plugin-singlefile";

export default defineConfig({
  plugins: [
    react({
      babel: {
        babelrc: false,
        configFile: false,
        root: process.cwd(),
      },
    }),
    viteSingleFile(),
  ],
  build: {
    outDir: "dist/app",
    emptyOutDir: true,
    target: "esnext",
    cssCodeSplit: false,
    assetsInlineLimit: 100000000,
    rollupOptions: {
      input: "index.html",
    },
  },
});
