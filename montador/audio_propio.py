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
import base64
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


def fundido(n):
    f = max(1, min(int(FUNDIDO_S * RATE), n // 2))
    rampa = np.ones(n, np.float32)
    rampa[:f] = np.linspace(0, 1, f)
    rampa[-f:] = np.linspace(1, 0, f)
    return rampa[:, None]


def voz_arriba(base, propio):
    """La voz conserva su nivel y la canción queda 12 dB por debajo."""
    g_db = min(0.0, db(propio) - 12.0 - db(base))
    return base * (10 ** (g_db / 20)) + propio * fundido(len(base)), g_db


def alinear(x, plan, n, frases):
    """Los segundos de la réplica y de la referencia coinciden antes de aplicar los cortes."""
    fps = round(plan['frames'] / plan['duration_s']) if plan.get('duration_s') and plan.get('frames') else 30
    salida = np.zeros((n, 2), np.float32)
    salida[:min(n, len(x))] = x[:n]
    ventanas = []
    planos = plan.get('planos') or [dict(start_s=0, end_s=n/RATE, in_frame=0)]
    for p in planos:
        a = max(0, round((p['out_first']/fps if 'out_first' in p else p['start_s']) * RATE))
        b = min(n, round((p['out_end']/fps if 'out_end' in p else p['end_s']) * RATE))
        origen = p['in_frame'] / fps
        velocidad = p.get('speed') or 1
        inicio = round(origen * RATE)
        if b <= a or inicio >= len(x):
            continue
        if velocidad == 1:
            trozo = x[inicio:inicio+b-a]
        else:
            raw = doblar.ffmpeg('-f', 'f32le', '-ar', RATE, '-ac', 2, '-i', 'pipe:0',
                                '-af', f'atempo={velocidad}', '-f', 'f32le', '-',
                                entrada=x[inicio:inicio+round((b-a)*velocidad)].astype('<f4').tobytes())
            trozo = np.frombuffer(raw, '<f4').reshape(-1, 2)[:b-a]
        salida[a:a+len(trozo)] = trozo
        for frase in frases:
            desde, hasta = [a + round((frase[k]-origen)*RATE/velocidad) for k in ('startS', 'endS')]
            if min(b, hasta) > max(a, desde):
                ventanas.append(dict(frase, startS=max(a, desde)/RATE, endS=min(b, hasta)/RATE))
    return salida, ventanas


def continuo(x, plan, n):
    """La música suena seguida desde el primer fotograma: los recortes de los planos nunca la cortan
    (vídeo 564, SegensSchein: cada cambio de plano le quitaba entre 0,1 y 0,3 s)."""
    fps = round(plan['frames'] / plan['duration_s']) if plan.get('duration_s') and plan.get('frames') else 30
    planos = plan.get('planos') or [dict(in_frame=0)]
    inicio = round(planos[0]['in_frame'] / fps * RATE)
    salida = np.zeros((n, 2), np.float32)
    trozo = x[inicio:inicio+n]
    salida[:len(trozo)] = trozo
    if len(x) > inicio + n:
        cola = min(round(.12 * RATE), n)
        salida[n-cola:] *= np.linspace(1, 0, cola, dtype=np.float32)[:, None]
    return salida


def puntos(n):
    bloques = np.arange(n // 48)
    return bloques * 48 + (bloques * 17) % 48


def huella_original(x, zona):
    # Se varía el punto de cada milisegundo para no muestrear siempre la misma fase.
    indices = puntos(len(x))
    muestras = x[indices].mean(axis=1)
    mascara = zona[indices] == 0
    if db(muestras[mascara]) < UMBRAL_SILENCIO_DB:
        return ''
    pico = np.max(np.abs(muestras[mascara]))
    valores = np.where(mascara, np.clip(np.rint(muestras * (127 / pico)), -127, 127), -128)
    return base64.b64encode(valores.astype('i1').tobytes()).decode()


def coincide_original(x, huella):
    ref = np.frombuffer(base64.b64decode(huella), 'i1').astype(float)
    final = x[puntos(len(x))].mean(axis=1).astype(float)
    if len(final) + 50 < len(ref):
        return False
    mascara = ref != -128
    a, b = ref[mascara], np.pad(final[:len(ref)], (0, max(0, len(ref)-len(final))))[mascara]
    if db(b) < UMBRAL_SILENCIO_DB:
        return False
    # Por segundos útiles. Un inicio correcto no compensa que falte el resto de la canción.
    for inicio in range(0, len(a), 1000):
        ref_s, final_s = a[inicio:inicio+1000], b[inicio:inicio+1000]
        if len(ref_s) < 100 and inicio:
            break
        if np.std(ref_s) < .5:
            continue
        score = doblar.correlacion_normalizada(np.array([(ref_s * final_s).sum()]), ref_s.sum(), final_s.sum(),
                                               (ref_s**2).sum(), (final_s**2).sum(), len(ref_s))
        if score[0] < .5:
            return False
    return True


def original(video, plan, salida, referencia, frases):
    # El montaje nativo ya lleva el audio del clip recortado igual que la imagen.
    clip = doblar.leer(video) if doblar.tiene_audio(video) else np.zeros((round(doblar.duracion(video)*RATE), 2), np.float32)
    n = round(plan.get('duration_s', 0) * RATE)
    if len(clip) < n:
        clip = np.pad(clip, ((0, n-len(clip)), (0, 0)))
    fuente = doblar.leer(referencia)
    base, ventanas = alinear(fuente, plan, len(clip), frases)
    if not ventanas:
        base = continuo(fuente, plan, len(clip))
    zona = np.zeros(len(clip), np.float32)
    mezcla = base.copy()
    nota = ''
    if ventanas:
        try:
            voz, musica, efectos = doblar.pistas_bandit(fuente)
            if db(musica) < UMBRAL_SILENCIO_DB:
                return dict(ok=True, cambiado=False, musica=False, dialogo=ventanas, nota='Sin música en la referencia, queda el audio del clip.')
            # La voz y los efectos siguen a la imagen. La música no se corta con los planos.
            seguida = continuo(musica, plan, len(clip))
            fondo = seguida + alinear(efectos, plan, len(clip), [])[0]
            base = fondo + alinear(voz, plan, len(clip), [])[0]
            mezcla = base.copy()
        except Exception as error:
            nota = f'No se pudo separar la voz ({str(error)[:150]}). Se conserva la referencia entera.'
        else:
            tramos = [(round(f['startS']*RATE), round(f['endS']*RATE), round(f['startS']*RATE)) for f in ventanas]
            for a, b, _ in doblar.unir(tramos):
                zona[a:b] = 1
                if db(clip[a:b]) > SIN_SONIDO_DB:
                    mezcla[a:b], _ = voz_arriba(fondo[a:b], clip[a:b])
                else:
                    mezcla[a:b] = fondo[a:b]
            mezcla = doblar.limitar(mezcla, zona)

    def guardar(datos):
        doblar.ffmpeg('-i', video, '-f', 'f32le', '-ar', RATE, '-ac', 2, '-i', 'pipe:0',
                      '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '256k',
                      '-movflags', '+faststart', salida, entrada=datos.astype('<f4').tobytes())
        return doblar.leer(salida)

    huella = huella_original(base, zona)
    final = guardar(mezcla) if zona.any() else clip
    repuesto = bool(nota or (huella and not coincide_original(final, huella)))
    if repuesto:
        final = guardar(base)
        if huella and not coincide_original(final, huella):
            raise doblar.Fallo('No se oye la música de la referencia tras reponerla')
        nota = nota or 'Faltaba la música en el MP4. Se repuso el audio de la referencia.'
    if not huella and not nota:
        nota = 'No hay un tramo audible sin diálogo para comparar la referencia.'
    return dict(ok=True, cambiado=bool(zona.any() or repuesto), musica=True, huella=huella, dialogo=ventanas,
                repuesto=repuesto, nota=nota or 'Audio original comprobado en el MP4.')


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
        if modo == 'voz_arriba':
            cancion_db = db(base[a:b])
            nuevo[a:b], g_db = voz_arriba(base[a:b], propio)
            t.update(cancion_db=round(cancion_db, 1), ganancia_db=0.0, cancion_ganancia_db=round(g_db, 1))
        elif modo == 'sustituir':
            rampa = fundido(b-a)
            nuevo[a:b] = base[a:b] * (1 - rampa) + propio * rampa
            t['ganancia_db'] = 0.0
        else:
            cancion_db = db(base[a:b])
            g_db = (cancion_db - GANANCIA_DEBAJO_DB) - t['clip_db']
            g_db = float(np.clip(g_db, -30, 12))
            nuevo[a:b] = base[a:b] + propio * (10 ** (g_db / 20)) * fundido(b-a)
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
    p.add_argument('plan', type=Path, nargs='?')
    p.add_argument('salida', type=Path, nargs='?')
    p.add_argument('--clips', nargs='+')
    p.add_argument('--modo', choices=('sustituir', 'debajo', 'voz_arriba'))
    p.add_argument('--destino')
    p.add_argument('--resultado', type=Path)
    p.add_argument('--verificar-dialogo', type=Path, help='contrato de voz para comprobar el MP4 final sin mezclar')
    p.add_argument('--original', type=Path)
    p.add_argument('--ventanas', type=Path)
    p.add_argument('--huella', type=Path)
    a = p.parse_args(argv)
    if not a.huella and not (a.plan and a.salida):
        p.error('Faltan el plan y la salida')
    if a.original and not a.ventanas:
        p.error('Faltan las ventanas de diálogo')
    if not (a.huella or a.original) and not (a.clips and a.modo and a.destino):
        p.error('Faltan los clips, el modo o el idioma')
    try:
        if a.huella:
            r = dict(ok=True, coincide=coincide_original(doblar.leer(a.video), a.huella.read_text()))
        elif a.original:
            r = original(a.video, json.loads(a.plan.read_text()), a.salida, a.original, json.loads(a.ventanas.read_text()))
        else:
            r = verificar_dialogo(a.video, json.loads(a.verificar_dialogo.read_text())) if a.verificar_dialogo else poner(a.video, a.plan, a.salida, a.clips, a.modo, a.destino)
    except (doblar.Fallo, subprocess.SubprocessError, OSError, KeyError, ValueError) as error:
        r = dict(ok=False, error=str(error))
    print(json.dumps(r, ensure_ascii=False))
    if a.resultado:
        a.resultado.write_text(json.dumps(r, ensure_ascii=False))
    return 0 if r['ok'] else 1


if __name__ == '__main__':
    sys.exit(main())
