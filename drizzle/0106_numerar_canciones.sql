-- Todas las canciones llevan número (Emmanuel, 30/12/2026): con él se pide «la canción 74» al corregir una edición.
-- Las que ya lo tenían lo conservan; las demás siguen por orden de llegada, primero las normales y luego las personalizadas.
WITH "pendientes" AS (
  SELECT "id", row_number() OVER (ORDER BY ('canciones-personalizadas' = ANY("sections")), "created_at", "id") AS "orden"
  FROM "songs" WHERE "number" IS NULL
)
UPDATE "songs" SET "number" = (SELECT coalesce(max("number"), 0) FROM "songs") + "pendientes"."orden"
FROM "pendientes" WHERE "songs"."id" = "pendientes"."id";
--> statement-breakpoint
CREATE FUNCTION songs_assign_number() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.number IS NULL THEN
    -- Dos canciones que llegan a la vez no pueden llevarse el mismo número.
    PERFORM pg_advisory_xact_lock(hashtext('songs_assign_number'));
    SELECT coalesce(max(number), 0) + 1 INTO NEW.number FROM songs;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER songs_number_on_insert BEFORE INSERT ON "songs" FOR EACH ROW EXECUTE FUNCTION songs_assign_number();
