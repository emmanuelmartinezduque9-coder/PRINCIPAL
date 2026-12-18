ALTER TABLE "generations" ADD COLUMN "credit_tx" jsonb;--> statement-breakpoint
CREATE TABLE "higgsfield_spend_alerts" (
  "video_id" bigint PRIMARY KEY NOT NULL REFERENCES "videos"("id") ON DELETE cascade,
  "credits" integer NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "notified_at" timestamptz,
  "baseline" boolean DEFAULT false NOT NULL
);--> statement-breakpoint
-- Los vídeos que ya pasaban de 100 créditos antes de activar el aviso quedan apuntados como avisados:
-- así no llega una avalancha de avisos antiguos. Misma regla que `cargoDe` (gastos-higgsfield.ts).
INSERT INTO "higgsfield_spend_alerts" ("video_id", "credits", "notified_at", "baseline")
SELECT video_id, sum(gastado)::int, now(), true FROM (
  SELECT video_id, CASE WHEN credits_spent IS NOT NULL THEN credits_spent WHEN status = 'done' THEN quoted_credits ELSE 0 END AS gastado FROM generations
  UNION ALL
  SELECT video_id, CASE WHEN credits_spent IS NOT NULL THEN credits_spent WHEN status = 'done' THEN quoted_credits ELSE 0 END FROM dubs
) t GROUP BY video_id HAVING sum(gastado) > 100;
