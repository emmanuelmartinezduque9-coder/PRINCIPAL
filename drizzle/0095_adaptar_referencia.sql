ALTER TABLE "videos" DROP CONSTRAINT "videos_kind_valid";--> statement-breakpoint
ALTER TABLE "videos" ADD CONSTRAINT "videos_kind_valid" CHECK ("videos"."kind" in ('replicar', 'adaptacion_concepto', 'solo_gancho', 'desde_cero', 'adaptar_referencia'));--> statement-breakpoint
ALTER TABLE "video_analyses" DROP CONSTRAINT "video_analyses_kind_valid";--> statement-breakpoint
ALTER TABLE "video_analyses" ADD CONSTRAINT "video_analyses_kind_valid" CHECK ("video_analyses"."kind" in ('replicar', 'adaptacion_concepto', 'solo_gancho', 'desde_cero', 'adaptar_referencia'));--> statement-breakpoint
ALTER TABLE products ADD COLUMN body_recipe text;--> statement-breakpoint
ALTER TABLE videos ADD COLUMN post_description text;--> statement-breakpoint
UPDATE products SET body_recipe = 'sacar la máquina del congelador hacia la cámara, congelada y con escarcha → echar los ingredientes de una receta con sentido (Oreo, vainilla, M&M''s…) → tapa y encender → quitar la tapa y enseñar el helado → cuchara. En primera persona en la cama o el sofá navideño, salvo que la tarjeta pida otro sitio.' WHERE name ILIKE '%EisWerk%';--> statement-breakpoint
UPDATE products SET body_recipe = 'el bolso doblado → desdoblarlo → enseñarlo → volver a doblarlo → colgarlo con el mosquetón en un segundo bolso.' WHERE name ILIKE '%TaschenKniff%';
