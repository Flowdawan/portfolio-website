import { defineConfig } from "astro/config";

export default defineConfig({
  site: "https://deflow.at",
  // One small page: styles inside it save the browser a round trip before the first paint.
  build: { assets: "_app", inlineStylesheets: "always" },
  devToolbar: { enabled: false },
});
