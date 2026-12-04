"""Medidas del MP4 final para el revisor. Reutiliza Whisper y frases de doblar."""
import json
import sys
from doblar import tiene_audio, leer, whisper, frases, rms_db, Fallo


def revisar(fuente):
    if not tiene_audio(fuente):
        return dict(audio=False, silencio=True, frases=[])
    audio = leer(fuente)
    silencio = rms_db(audio) < -55
    modelo = whisper()
    if modelo is None:
        raise Fallo('Falta Whisper para revisar el vídeo terminado')
    return dict(audio=True, silencio=bool(silencio), frases=[] if silencio else frases(modelo, audio, vad=True))


if __name__ == '__main__':
    print(json.dumps(revisar(sys.argv[1]), ensure_ascii=False))
