CREATE TABLE "chat_request_messages" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"request_id" bigint NOT NULL,
	"author" text NOT NULL,
	"user_id" bigint,
	"text" text NOT NULL,
	"files" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chat_author" CHECK ("chat_request_messages"."author" in ('usuario','chat'))
);
--> statement-breakpoint
CREATE TABLE "chat_requests" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"created_by" bigint NOT NULL,
	"product_id" bigint NOT NULL,
	"variant_id" bigint,
	"reference_url" text,
	"reference_file" jsonb,
	"instructions" text NOT NULL,
	"kind" text NOT NULL,
	"model" text NOT NULL,
	"audio_mode" text NOT NULL,
	"song_id" bigint,
	"status" text DEFAULT 'enviado' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"chat_read_message_id" bigint,
	"user_read_message_id" bigint,
	CONSTRAINT "chat_kind" CHECK ("chat_requests"."kind" in ('desde_cero','replicar','adaptar')),
	CONSTRAINT "chat_audio" CHECK ("chat_requests"."audio_mode" in ('cancion','original','decide_chat')),
	CONSTRAINT "chat_status" CHECK ("chat_requests"."status" in ('enviado','en_proceso','espera_respuesta','entregado','cancelado'))
);
--> statement-breakpoint
ALTER TABLE "chat_request_messages" ADD CONSTRAINT "chat_request_messages_request_id_chat_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."chat_requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_request_messages" ADD CONSTRAINT "chat_request_messages_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_requests" ADD CONSTRAINT "chat_requests_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_requests" ADD CONSTRAINT "chat_requests_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_requests" ADD CONSTRAINT "chat_requests_variant_id_product_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."product_variants"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_requests" ADD CONSTRAINT "chat_requests_song_id_songs_id_fk" FOREIGN KEY ("song_id") REFERENCES "public"."songs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "chat_request_id" ON "chat_request_messages" USING btree ("request_id","id");--> statement-breakpoint
CREATE INDEX "chat_status_id" ON "chat_requests" USING btree ("status","id");--> statement-breakpoint
CREATE INDEX "chat_creator_id" ON "chat_requests" USING btree ("created_by","id");