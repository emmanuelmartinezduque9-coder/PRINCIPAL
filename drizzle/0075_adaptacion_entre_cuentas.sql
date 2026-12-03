ALTER TABLE "videos" ADD COLUMN "adapted_from" jsonb;
--> statement-breakpoint
CREATE TABLE "video_adaptation_sources" (
  "id" bigserial PRIMARY KEY NOT NULL,
  "video_id" bigint NOT NULL,
  "source_video_id" bigint NOT NULL,
  "operation" text NOT NULL,
  "snapshot" jsonb NOT NULL,
  "snapshot_sha256" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "video_adaptation_sources_operation" CHECK ("operation" in ('misma_cuenta_otro_mercado', 'otra_variante', 'otro_producto', 'idea_nueva'))
);
--> statement-breakpoint
ALTER TABLE "video_adaptation_sources" ADD CONSTRAINT "video_adaptation_sources_video_id_videos_id_fk" FOREIGN KEY ("video_id") REFERENCES "public"."videos"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "video_adaptation_sources_video" ON "video_adaptation_sources" USING btree ("video_id");
--> statement-breakpoint
CREATE FUNCTION video_adaptation_source_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'La procedencia de una adaptación es inmutable';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER video_adaptation_sources_no_update BEFORE UPDATE ON "video_adaptation_sources" FOR EACH ROW EXECUTE FUNCTION video_adaptation_source_immutable();
--> statement-breakpoint
CREATE FUNCTION video_adapted_from_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.adapted_from IS NOT NULL AND NEW.adapted_from IS DISTINCT FROM OLD.adapted_from THEN
    RAISE EXCEPTION 'La procedencia de una adaptación es inmutable';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER videos_adapted_from_no_update BEFORE UPDATE ON "videos" FOR EACH ROW EXECUTE FUNCTION video_adapted_from_immutable();
