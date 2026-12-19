-- «Sin canción» (19/12/2026): elegida a propósito en un vídeo por tomas; no se pregunta ni se pone música.
ALTER TABLE "videos" DROP CONSTRAINT "videos_audio_mode_valid";--> statement-breakpoint
ALTER TABLE "videos" DROP CONSTRAINT "videos_audio_mode_song";--> statement-breakpoint
ALTER TABLE "videos" ADD CONSTRAINT "videos_audio_mode_valid" CHECK ("videos"."audio_mode" in ('cancion', 'original', 'sin_cancion'));--> statement-breakpoint
ALTER TABLE "videos" ADD CONSTRAINT "videos_audio_mode_song" CHECK (("videos"."song_id" is null) = ("videos"."audio_mode" <> 'cancion'));
