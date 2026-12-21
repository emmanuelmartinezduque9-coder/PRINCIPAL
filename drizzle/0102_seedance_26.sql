ALTER TABLE "batch_products" DROP CONSTRAINT "batch_products_clip_model_valid";--> statement-breakpoint
ALTER TABLE "batch_products" ADD CONSTRAINT "batch_products_clip_model_valid" CHECK ("batch_products"."clip_model" is null or "batch_products"."clip_model" in ('auto', 'seedance_2_5', 'seedance_2_6', 'hf_mult_motion_control', 'hf_mult_replace_object', 'wan3_0_prime', 'happy_wan_prime', 'muse_video_2_0'));--> statement-breakpoint
ALTER TABLE "videos" DROP CONSTRAINT "videos_clip_model_valid";--> statement-breakpoint
ALTER TABLE "videos" ADD CONSTRAINT "videos_clip_model_valid" CHECK ("videos"."clip_model" in ('auto', 'seedance_2_5', 'seedance_2_6', 'hf_mult_motion_control', 'hf_mult_replace_object', 'wan3_0_prime', 'happy_wan_prime', 'muse_video_2_0'));
