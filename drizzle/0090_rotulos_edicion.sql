ALTER TABLE "link_media" ADD COLUMN IF NOT EXISTS "edit_captions" jsonb;
--> statement-breakpoint
ALTER TABLE "videos" ADD COLUMN IF NOT EXISTS "auto_edit_texts" jsonb;
--> statement-breakpoint
ALTER TABLE "videos" ALTER COLUMN "auto_edit_texts" SET DEFAULT '{}'::jsonb;
