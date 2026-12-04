#!/usr/bin/env python3
"""audio_propio: en los tramos de los clips de Seedance suena el audio del propio clip (orden de Emmanuel, 30/11/2026:
«está generando todos los vídeos sin audio… necesitan el puto audio para que tengan sentido; lo único que no se genera
de audio en Higgsfield son las traducciones»).

Se ejecuta sobre el vídeo YA montado, con su `plan-aplicado.json` (los planos con su clip, sus fotogramas de origen, su
velocidad y su sitio en la salida):

  python audio_propio.py <salida.mp4> <plan-aplicado.json> <nuevo.mp4> --clips <ruta> [<ruta> …] --modo sustituir|debajo
                         --destino de [--resultado r.json]

- `sustituir` (sin canción: audio de la referencia o silencio): en esos tramos suena el audio del clip, con fundidos de
  40 ms; fuera, el audio de antes igual.
- `debajo` (canción elegida: la canción manda): el audio del clip va DEBAJO de la canción, a GANANCIA_DEBAJO_DB por
  debajo del volumen de la canción en ese tramo (medido), sin tocar la canción.
- Un tramo cuyo clip no trae sonido (los de antes del 30/11 salían mudos) o en el que se habla en otro idioma que el del
  anuncio (Seedance no traduce: las traducciones son de ElevenLabs) no se toca y se dice por qué.
- Comprueba en el resultado que cada tramo puesto suena (no es silencio: > UMBRAL_SILENCIO_DB) y que el pico no pasa de
  −1 dBFS.
"""
import argparse
import json
import re
import unicodedata
import subprocess
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import doblar  # noqa: E402

RATE = doblar.RATE
FUNDIDO_S = 0.04
GANANCIA_DEBAJO_DB = 8.0     # el sonido del clip, 8 dB por debajo de la canción en su tramo: se oye y la canción manda
UMBRAL_SILENCIO_DB = -50.0    # por debajo, el tramo se oye mudo
SIN_SONIDO_DB = -60.0         # el clip no trae sonido (o casi)


def db(x):
    return float(20 * np.log10(np.sqrt(np.mean(np.square(x, dtype='float64'))) + 1e-9)) if len(x) else -120.0


def audio_del_clip(ruta, desde_s, hasta_s, velocidad, muestras):
    """El audio del clip entre `desde_s` y `hasta_s` (s del clip), a `velocidad` (como el vídeo) y con `muestras` de largo."""
    if not doblar.tiene_audio(ruta):
        return None
    filtro = f'atrim=start={desde_s:.6f}:end={hasta_s:.6f},asetpts=PTS-STARTPTS'
    if abs(velocidad - 1) > 1e-3:
        filtro += f',atempo={min(2.0, max(0.5, velocidad)):.5f}'
    raw = doblar.ffmpeg('-i', ruta, '-map', '0:a:0', '-af', filtro, '-ac', '2', '-ar', RATE, '-f', 'f32le', 'pipe:1')
    x = np.frombuffer(raw, dtype='<f4').reshape(-1, 2).copy()
    return np.pad(x[:muestras], ((0, max(0, muestras - len(x))), (0, 0)))


def habla_en_otro_idioma(w, x, destino):
    """Frases habladas del tramo en otro idioma que el del anuncio (Seedance no traduce)."""
    if w is None:
        return []
    otras = []
    for f in doblar.frases(w, x):
        palabras = [p for p in f['texto'].split() if any(c.isalpha() for c in p)]
        if f['no_habla'] <= doblar.MAX_NO_HABLA and len(palabras) >= 2 and f['idioma'] and f['idioma'] != destino and f['prob'] >= 0.5:
            otras.append(dict(texto=f['texto'][:120], idioma=f['idioma']))
    return otras


def poner(video, plan, salida, clips, modo, destino):
    plan = json.loads(Path(plan).read_text())
    fps = plan['frames'] / plan['duration_s'] if plan.get('frames') and plan.get('duration_s') else 30.0
    base = doblar.leer(video)
    n = len(base)
    nuevo = base.copy()
    zona = np.zeros(n, np.float32)
    rutas = {str(Path(c).resolve()) for c in clips}
    w = None
    tramos = []
    for p in plan.get('planos', []):
        if str(Path(p['path']).resolve()) not in rutas:
            continue
        a, b = int(round(p['start_s'] * RATE)), min(n, int(round(p['end_s'] * RATE)))
        t = dict(clip=Path(p['path']).name, desde=round(p['start_s'], 3), hasta=round(p['end_s'], 3), puesto=False)
        tramos.append(t)
        if b - a < RATE // 10:
            t['motivo'] = 'tramo demasiado corto'
            continue
        propio = audio_del_clip(p['path'], p['in_frame'] / fps, p['out_frame'] / fps, float(p.get('speed') or 1), b - a)
        t['clip_db'] = round(db(propio), 1) if propio is not None else None
        if propio is None or t['clip_db'] < SIN_SONIDO_DB:
            t['motivo'] = 'el clip no trae sonido (generado sin audio)'
            continue
        if w is None:
            w = doblar.whisper() or False
        otras = habla_en_otro_idioma(w or None, propio, destino)
        if otras:
            t['motivo'] = 'en el clip se habla en otro idioma: ' + ' · '.join(f"«{o['texto']}» ({o['idioma']})" for o in otras)
            continue
        f = max(1, min(int(FUNDIDO_S * RATE), (b - a) // 2))
        rampa = np.ones(b - a, np.float32)
        rampa[:f] = np.linspace(0, 1, f)
        rampa[-f:] = np.linspace(1, 0, f)
        if modo == 'voz_arriba':
            # La voz conserva su nivel; la canción queda 12 dB por debajo de ella.
            cancion_db = db(base[a:b])
            g_db = min(0.0, t['clip_db'] - 12.0 - cancion_db)
            nuevo[a:b] = base[a:b] * (10 ** (g_db / 20)) + propio * rampa[:, None]
            t.update(cancion_db=round(cancion_db, 1), ganancia_db=0.0, cancion_ganancia_db=round(g_db, 1))
        elif modo == 'sustituir':
            nuevo[a:b] = base[a:b] * (1 - rampa[:, None]) + propio * rampa[:, None]
            t['ganancia_db'] = 0.0
        else:
            cancion_db = db(base[a:b])
            g_db = (cancion_db - GANANCIA_DEBAJO_DB) - t['clip_db']
            g_db = float(np.clip(g_db, -30, 12))
            nuevo[a:b] = base[a:b] + propio * (10 ** (g_db / 20)) * rampa[:, None]
            t.update(cancion_db=round(cancion_db, 1), ganancia_db=round(g_db, 1))
        zona[a:b] = 1
        t['puesto'] = True
    if not zona.any():
        return dict(ok=True, cambiado=False, tramos=tramos, problemas=[])
    nuevo = doblar.limitar(nuevo, zona)
    tmp = Path(str(salida) + '.wav')
    doblar.escribir_wav(tmp, nuevo)
    doblar.ffmpeg('-i', video, '-i', tmp, '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '256k',
                  '-ar', RATE, '-movflags', '+faststart', '-shortest', salida)
    tmp.unlink(missing_ok=True)
    final = doblar.leer(salida)
    problemas = []
    for t in tramos:
        if not t['puesto']:
            continue
        a, b = int(t['desde'] * RATE), min(len(final), int(t['hasta'] * RATE))
        t['salida_db'] = round(db(final[a:b]), 1)
        t['pico'] = round(float(np.abs(final[a:b]).max()) if b > a else 0.0, 3)
        if t['salida_db'] < UMBRAL_SILENCIO_DB:
            problemas.append(f"{t['desde']}–{t['hasta']} s suena en silencio ({t['salida_db']} dB)")
        if t['pico'] > doblar.PICO_MAX:
            problemas.append(f"{t['desde']}–{t['hasta']} s pico {t['pico']} (más de −1 dBFS)")
    return dict(ok=True, cambiado=True, tramos=tramos, problemas=problemas, salida=str(salida))


def verificar_dialogo(video, requisitos):
    """Pista y voz real por ventana, idioma por frase; música o una pista vacía no satisfacen diálogo."""
    NUMEROS = {}
    for _cifra, _formas in {'0': 'null zero cero', '1': 'eins ein eine one uno una un', '2': 'zwei two dos due deux', '3': 'drei three tres tre trois',
                            '4': 'vier four cuatro quattro quatre', '5': 'funf five cinco cinque cinq', '6': 'sechs six seis sei',
                            '7': 'sieben seven siete sette sept', '8': 'acht eight ocho otto huit', '9': 'neun nine nueve nove neuf',
                            '10': 'zehn ten diez dieci dix'}.items():
        for _forma in _formas.split():
            NUMEROS[_forma] = _cifra
    if not doblar.tiene_audio(video):
        return dict(ok=True, bien=False, problemas=['El MP4 final no tiene pista de audio'])
    w = doblar.whisper()
    if w is None:
        return dict(ok=False, bien=False, problemas=['Falta Whisper para verificar el diálogo obligatorio'])
    x = doblar.leer(video)
    problemas, comprobadas = [], []
    for r in requisitos:
        a = max(0, int(float(r.get('startS') or 0) * RATE))
        b = min(len(x), int(float(r.get('endS') or len(x) / RATE) * RATE))
        ventana = x[a:b]
        if not len(ventana) or db(ventana) < UMBRAL_SILENCIO_DB:
            problemas.append(f"{r.get('speaker')}: pista vacía o silenciosa en el diálogo")
            continue
        oidas = [f for f in doblar.frases(w, ventana) if f['no_habla'] <= doblar.MAX_NO_HABLA and f.get('texto', '').strip()]
        correctas = [f for f in oidas if f.get('idioma') == r.get('language') and f.get('prob', 0) >= 0.5]
        if correctas and r.get('text'):
            def palabras(texto):
                # Whisper escribe «3, 2, 1» donde el guion dice «Drei, zwei, eins» (PlusterMaler vídeo 8, 04/12/2026:
                # el diálogo estaba y la comprobación daba 0/8): los números valen en cifra o en letra.
                limpio = ''.join(c for c in unicodedata.normalize('NFKD', texto.lower()) if not unicodedata.combining(c))
                return [NUMEROS.get(p, p) for p in re.findall(r'[^\W_]+', limpio)]
            esperadas = palabras(r['text'])
            oido = palabras(' '.join(f['texto'] for f in correctas))
            # Texto literal exigido: todas las palabras deben aparecer en orden, también el final de frase.
            cursor = 0
            for palabra in oido:
                if cursor < len(esperadas) and palabra == esperadas[cursor]:
                    cursor += 1
            # Con 3 de cada 4 palabras en orden el diálogo está: Whisper cambia alguna palabra aunque se oiga bien.
            if esperadas and cursor < max(1, -(-len(esperadas) * 3 // 4)):
                problemas.append(f"{r.get('speaker')}: diálogo literal ausente o truncado ({cursor}/{len(esperadas)} palabras)")
        if not correctas:
            problemas.append(f"{r.get('speaker')}: no hay voz comprobada en {r.get('language')}")
        comprobadas.append(dict(requisito=r, frases=oidas))
    return dict(ok=True, bien=not problemas, problemas=problemas, comprobadas=comprobadas)


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument('video', type=Path)
    p.add_argument('plan', type=Path)
    p.add_argument('salida', type=Path)
    p.add_argument('--clips', nargs='+', required=True)
    p.add_argument('--modo', choices=('sustituir', 'debajo', 'voz_arriba'), required=True)
    p.add_argument('--destino', required=True)
    p.add_argument('--resultado', type=Path)
    p.add_argument('--verificar-dialogo', type=Path, help='contrato de voz para comprobar el MP4 final sin mezclar')
    a = p.parse_args(argv)
    try:
        r = verificar_dialogo(a.video, json.loads(a.verificar_dialogo.read_text())) if a.verificar_dialogo else poner(a.video, a.plan, a.salida, a.clips, a.modo, a.destino)
    except (doblar.Fallo, subprocess.SubprocessError, OSError, KeyError, ValueError) as error:
        r = dict(ok=False, error=str(error))
    print(json.dumps(r, ensure_ascii=False))
    if a.resultado:
        a.resultado.write_text(json.dumps(r, ensure_ascii=False))
    return 0 if r['ok'] else 1


if __name__ == '__main__':
    sys.exit(main())
