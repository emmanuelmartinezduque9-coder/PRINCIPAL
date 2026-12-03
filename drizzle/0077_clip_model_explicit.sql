-- null distingue ausencia de elección. No reinterpretar selecciones históricas ni trabajos aceptados.
ALTER TABLE "videos" ALTER COLUMN "clip_model" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "videos" ALTER COLUMN "clip_model" DROP DEFAULT;
