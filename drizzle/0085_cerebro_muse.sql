-- Cerebro de productos en la base (07/12/2026): los documentos del repositorio y los aprendizajes que
-- apuntan Muse, Claude o Emmanuel. Es conocimiento, nunca reglas del motor. Y el concepto de Muse de cada vídeo.
CREATE TABLE "cerebro_documentos" (
  "nombre" text PRIMARY KEY CHECK ("nombre" IN ('README', 'metodo', 'productos', 'arquetipos', 'diario')),
  "contenido" text NOT NULL,
  "sha256" text NOT NULL,
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "cerebro_aprendizajes" (
  "id" bigserial PRIMARY KEY,
  "fecha" date NOT NULL,
  "producto" text NOT NULL CHECK (char_length("producto") BETWEEN 1 AND 200),
  "nicho" text CHECK ("nicho" IS NULL OR char_length("nicho") BETWEEN 1 AND 200),
  "resultado" text NOT NULL CHECK ("resultado" IN ('funciono', 'no_funciono', 'observacion')),
  "que" text NOT NULL CHECK (char_length("que") BETWEEN 1 AND 4000),
  "por_que" text NOT NULL CHECK (char_length("por_que") BETWEEN 1 AND 4000),
  "cifras" text CHECK ("cifras" IS NULL OR char_length("cifras") <= 4000),
  "enlaces" text[] NOT NULL DEFAULT '{}'::text[],
  "fuente" text NOT NULL CHECK ("fuente" IN ('Muse', 'Claude', 'Emmanuel')),
  "created_at" timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX "cerebro_aprendizajes_fecha" ON "cerebro_aprendizajes" ("fecha" DESC, "id" DESC);
--> statement-breakpoint
CREATE TABLE "muse_conceptos" (
  "video_id" bigint PRIMARY KEY REFERENCES "videos"("id") ON DELETE CASCADE,
  "batch_id" bigint NOT NULL REFERENCES "batches"("id") ON DELETE CASCADE,
  "concepto" jsonb NOT NULL,
  "descripcion_post" text,
  "created_at" timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX "muse_conceptos_batch" ON "muse_conceptos" ("batch_id");
