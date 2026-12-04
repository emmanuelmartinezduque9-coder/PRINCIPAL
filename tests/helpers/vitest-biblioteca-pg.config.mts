import { defineConfig } from "vitest/config";
import path from "node:path";
export default defineConfig({
 resolve: { alias: { "@": path.resolve(process.cwd(), "src") } },
 test: { environment: "node", include: ["tests/biblioteca-conceptos-pg.test.ts", "tests/flujo-automatico.test.ts"], globalSetup: ["tests/helpers/global-setup.ts"], fileParallelism: false, testTimeout: 20000, hookTimeout: 60000 }
});
