import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import glsl from "vite-plugin-glsl";

// https://vitejs.dev/config/
export default defineConfig(({ command }) => ({
  server: {
    host: true,
  },
  plugins: [react(), glsl()],
  base: command === "build" ? "/LUCK/" : "/",
}));
