import { defineConfig } from "vitest/config";

// Unit tests cover the React-Native-free logic in src/lib (Node environment).
export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    environment: "node",
  },
});
