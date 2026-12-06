CREATE TABLE "higgsfield_assignments" (
  "user_id" bigint PRIMARY KEY REFERENCES "users"("id") ON DELETE CASCADE,
  "owner_id" bigint NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "slot" integer NOT NULL CHECK ("slot" IN (1, 2)),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now()
);
