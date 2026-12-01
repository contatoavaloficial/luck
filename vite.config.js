import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import glsl from "vite-plugin-glsl";

// https://vitejs.dev/config/
export default defineConfig(({ command, isPreview }) => ({
  server: {
    host: true,
    watch: {
      ignored: ["**/lakers-short-sleeve.fbx"],
    },
  },
  plugins: [react(), glsl()],
  // GitHub Pages publica em /LUCK/; o "npm run preview" usa o mesmo caminho.
  base: command === "build" || isPreview ? "/LUCK/" : "/",
}));
