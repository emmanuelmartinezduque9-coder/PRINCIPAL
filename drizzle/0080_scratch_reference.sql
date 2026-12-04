ALTER TABLE videos DROP CONSTRAINT videos_reference_status_valid;
--> statement-breakpoint
ALTER TABLE videos ADD CONSTRAINT videos_reference_status_valid CHECK (reference_status IN ('none', 'uploading', 'processing', 'ready', 'failed', 'not_required'));
--> statement-breakpoint
ALTER TABLE videos ADD CONSTRAINT videos_scratch_reference_valid CHECK (reference_status <> 'not_required' OR (kind = 'desde_cero' AND reference_media_id IS NULL AND reference_url IS NULL AND reference_storage_key IS NULL));
