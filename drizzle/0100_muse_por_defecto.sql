ALTER TABLE "videos" ALTER COLUMN "clip_model" SET DEFAULT 'muse_video_2_0';--> statement-breakpoint
ALTER TABLE "videos" ADD COLUMN "seedance_confirmed" boolean;
