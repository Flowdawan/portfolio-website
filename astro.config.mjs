import { defineConfig } from "astro/config";

export default defineConfig({
  site: "https://deflow.at",
  build: { assets: "_app" },
  devToolbar: { enabled: false },
});
