CREATE TABLE "competitor_style_cache" (
	"key" text PRIMARY KEY NOT NULL,
	"product_id" bigint NOT NULL,
	"fingerprint" text NOT NULL,
	"data" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "competitor_style_cache" ADD CONSTRAINT "competitor_style_cache_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;