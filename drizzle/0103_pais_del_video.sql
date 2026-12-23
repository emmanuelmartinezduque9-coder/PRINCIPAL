-- País elegido al activar «Traducción» en el lote (23/12/2026). null: el país y el idioma del producto.
ALTER TABLE "videos" ADD COLUMN "target_country" text;--> statement-breakpoint
ALTER TABLE "videos" ADD CONSTRAINT "videos_target_country_valid" CHECK ("videos"."target_country" is null or "videos"."target_country" in ('DE', 'FR', 'IT', 'AT', 'CH', 'US'));
