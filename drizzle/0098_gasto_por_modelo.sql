-- El barrido de gasto real sumaba todo lo cobrado en la ventana del envío (vídeo 43: 410 en vez de 8).
-- Se borra lo que apuntó para que lo vuelva a apuntar emparejando por modelo, y los avisos que salieron de ahí.
UPDATE "generations" SET "credits_spent" = NULL, "credit_tx" = NULL WHERE "credit_tx" IS NOT NULL;--> statement-breakpoint
DELETE FROM "higgsfield_spend_alerts" WHERE "baseline" = false;
