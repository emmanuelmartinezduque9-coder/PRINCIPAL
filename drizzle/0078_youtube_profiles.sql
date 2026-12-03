ALTER TABLE "social_accounts" DROP CONSTRAINT "social_accounts_network";
--> statement-breakpoint
ALTER TABLE "social_accounts" ADD CONSTRAINT "social_accounts_network" CHECK ("social_accounts"."network" in ('instagram','tiktok','facebook','youtube'));
--> statement-breakpoint
ALTER TABLE "social_posts" DROP CONSTRAINT "social_posts_network";
--> statement-breakpoint
ALTER TABLE "social_posts" ADD CONSTRAINT "social_posts_network" CHECK ("social_posts"."network" in ('instagram','tiktok','facebook','youtube'));
