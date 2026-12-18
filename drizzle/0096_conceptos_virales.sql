CREATE TABLE "viral_concepts" (
  "id" serial PRIMARY KEY NOT NULL,
  "owner_user_id" bigint NOT NULL,
  "name" text NOT NULL,
  "notes" text,
  "reference_urls" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "active" boolean DEFAULT true NOT NULL,
  "position" integer DEFAULT 0 NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX "viral_concepts_owner_order_idx" ON "viral_concepts" ("owner_user_id", "position", "id");
