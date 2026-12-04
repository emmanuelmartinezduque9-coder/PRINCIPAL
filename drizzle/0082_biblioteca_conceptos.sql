CREATE TABLE "concept_templates" (
  "id" text PRIMARY KEY NOT NULL,
  "family" text NOT NULL,
  "name" text NOT NULL,
  "type" text NOT NULL,
  "version" text NOT NULL,
  "prompt_hash" text NOT NULL,
  "original_prompt" text NOT NULL,
  "source_account" text,
  "owner_id" bigint REFERENCES "users"("id"),
  "definition" jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "concept_templates_type_check" CHECK ("type" in ('gancho', 'cuerpo', 'secuencia')),
  CONSTRAINT "concept_templates_version_check" CHECK ("id" = "version"),
  CONSTRAINT "concept_templates_owner_check" CHECK ("source_account" is not null or "owner_id" is null)
);
--> statement-breakpoint
CREATE INDEX "concept_templates_family_idx" ON "concept_templates" ("family");
--> statement-breakpoint
CREATE INDEX "concept_templates_owner_idx" ON "concept_templates" ("owner_id");
