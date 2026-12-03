-- null distingue ausencia de elección en adaptación; los demás vídeos conservan el default de main.
ALTER TABLE "videos" ALTER COLUMN "clip_model" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "videos" ALTER COLUMN "clip_model" SET DEFAULT 'hf_mult_motion_control';
