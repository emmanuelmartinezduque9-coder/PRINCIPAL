-- Cerebro de Muse (07/12/2026): cualquier documento de `cerebro-productos/*.md`, no solo los cinco del método.
-- El nombre es el del archivo sin `.md`: letras, números y guiones, hasta 80 caracteres.
ALTER TABLE "cerebro_documentos" DROP CONSTRAINT IF EXISTS "cerebro_documentos_nombre_check";
ALTER TABLE "cerebro_documentos" ADD CONSTRAINT "cerebro_documentos_nombre_valido" CHECK ("nombre" ~ '^[A-Za-z0-9][A-Za-z0-9-]{0,79}$');
