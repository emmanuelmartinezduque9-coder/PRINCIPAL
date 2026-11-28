ALTER TABLE "videos" DROP CONSTRAINT "videos_kind_valid";--> statement-breakpoint
ALTER TABLE "videos" ADD CONSTRAINT "videos_kind_valid" CHECK ("videos"."kind" in ('replicar', 'adaptacion_concepto', 'solo_gancho', 'desde_cero'));--> statement-breakpoint
ALTER TABLE "video_analyses" DROP CONSTRAINT "video_analyses_kind_valid";--> statement-breakpoint
ALTER TABLE "video_analyses" ADD CONSTRAINT "video_analyses_kind_valid" CHECK ("video_analyses"."kind" in ('replicar', 'adaptacion_concepto', 'solo_gancho', 'desde_cero'));
