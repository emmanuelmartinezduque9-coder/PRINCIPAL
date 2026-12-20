CREATE TABLE panel_conceptos (
  id bigserial primary key,
  codigo text not null,
  url text not null,
  nombre text not null,
  idea text not null,
  grupo text not null,
  original text,
  gancho_s real,
  despues text,
  texto_original text,
  video_key text,
  portada_key text,
  link_media_id bigint,
  estado text not null,
  error text,
  created_by bigint not null,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (created_by,codigo),
  unique (created_by,url)
);
--> statement-breakpoint
CREATE TABLE panel_angulos (
  usuario bigint not null,
  producto_id bigint not null,
  texto text not null,
  updated_at timestamptz not null default now(),
  unique (usuario,producto_id)
);
--> statement-breakpoint
CREATE TABLE panel_pedidos (
  id bigserial primary key,
  usuario bigint not null,
  producto_id bigint not null,
  producto text not null,
  variante_id bigint,
  variante text not null,
  angulo text not null,
  tienda text not null,
  nota text not null,
  conceptos jsonb not null,
  estado text not null,
  batch_id bigint,
  clave text not null,
  automatico boolean not null,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (usuario,clave),
  check (estado in ('nuevo','en_marcha','entregado','cancelado'))
);
--> statement-breakpoint
CREATE TABLE panel_videos (
  id bigserial primary key,
  slug text not null,
  producto_id bigint,
  cuenta text not null,
  titulo text not null,
  descripcion text not null,
  nota text not null,
  video_key text not null,
  portada_key text not null,
  tamano bigint not null,
  duracion_ms integer not null,
  version integer not null,
  huella text not null,
  created_by bigint not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (slug)
);
--> statement-breakpoint
CREATE TABLE panel_descargas (
  usuario bigint not null,
  elemento text not null,
  version integer not null,
  updated_at timestamptz not null default now(),
  unique (usuario,elemento)
);
