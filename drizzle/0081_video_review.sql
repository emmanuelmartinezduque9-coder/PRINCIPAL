ALTER TABLE videos ADD COLUMN review jsonb;
--> statement-breakpoint
CREATE TABLE video_review_findings (
 id bigserial PRIMARY KEY,
 video_id bigint NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
 edit_run_id bigint NOT NULL REFERENCES edit_runs(id) ON DELETE CASCADE,
 tipo text NOT NULL, detalle text NOT NULL, reparar_en text NOT NULL,
 reparado boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX video_review_findings_video ON video_review_findings(video_id, edit_run_id);
