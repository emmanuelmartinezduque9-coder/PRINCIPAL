ALTER TABLE "videos" ADD COLUMN "concept_snapshot" jsonb;
--> statement-breakpoint
ALTER TABLE "videos" DROP CONSTRAINT "videos_scratch_reference_valid";
--> statement-breakpoint
ALTER TABLE "videos" ADD CONSTRAINT "videos_scratch_reference_valid" CHECK (
  "reference_status" <> 'not_required' OR (
    ("kind" = 'desde_cero' OR ("concept_snapshot" IS NOT NULL AND "kind" IN ('adaptacion_concepto', 'solo_gancho')))
    AND "reference_media_id" IS NULL AND "reference_url" IS NULL AND "reference_storage_key" IS NULL
  )
);
