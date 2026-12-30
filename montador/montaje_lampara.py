#!/usr/bin/env python3
"""El montaje de las lámparas de pared (Emmanuel, 30/12/2026: «alimenta la aplicación para que edite como has estado
editando tú los vídeos: no está sincronizando el boom de la canción cuando se enciende la lámpara»).

Es lo que se hizo a mano en los vídeos aprobados de AdlerGlanz (25–29/12/2026):
- el clip se parte por sus cortes reales y cada plano va acelerado (1,25× el primero, 1,3× el del encendido, 1,5× el
  resto; donde se habla, 1,1×);
- el drop de la canción cae en el fotograma exacto en que se enciende la luz, medido en el clip, no en el primer corte;
- los rótulos cambian en un corte y la llamada a la acción ocupa los dos últimos planos.
"""
import math
import subprocess
from pathlib import Path

import montador as m

FPS = m.FPS
MARGEN_F = 1              # fotogramas que se quitan a cada lado de un corte (el fundido o el destello del cambio)
PLANO_MIN_S = 0.28        # dos cortes más juntos que esto son el mismo
PLANO_MAX_S = 2.6         # un plano después del encendido nunca dura más en el montaje
V_HABLA, V_PRIMERO, V_ENCENDIDO, V_RESTO, V_TOPE = 1.1, 1.25, 1.3, 1.5, 1.9
TOTAL_MIN_S = 8.0         # por debajo se acelera menos
SUBIDA_DB = 5.0           # lo que tiene que subir la canción para que un punto cuente como golpe


# ---------------------------------------------------------------- medir el clip
def fotogramas_rgb(path):
    import numpy as np
    raw = subprocess.run([m.FFMPEG, '-v', 'error', '-i', str(path), '-an', '-vf', f'fps={FPS},scale=54:96',
                          '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], capture_output=True).stdout
    return np.frombuffer(raw, np.uint8).reshape(-1, 96, 54, 3).astype(np.float32)


def calidez(rgb):
    """Lo cálida y clara que está la pared en cada fotograma (rojo − azul más luz, en el centro de la imagen)."""
    c = rgb[:, 14:76, 8:46]
    return (c[..., 0] - c[..., 2]).mean((1, 2)) + 0.35 * c.mean((1, 2, 3))


def fotograma_encendido(rgb, apagado_s, encendido_s):
    """El primer fotograma con la luz puesta: el mayor salto de luz cálida entre el último instante visto apagado y el
    primero visto encendido (la vista mira cada 0,25 s; aquí se afina al fotograma)."""
    import numpy as np
    n = len(rgb)
    on = min(n - 1, max(1, round(encendido_s * FPS)))
    off = min(on - 1, max(0, round(min(apagado_s, encendido_s - 1 / FPS) * FPS)))
    salto = np.diff(calidez(rgb))[off:on + 1]
    if not len(salto) or float(salto.max()) < 1.0:
        return on
    return off + int(np.argmax(salto)) + 1


def cortes(rgb, encendido=None):
    """Cortes reales del clip en fotogramas. El destello de la luz no es un corte."""
    import numpy as np
    d = np.abs(np.diff(rgb, axis=0)).mean((1, 2, 3))
    out = []
    for i in range(2, len(d) - 2):
        f = i + 1
        if d[i] <= 14 or d[i] <= 2.2 * float(np.median(d[max(0, i - 8):i + 9])):
            continue
        if encendido is not None and abs(f - encendido) <= 1:
            continue
        if out and f - out[-1] < PLANO_MIN_S * FPS:
            # El plano del encendido nunca se pierde por juntar dos cortes.
            if not (encendido is not None and out[-1] <= encendido < f):
                out[-1] = f
            continue
        out.append(f)
    return [f for f in out if PLANO_MIN_S * FPS <= f <= len(rgb) - PLANO_MIN_S * FPS]


# ---------------------------------------------------------------- planos
def salida(p):
    return max(1, round((p['out_frame'] - p['in_frame']) / p['speed']))


def segundo_encendido(planos, encendido):
    t = 0
    for p in planos:
        if p['in_frame'] <= encendido < p['out_frame']:
            return (t + round((encendido - p['in_frame']) / p['speed'])) / FPS
        t += salida(p)
    return t / FPS


def planos(frames, cortes_f, encendido, hablado=()):
    """Los planos del montaje. `hablado`: [(desde_s, hasta_s)] del clip con diálogo, que va casi a velocidad normal."""
    bordes = [0] + [c for c in cortes_f if 0 < c < frames] + [frames]
    out = []
    for i, (a, b) in enumerate(zip(bordes, bordes[1:])):
        ini, fin = a + (MARGEN_F if a else 0), b - (MARGEN_F if b < frames else 0)
        if a <= encendido < b:
            ini, fin = min(ini, encendido), max(fin, encendido + 1)
        if fin <= ini:
            continue
        habla = any(x * FPS < fin and y * FPS > ini for x, y in hablado)
        speed = V_HABLA if habla else V_ENCENDIDO if a <= encendido < b else V_PRIMERO if not i else V_RESTO
        if a > encendido and not habla:
            fin = min(fin, ini + math.floor(PLANO_MAX_S * speed * FPS))
        out.append(dict(in_frame=ini, out_frame=fin, speed=speed, voz=habla))
    total = sum(salida(p) for p in out) / FPS
    if total < TOTAL_MIN_S:
        k = max(0.0, total / TOTAL_MIN_S)
        for p in out:
            p['speed'] = round(max(1.0, p['speed'] * k), 3)
    return out


def apretar(lista, encendido, llega_s):
    """Acelera lo de antes del encendido (sin tocar lo hablado) para que la luz llegue como muy tarde en `llega_s`."""
    if segundo_encendido(lista, encendido) <= llega_s:
        return lista
    lo, hi = 1.0, V_TOPE / min([p['speed'] for p in lista if p['in_frame'] <= encendido] or [1.0])
    def con(k):
        return [dict(p, speed=round(min(max(p['speed'], V_TOPE), p['speed'] * k), 4))
                if p['in_frame'] <= encendido and not p['voz'] else p for p in lista]
    if segundo_encendido(con(hi), encendido) > llega_s:
        return None
    for _ in range(24):
        k = (lo + hi) / 2
        if segundo_encendido(con(k), encendido) <= llega_s:
            hi = k
        else:
            lo = k
    return con(hi)


# ---------------------------------------------------------------- canción
def golpes(path):
    """Los golpes de una canción: [(segundo, subida en dB)], donde entra de repente el volumen y se queda."""
    import numpy as np
    sr, h = 22050, 220
    raw = subprocess.run([m.FFMPEG, '-v', 'error', '-i', str(path), '-vn', '-ac', '1', '-ar', str(sr), '-f', 'f32le', '-'],
                         capture_output=True).stdout
    x = np.frombuffer(raw, np.float32)
    n = len(x) // h
    if n < 160:
        return []
    p = (x[:n * h].reshape(n, h) ** 2).mean(1) + 1e-9
    acum = np.r_[0, np.cumsum(p)]
    w = 50                                                  # ventanas de medio segundo
    i = np.arange(w, n - w)
    sube = 10 * np.log10((acum[i + w] - acum[i]) / (acum[i] - acum[i - w]))
    out = []
    for k in np.argsort(-sube):
        t = float(i[k] * h / sr)
        if sube[k] < SUBIDA_DB:
            break
        if all(abs(t - u) > 1.0 for u, _ in out):
            out.append((round(t, 3), round(float(sube[k]), 1)))
    return sorted(out)


def duracion(path):
    return float(m.probe(str(path))['format']['duration'])


def colocar(lista, encendido, song, drop_s, work):
    """Pone el golpe de la canción en el encendido. Devuelve (planos, ruta de la canción, segundo del golpe, nota).
    1) el golpe marcado, acelerando un poco lo de antes si llega justo; 2) otro golpe claro de la misma canción que caiga
    más tarde; 3) la entrada de la canción repetida por compases enteros. La luz nunca queda fuera del golpe."""
    t = segundo_encendido(lista, encendido)
    total = sum(salida(p) for p in lista) / FPS
    largo = duracion(song)
    todos = golpes(song)
    if drop_s is None:
        drop_s = max(todos, key=lambda g: g[1])[0] if todos else None
    if drop_s is None:
        return lista, song, t, 'la canción no tiene un golpe claro'
    elegido, nota = None, 'golpe marcado de la canción'
    if drop_s >= t:
        elegido = drop_s
    else:
        justo = apretar(lista, encendido, drop_s)
        if justo:
            lista, elegido = justo, drop_s
            t = segundo_encendido(lista, encendido)
            nota = 'golpe marcado; lo anterior al encendido, un poco más rápido'
        else:
            otros = [g for g in todos if g[0] >= t and largo - g[0] >= min(total - t, 3.0)]
            if otros:
                elegido, nota = max(otros, key=lambda g: g[1])[0], 'otro golpe de la misma canción'
    if elegido is None:
        # Entrada repetida: compases enteros desde el principio, para que no se note el empalme.
        periodo = 0.5
        try:
            b = m.beat_map(song, Path(work), m.CACHE / 'beatmaps', anchor=drop_s)['beats']
            d = sorted(y - x for x, y in zip(b, b[1:]) if y > x)
            periodo = d[len(d) // 2] if d else periodo
        except (Exception, SystemExit):
            pass
        falta = t - drop_s
        bloque = min(math.ceil(falta / periodo), max(1, math.floor(drop_s / periodo))) * periodo
        bloque = min(bloque, max(drop_s, 0.2))
        veces = max(1, math.ceil(falta / bloque - 1e-6))
        song = empalmar(song, [(0, bloque)] * veces + [(0, largo)], Path(work) / 'cancion-entrada.wav')
        elegido, largo = drop_s + bloque * veces, largo + bloque * veces
        nota = 'entrada de la canción repetida para llegar al encendido'
    total = sum(salida(p) for p in lista) / FPS
    queda = largo - (elegido - t)
    if queda < total:
        # Se acaba antes que el vídeo: sigue desde el golpe otra vez.
        cuerpo = max(1.0, largo - elegido)
        veces = math.ceil((total - queda) / cuerpo)
        song = empalmar(song, [(0, largo)] + [(elegido, largo)] * veces, Path(work) / 'cancion-final.wav')
        nota += '; la canción sigue desde el golpe al acabarse'
    return lista, song, elegido, nota


def empalmar(song, trozos, out):
    graph = ''.join(f'[0:a]atrim={a:.4f}:{b:.4f},asetpts=PTS-STARTPTS[t{i}];' for i, (a, b) in enumerate(trozos))
    m.run([m.FFMPEG, '-v', 'error', '-y', '-i', str(song), '-filter_complex',
           graph + ''.join(f'[t{i}]' for i in range(len(trozos))) + f'concat=n={len(trozos)}:v=0:a=1[a]',
           '-map', '[a]', '-c:a', 'pcm_f32le', '-ar', '44100', str(out)])
    return str(out)


# ---------------------------------------------------------------- rótulos
def rotulos(filas, lista, frames, ref_s, cta):
    """Cada rótulo de la referencia en el plano que le toca, siempre en un corte; la llamada, en los dos últimos planos."""
    inicios = [0]
    for p in lista:
        inicios.append(inicios[-1] + salida(p))
    fin = inicios.pop()
    ultimo = max(0, len(lista) - 2) if len(lista) > 1 else 0
    cuerpo = [r for r in filas if not r.get('cta') and str(r.get('texto') or '').strip()][:max(1, ultimo)]
    puestos = []
    for i, r in enumerate(cuerpo):
        objetivo = float(r.get('desde_s') or 0) * frames / ref_s if ref_s else 0
        posibles = range(puestos[-1] + 1, ultimo) if i else [0]
        if not len(posibles):
            break
        puestos.append(min(posibles, key=lambda k: abs(lista[k]['in_frame'] - objetivo)))
    cuerpo = cuerpo[:len(puestos)]
    marcas = [inicios[k] for k in puestos] + ([inicios[ultimo]] if ultimo else []) + [fin]
    textos = cuerpo + ([dict(texto=cta, cta=True)] if ultimo else [])
    return [dict(role='cta' if r.get('cta') else 'main' if not i else 'extra', text=str(r['texto']), lines=None,
                 start=round(marcas[i] / FPS, 4), end=round(marcas[i + 1] / FPS, 4),
                 fase=r.get('fase'), motivo_fase=r.get('motivo')) for i, r in enumerate(textos)]
