import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import glsl from "vite-plugin-glsl";

// https://vitejs.dev/config/
export default defineConfig(({ command, isPreview }) => ({
  server: {
    host: true,
    watch: {
      ignored: ["**/scripts/fonte/**"],
    },
  },
  plugins: [react(), glsl()],
  // Pixel da Meta (src/pixel.js): ID vem da Vercel no build; vazio = pixel desligado.
  define: {
    // Sem variável, o site oficial (produção na Vercel) usa o pixel "Aval - Site"; testes locais ficam sem pixel.
    __META_PIXEL_ID__: JSON.stringify(
      (process.env.META_PIXEL_ID || process.env.VITE_META_PIXEL_ID || (process.env.VERCEL_ENV === "production" ? "2363346627845938" : "")).trim(),
    ),
  },
  // Na Vercel o site fica na raiz do domínio. No GitHub Pages ele fica em /LUCK/
  // (o "npm run preview" usa o mesmo caminho).
  base: process.env.VERCEL ? "/" : command === "build" || isPreview ? "/LUCK/" : "/",
}));
