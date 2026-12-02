import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      // Same @/ mapping as tsconfig.json, so route handlers and lib
      // modules can be imported in tests exactly as the app imports them.
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
});
