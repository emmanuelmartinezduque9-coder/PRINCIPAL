import { defineSchedule } from "@/jobs/registry";
import { cerebroSweep } from "@/server/videos/cerebro/ingesta";

/** Cada cuenta se renueva según su tipo y sus fallos consecutivos. */
defineSchedule("cerebro.barrido", "0 * * * *", () => cerebroSweep());
