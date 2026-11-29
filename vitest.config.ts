import { defineConfig } from "vitest/config";

// resolve.tsconfigPaths: "@/*" takma adını (alias) tsconfig.json'dan okuyarak
// testlerde de uygulama koduyla aynı import yollarını kullanmamızı sağlar
// (örn. "@/server/calc/invoice-calc").
export default defineConfig({
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "mobile/src/**/*.test.ts"],
  },
});
