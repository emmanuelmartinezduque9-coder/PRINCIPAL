CREATE TABLE "approved_examples" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"source_key" text NOT NULL,
	"stage" text NOT NULL,
	"outcome" text NOT NULL,
	"reason" text,
	"video_id" bigint NOT NULL,
	"product_id" bigint NOT NULL,
	"batch_id" bigint,
	"generation_id" bigint,
	"result_id" bigint,
	"edit_run_id" bigint,
	"card_kind" text NOT NULL,
	"note" text,
	"adaptation" text,
	"prompt" text NOT NULL,
	"references" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"model" text,
	"settings" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"song_id" bigint,
	"variant_id" bigint,
	"scene_types" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"card" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"case_status" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "approved_examples_source_key_unique" UNIQUE("source_key"),
	CONSTRAINT "approved_examples_stage_valid" CHECK ("approved_examples"."stage" in ('imagen', 'clip', 'montaje')),
	CONSTRAINT "approved_examples_outcome_valid" CHECK ("approved_examples"."outcome" in ('aprobado', 'rechazado')),
	CONSTRAINT "approved_examples_case_valid" CHECK ("approved_examples"."case_status" is null or ("approved_examples"."stage" = 'montaje' and "approved_examples"."outcome" = 'aprobado' and "approved_examples"."case_status" in ('propuesto', 'creado', 'descartado')))
);
--> statement-breakpoint
ALTER TABLE "video_analyses" ADD COLUMN "example_ids" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "approved_examples" ADD CONSTRAINT "approved_examples_video_id_videos_id_fk" FOREIGN KEY ("video_id") REFERENCES "public"."videos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "approved_examples_product_stage" ON "approved_examples" USING btree ("product_id","stage");