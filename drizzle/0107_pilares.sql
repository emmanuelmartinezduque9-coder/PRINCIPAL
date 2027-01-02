CREATE TABLE pilares (
  id bigserial PRIMARY KEY, usuario bigint NOT NULL, clave text UNIQUE,
  pedido jsonb NOT NULL, cuenta text NOT NULL, titulo text NOT NULL, detalle text NOT NULL,
  estado text NOT NULL DEFAULT 'en_cola', error text, elemento text, version integer, lote_id bigint,
  intento integer NOT NULL DEFAULT 0, actualizado timestamptz NOT NULL DEFAULT now(),
  fecha timestamptz NOT NULL DEFAULT now()
);
