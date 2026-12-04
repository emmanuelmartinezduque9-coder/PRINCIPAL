import { defineConfig } from "vitest/config";
import path from "node:path";
export default defineConfig({
  resolve: { alias: { "@": path.resolve(process.cwd(), "src") } },
  test: { environment: "node", include: [
    "tests/biblioteca-conceptos.test.ts", "tests/biblioteca-conceptos-uso.test.ts",
    "tests/batch-draft.test.ts", "tests/batch-pickers.test.ts", "tests/desde-cero.test.ts", "tests/tramos.test.ts",
    "tests/adaptacion-seedance-audio.test.ts", "tests/adaptacion-audio-montaje.test.ts",
    "tests/dialogue-fallback.test.ts", "tests/audio-propio.test.ts",
  ] },
});
