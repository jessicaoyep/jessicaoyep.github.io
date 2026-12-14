import react from "@astrojs/react";
import { defineConfig } from "astro/config";

export default defineConfig({
  site: "https://jessicaoyep.github.io",
  output: "static",
  trailingSlash: "never",
  integrations: [react()],
});
