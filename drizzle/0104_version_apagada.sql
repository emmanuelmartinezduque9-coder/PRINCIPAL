-- La versión apagada de un producto del que solo se subió la foto encendida (30/12/2026).
ALTER TABLE "product_brand_assets" DROP CONSTRAINT "product_brand_assets_kind_valid";--> statement-breakpoint
ALTER TABLE "product_brand_assets" ADD CONSTRAINT "product_brand_assets_kind_valid" CHECK ("product_brand_assets"."kind" in ('marca', 'logo_web', 'caja', 'apagado'));
