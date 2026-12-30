import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL(".", import.meta.url)), "server-only": fileURLToPath(new URL("./test/server-only.ts", import.meta.url)) } },
  test: { environment: "node", pool: "threads", maxWorkers: 1, fileParallelism: false, include: ["**/*.test.ts", "**/*.test.tsx"], exclude: ["**/node_modules/**", "**/.next/**", "**/outputs/**"] },
});
