ALTER TABLE "higgsfield_assignments" DROP CONSTRAINT IF EXISTS "higgsfield_assignments_slot_check";--> statement-breakpoint
ALTER TABLE "higgsfield_assignments" DROP CONSTRAINT IF EXISTS "higgsfield_assignments_slot";--> statement-breakpoint
ALTER TABLE "higgsfield_assignments" ADD CONSTRAINT "higgsfield_assignments_slot" CHECK ("slot" >= 1);
