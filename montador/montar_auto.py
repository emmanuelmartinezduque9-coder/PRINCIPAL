#!/usr/bin/env python3
"""montar_auto: monta sin preguntar nada un vídeo de PRINCIPAL con el montador v1 (montador.py).

Uso (lo lanza el agente del Mac, agente-mac/lib.mjs, con `uv run … python montar_auto.py`):
  python montar_auto.py <ficha.json> <carpeta_de_trabajo>

La ficha es la «ficha de montaje» que hace la web (src/server/videos/edits.ts) con las rutas locales que
añade el agente: clips[].path (gancho + cuerpos en orden, o el clip), song.path (+ dropMs/startMs) o, sin
canción, referenceAudio.path (el audio del vídeo de referencia, «Audio original»), texts
(main, cta), product, hookMs y, si hubo referencia de edición, referencia.breakdown (el breakdown.json de
rea-video). Deja en la carpeta de trabajo:
  salida.mp4        el vídeo montado
  resultado.json    {ok, error?, duracion_s, autocomprobacion: {ok, avisos, planos, cortesEnBeat, intentos}, avisos,
                    pistas_referencia}
  plan.json         el plan que se le dio al montador (y revision/ con su plan aplicado y su autocomprobación;
                    montador.log con lo que escribió)

Qué decide solo (el resto lo decide montador.py, como en el pedido 54; ver docs/piloto-pedido-54/montaje-v1.md):
  - Normaliza cada clip a 1080×1920, 24 fps constantes (el montador cuenta fotogramas a 24 fps).
  - «Solo gancho»: el gancho entra en su primer tramo usable y sale a los `hookMs` (lo que dura de verdad el
    gancho; el clip generado puede ser más largo), sin pasar de una cola IA; los cuerpos van con in/out
    automáticos y el drop cae al empezar el cuerpo. Sin cuerpos, el gancho se monta como una réplica.
  - Réplica/adaptación: un clip con in/out automáticos; con canción, el drop al empezar el 2º plano.
  - Sin canción, «Audio original» = el audio del vídeo de REFERENCIA (`referenceAudio`): modo «referencia»,
    un archivo externo que suena desde 0 (el clip calca la referencia: sin alinear ningún drop) y se recorta a lo
    que dure el montaje. Sin él: el audio del clip si lo tiene; si no (Seedance sale mudo), silencio y un aviso.
  - Canción sin drop marcado: suena desde su marca de inicio.
  - Referencia de edición: de sus planos salen las duraciones del patrón (cuerpo y final) y dónde entra el
    CTA (último o penúltimo corte); ver `pistas_referencia`.
Rótulos: texto06b.py (mismo dibujo que el Swift del Mac, en cualquier sistema); sin librosa no hay beats (aviso).
Corre igual en el Mac y en la nube (proceso en segundo plano de Railway: src/server/videos/montaje-nube.ts).
"""
import math
import contextlib
import json
import os
import shutil
import statistics
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))
import montador as m
import montaje_lampara as ml  # noqa: E402

FPS = m.FPS
SALIDA = 'salida.mp4'
RESULTADO = 'resultado.json'
HOOK_MAX_S = m.PATRON['hook_max_s']
SIN_LIBROSA = 'Sin librosa: los cortes no se ajustan al beat'
SIN_AUDIO = 'Sin canción y los clips no traen audio: el vídeo queda en silencio. Elige una canción.'
NOTA_REFERENCIA = 'audio del vídeo de referencia («Audio original»), desde 0 y recortado al montaje'


class Fallo(Exception):
    """Un motivo para la persona: el montaje no se pudo hacer."""


# ---------------------------------------------------------------- herramientas
def herramientas(avisos, fuente=None):
    """Ajusta el montador a esta máquina: ffmpeg, caché, fuente, rótulos y beats."""
    for name in ('FFMPEG', 'FFPROBE'):
        if not Path(getattr(m, name)).exists():
            found = shutil.which(name.lower())
            if not found:
                raise Fallo(f'Falta {name.lower()}')
            setattr(m, name, found)
    if os.environ.get('MONTADOR_CACHE'):
        m.CACHE = Path(os.environ['MONTADOR_CACHE'])
    font = fuente or os.environ.get('MONTADOR_FUENTE') or m.FONT
    if not Path(font).is_file():
        raise Fallo(f'Falta la fuente de los rótulos ({font}); ¿está conectado el disco?')
    if not Path(m.LABEL_FONT).exists():
        m.LABEL_FONT = font
    # Rótulos 06B con texto06b.py (igual que el Swift del Mac, en cualquier sistema). Sin sus dependencias
    # (freetype-py, uharfbuzz), con Pillow a secas y un aviso.
    try:
        import texto06b  # noqa: F401
        m.render_texts = rotulos_06b
    except ImportError:
        m.render_texts = rotulos_pillow
        avisos.append('Rótulos dibujados sin texto06b (faltan freetype-py/uharfbuzz): pueden verse algo distintos')
    try:
        import librosa  # noqa: F401
    except ImportError:
        m.beat_map = beats_vacios
        avisos.append(SIN_LIBROSA)
    return font


def beats_vacios(audio, work, cache_dir, anchor=None):
    return dict(audio=str(audio), beats=[], beat_strength=[], onsets=[], downbeats=[], tempo_bpm=None, file=None,
                method='sin librosa')


def rotulos_06b(cues, dur, work, font):
    """Rótulos 06B con texto06b.py (el mismo dibujo que texto06b.swift, sin depender del Mac)."""
    import texto06b
    out = Path(work) / 'textos'
    out.mkdir(parents=True, exist_ok=True)
    fuente = texto06b.Fuente(font)
    cues = texto06b.prepare_cues(fuente, cues)
    for i, c in enumerate(cues):
        size = c['font_size_px']
        c['png'] = str(out / f'cue-{i}.png')
        texto06b.render(fuente, c['lines'], size).save(c['png'])
        c['font_size_px'] = float(size)
    return cues


def rotulos_pillow(cues, dur, work, font):
    """Rótulos con Pillow cuando no hay swift (fuera del Mac): blanco con contorno negro en la caja 06B."""
    from PIL import Image, ImageDraw, ImageFont
    out = Path(work) / 'textos'
    out.mkdir(parents=True, exist_ok=True)
    w, h = m.BOX['w'], m.BOX['h']
    from rotulos_layout import prepare_cues, PillowFont, FIXED_SIZE
    measured = PillowFont(font)
    cues = prepare_cues(measured, cues)
    for i, c in enumerate(cues):
        size = c['font_size_px']
        f = measured.font if size == FIXED_SIZE else ImageFont.truetype(str(font), size)
        img = Image.new('RGBA', (w, h), (0, 0, 0, 0))
        d = ImageDraw.Draw(img)
        adv = size * 35 / 31
        asc, desc = f.getmetrics()
        total = asc + desc + adv * (len(c['lines']) - 1)
        baseline = (h - total) / 2 + asc
        for line in c['lines']:
            x = (w - f.getlength(line)) / 2
            d.text((x, baseline), line, anchor='ls', font=f, fill='white',
                   stroke_width=max(1, round(size * 0.05)), stroke_fill='black')
            baseline += adv
        c['png'] = str(out / f'cue-{i}.png')
        img.save(c['png'])
        c['font_size_px'] = float(size)
    return cues


def run(cmd):
    r = subprocess.run([str(x) for x in cmd], capture_output=True, text=True)
    if r.returncode:
        raise Fallo(f'{Path(str(cmd[0])).name} falló: {r.stderr.strip().splitlines()[-1] if r.stderr.strip() else r.returncode}')
    return r.stdout


def tiene_audio(path):
    out = run([m.FFPROBE, '-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', path])
    return bool(out.strip())


def normalizar(src, dst):
    """1080×1920 (rellenando sin deformar), 24 fps constantes, H.264; el audio, si lo hay, en AAC."""
    run([m.FFMPEG, '-v', 'error', '-y', '-i', src, '-map', '0:v:0', '-map', '0:a:0?',
         '-vf', f'fps={FPS},scale={m.W}:{m.H}:force_original_aspect_ratio=increase,crop={m.W}:{m.H},setsar=1',
         '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-pix_fmt', 'yuv420p',
         '-c:a', 'aac', '-b:a', '192k', '-ar', '44100', dst])
    return dst


# ---------------------------------------------------------------- método Wan aprobado (07/12/2026)
# «Desde cero» con Wan 3.0 Prime, como los vídeos 264 y 296 de MuffelGrün que Emmanuel aprobó al 100 %: gancho corto
# que corta justo al verse la revelación, cada cuerpo recortado a su acción (empieza con el movimiento ya en marcha y
# acaba tras la reacción) y la canción más fuerte con el sonido propio de los clips debajo. Ver docs/desde-cero.md.
WAN_GANCHO_S = 3.5
WAN_GANCHO_MIN_S = 2.0
WAN_REVELACION_HOLD_S = 0.3       # la revelación se ve un instante antes del corte
WAN_CUERPO_MIN_S, WAN_CUERPO_MAX_S = 2.0, 3.6
WAN_REACCION_HOLD_S = 0.25        # la reacción termina y se corta
WAN_COLA_F = 2                    # margen con el final del clip (cola de la IA)
WAN_MEZCLA = dict(cancion=2.6, clips=0.8, limite=0.95)


def _suave(x, k=5):
    import numpy as np
    x = np.asarray(x, dtype=np.float32)
    if len(x) < k:
        return x.copy()
    return np.convolve(np.pad(x, (k // 2, k // 2), mode='edge'), np.ones(k, np.float32) / k, mode='valid')


def ventana_accion(act, fps=FPS, min_s=WAN_CUERPO_MIN_S, max_s=WAN_CUERPO_MAX_S):
    """(inicio, fin) en fotogramas de un cuerpo de Wan a partir de su actividad (cambio medio entre fotogramas):
    empieza cuando el movimiento ya está en marcha (nunca la mano parada) y termina tras la reacción, entre `min_s` y
    `max_s`. Sin movimiento claro, desde 0 y lo más largo permitido."""
    import numpy as np
    n = len(act)
    lo_f, hi_f = int(round(min_s * fps)), int(round(max_s * fps))
    usable = max(1, n - WAN_COLA_F)
    if usable <= lo_f:
        return 0, usable
    a = _suave(act)
    if n > 1:
        a[0] = a[1]
    base, pico = float(np.percentile(a[1:], 20)), float(np.percentile(a[1:], 95))
    rango = pico - base
    if rango < 0.3:
        return 0, min(usable, hi_f)
    on, off = base + 0.35 * rango, base + 0.2 * rango
    inicio = next((i for i in range(1, usable) if a[i] >= on), 0)
    inicio = min(inicio, usable - lo_f)
    tope = min(usable, inicio + hi_f)
    activos = [i for i in range(inicio, tope) if a[i] >= off]
    fin = (activos[-1] + int(round(WAN_REACCION_HOLD_S * fps))) if activos else inicio + lo_f
    return int(inicio), int(max(inicio + lo_f, min(tope, fin)))


def cambio_composicion(frames):
    """Cuánto se aleja cada fotograma (a 12 px de ancho) del principio del clip: sube de golpe en la revelación
    (se destapan las cajas, aparece la estantería)."""
    import numpy as np
    n = len(frames)
    if n == 0:
        return np.zeros(0, np.float32)
    k = max(1, frames.shape[2] // 12)
    h = frames.shape[1] // k * k
    small = frames[:, :h, :12 * k].reshape(n, h // k, k, 12, k).mean(axis=(2, 4))
    ref = small[:min(3, n)].mean(axis=0)
    return np.abs(small - ref).mean(axis=(1, 2)).astype(np.float32)


def ventana_gancho(cambio, act, fps=FPS, objetivo_s=WAN_GANCHO_S):
    """(inicio, fin) del gancho de Wan: ~`objetivo_s` que acaban justo al verse la revelación (el primer fotograma en
    que la composición ha cambiado el 60 % de lo que cambia en el clip, + `WAN_REVELACION_HOLD_S`). Sin revelación
    clara, desde el movimiento en marcha y `objetivo_s`."""
    import numpy as np
    n = len(cambio)
    usable = max(1, n - WAN_COLA_F)
    obj = int(round(objetivo_s * fps))
    minimo = min(usable, int(round(WAN_GANCHO_MIN_S * fps)))
    c = _suave(cambio)
    maximo = float(c.max()) if n else 0.0
    desde = int(round(0.8 * fps))
    revel = next((i for i in range(desde, usable) if c[i] >= 0.6 * maximo), None) if maximo >= 4.0 else None
    if revel is None:
        inicio = ventana_accion(act, fps, min_s=WAN_GANCHO_MIN_S, max_s=objetivo_s)[0] if len(act) else 0
        inicio = max(0, min(inicio, usable - obj))
        return inicio, min(usable, inicio + obj)
    fin = max(minimo, min(usable, revel + int(round(WAN_REVELACION_HOLD_S * fps))))
    return max(0, fin - obj), fin


def inicio_accion(act):
    """Fotograma en que el movimiento de un clip de Wan ya está en marcha (el mismo umbral que `ventana_accion`); 0 sin
    movimiento claro."""
    import numpy as np
    n = len(act)
    usable = max(1, n - WAN_COLA_F)
    if n < 3:
        return 0
    a = _suave(act)
    a[0] = a[1]
    base, pico = float(np.percentile(a[1:], 20)), float(np.percentile(a[1:], 95))
    if pico - base < 0.3:
        return 0
    on = base + 0.35 * (pico - base)
    return next((i for i in range(1, usable) if a[i] >= on), 0)


def ventanas_tomas_referencia(clips_con_act):
    """«Desde cero» con referencia (regla del dueño del 04/12/2026: «ajustar los mismos segundos»): cada clip dura
    EXACTAMENTE lo que su toma de la referencia, desde que empieza la acción. Los bordes se cuentan acumulados para que
    el total sea el de la referencia sin deriva de redondeo. `clips_con_act`: [(duración_ms, actividad)]. Devuelve
    [(inicio, fin)] en fotogramas."""
    out, acumulado_ms = [], 0
    for dur_ms, act in clips_con_act:
        n = round((acumulado_ms + dur_ms) * FPS / 1000) - round(acumulado_ms * FPS / 1000)
        acumulado_ms += dur_ms
        n = max(1, n)
        usable = max(1, len(act) - WAN_COLA_F)
        if usable <= n:
            out.append((0, min(len(act), n)))
            continue
        a = min(inicio_accion(act), usable - n)
        out.append((int(a), int(a + n)))
    return out


def preparar_metodo_wan(spec, norm):
    """Los recortes del método Wan: el gancho (in/out) y un `trim` por cuerpo, decididos por el movimiento de cada
    clip. Devuelve la ficha con los `trim` puestos, el gancho y una nota con lo decidido."""
    hooks = [p for r, p in norm if r == 'hook']
    if not hooks:
        raise Fallo('El método Wan necesita el clip de la primera escena como gancho')
    clips_spec = [c for c in spec.get('clips') or [] if c.get('role') in ('hook', 'body')]
    if spec.get('tomasReferencia') and clips_spec and all((c.get('durationMs') or 0) > 0 for c in clips_spec):
        return preparar_tomas_referencia(spec, norm)
    fr = m.gray_frames(hooks[0])
    d1, _ = m.motion_curves(fr)
    gancho = ventana_gancho(cambio_composicion(fr), d1)
    clips = [dict(c) for c in spec.get('clips') or []]
    body_paths = iter(p for r, p in norm if r == 'body')
    cortes = []
    for c in clips:
        if c.get('role') != 'body':
            continue
        d1, _ = m.motion_curves(m.gray_frames(next(body_paths)))
        a, b = ventana_accion(d1)
        c['trim'] = dict(fromS=round(a / FPS, 3), toS=round(b / FPS, 3))
        cortes.append(f"{c['trim']['fromS']}–{c['trim']['toS']}")
    nota = (f"Método Wan: gancho {round(gancho[0] / FPS, 2)}–{round(gancho[1] / FPS, 2)} s (hasta la revelación); "
            f"cuerpos recortados a la acción: {', '.join(cortes) or 'ninguno'}")
    return dict(spec, clips=clips), gancho, nota


def preparar_tomas_referencia(spec, norm):
    """Método Wan con tomas verificadas de la referencia (vídeo 80 de EisWerk, 08/12/2026: el gancho se cortaba en
    una «revelación» falsa a los 2 s y los cuerpos no bajaban de 2 s; el vídeo duraba 21,5 s con una referencia de
    13,07): el gancho y cada cuerpo duran lo mismo que su toma, desde que arranca la acción, y el total es la duración
    de la referencia."""
    rutas = [p for r, p in norm if r in ('hook', 'body')]
    clips = [dict(c) for c in spec.get('clips') or []]
    con_dur = [c for c in clips if c.get('role') in ('hook', 'body')]
    acts = []
    for p in rutas:
        d1, _ = m.motion_curves(m.gray_frames(p))
        acts.append(d1)
    ventanas = ventanas_tomas_referencia([(float(c['durationMs']), a) for c, a in zip(con_dur, acts)])
    if spec.get('kind') == 'adaptar_referencia':
        for c, act, (a, b) in zip(con_dur[1:], acts[1:], ventanas[1:]):
            c['fin_accion'] = max(b, ventana_accion(act)[1])
    gancho = ventanas[0]
    cortes = []
    for c, (a, b) in zip(con_dur[1:], ventanas[1:]):
        c['trim'] = dict(fromS=round(a / FPS, 3), toS=round(b / FPS, 3))
        cortes.append(f"{c['trim']['fromS']}–{c['trim']['toS']}")
    total = sum(b - a for a, b in ventanas) / FPS
    nota = (f"Tomas de la referencia: gancho {round(gancho[0] / FPS, 2)}–{round(gancho[1] / FPS, 2)} s y cuerpos "
            f"{', '.join(cortes) or 'ninguno'}, cada uno con la duración de su toma ({round(total, 2)} s en total)")
    return dict(spec, clips=clips), gancho, nota


# ---------------------------------------------------------------- referencia de edición (rea-video)
def _clamp(x, lo, hi):
    return max(lo, min(hi, x))


def pistas_referencia(b):
    """De un breakdown.json de rea-video saca lo que el montador puede imitar: los cortes, la duración de los
    planos de cuerpo y del último (→ `ritmo`), lo que dura el gancho, el BPM y en qué corte entra el CTA
    (último o penúltimo, por dónde cambia el texto superpuesto). `None` si no hay al menos 3 planos."""
    rows = []
    for s in (b or {}).get('shots') or []:
        try:
            start, end = float(s['start']), float(s['end'])
        except (KeyError, TypeError, ValueError):
            continue
        if end > start:
            texts = tuple(sorted(str(t) for layer in s.get('layers') or [] if layer.get('kind') != 'subtitle'
                                 for t in layer.get('texts') or []))
            rows.append((start, end, texts))
    rows.sort()
    if len(rows) < 3:
        return None
    durs = [round(e - s, 3) for s, e, _ in rows]
    cortes = [round(s, 3) for s, _, _ in rows[1:]]
    ritmo = {}
    cuerpo = durs[1:-1]
    if len(cuerpo) >= 3:
        p25, med, p75 = statistics.quantiles(cuerpo, n=4, method='inclusive')
        tgt = round(_clamp(med, 0.5, 1.8), 3)
        ritmo['body'] = [round(_clamp(p25, 0.4, tgt), 3), tgt, round(_clamp(p75, tgt, 2.2), 3)]
    final = durs[-1]
    tgt = round(_clamp(final, 1.2, 3.5), 3)
    ritmo['final'] = [round(_clamp(final * 0.75, 1.0, tgt), 3), tgt, round(_clamp(final * 1.25, tgt, 4.0), 3)]
    cambios = [round(rows[i][0], 3) for i in range(1, len(rows)) if rows[i][2] and rows[i][2] != rows[i - 1][2]]
    cta = None
    if cambios and cambios[-1] == cortes[-1]:
        cta = 'ultimo'
    elif cambios and len(cortes) >= 2 and cambios[-1] == cortes[-2]:
        cta = 'penultimo'
    music = ((b.get('audio') or {}).get('music') or {})
    return dict(planos=len(rows), cortes_s=cortes, duraciones_s=durs, gancho_s=durs[0] if durs[0] >= 1.5 else None,
                bpm=music.get('tempo_bpm'), ritmo=ritmo, cambios_rotulo_s=cambios, cta=cta)


# ---------------------------------------------------------------- plan
def rango_gancho(an, objetivo_s, total):
    """In/out del gancho: entra donde empieza su primer tramo usable y sale a `objetivo_s` (sin pasar de
    `hook_max_s`), o al final del último tramo usable antes de eso si ahí hay un corte o una cola IA."""
    tramos = [t['usable'] for t in an.get('tramos') or []]
    a = tramos[0][0] if tramos else 0
    target = min(total, a + int(round(min(objetivo_s, HOOK_MAX_S) * FPS)))
    if any(ua <= target <= ub for ua, ub in tramos) or not tramos:
        b = target
    else:
        b = max([ub for _, ub in tramos if ub <= target] or [target])
    if b - a < FPS:  # menos de 1 s: el clip tal cual hasta el objetivo
        a, b = 0, min(total, int(round(min(objetivo_s, HOOK_MAX_S) * FPS)))
    return int(a), int(b)


def cta_standard(spec):
    name = (spec.get('product') or {}).get('name') or 'Produkt'
    return f'Kommentiere „{name}“, wenn du auch eine willst! 🤩'


def lineas(texto):
    """Los saltos de referencia son pistas en text; se deciden al medir la fuente."""
    return None  # Los | se conservan en text como pistas para el equilibrado.


MIN_PLANO_S = 0.28  # como el motor de Codex: cortes a menos de esto son el mismo cambio
TRAMO_HOLGURA_S = 0.6  # lo que un tramo fijo puede pasarse del final de su clip (se corta en el último fotograma)
EMPAREJAR_CORTE_S = 0.5  # un corte del clip a ≤ esto de uno de la referencia es ese mismo corte


MIN_DURACION_PLANO_A_PLANO = 0.9  # parte de la duración de la referencia que tiene que conservar el «plano a plano»


def planos_como_referencia(path, frames, edicion):
    """Los tramos del clip para que dure y corte como la referencia (Codex: `cut-plan.json` con los tramos de cada
    toma, `first_frame`/`end_frame_exclusive`, recortados a la referencia). Con los mismos planos que la referencia,
    cada plano del clip dura lo que el suyo; si no coinciden, cada plano se recorta en proporción para que el total sea
    la duración de la referencia. Siempre desde el principio de cada plano y sin acelerar ni ralentizar. Devuelve
    (tramos [(in, out)], modo, cortes de la referencia en s); con un clip que no es más largo, el clip entero."""
    ref = float(edicion.get('duracion_s') or 0)
    ref_cuts = sorted(float(c) for c in edicion.get('cortes_s') or [] if 0 < float(c) < ref)
    objetivo = round(ref * FPS)
    if ref <= 0 or frames <= objetivo:
        return [(0, frames)], 'entero', ref_cuts
    cortes = []
    for t in sorted(m.scene_cuts(path, 0.3)):
        f = int(round(t * FPS))
        if MIN_PLANO_S * FPS <= f <= frames - MIN_PLANO_S * FPS and (not cortes or f - cortes[-1] >= MIN_PLANO_S * FPS):
            cortes.append(f)
    ref_bordes = [0.0] + ref_cuts + [ref]
    ref_lens = [b - a for a, b in zip(ref_bordes, ref_bordes[1:])]
    if len(cortes) + 1 != len(ref_lens):
        # Wan mete cortes de más (vídeo 304: 8 cortes del clip para 7 de la referencia). Si cada corte de la referencia
        # tiene el suyo en el clip (a ≤ EMPAREJAR_CORTE_S y en orden), se usan esos y los demás quedan dentro de su plano.
        pares = emparejar_cortes(cortes, ref_cuts)
        if pares is not None:
            cortes = pares
    bordes = [0] + cortes + [frames]
    planos = list(zip(bordes, bordes[1:]))
    if len(planos) == len(ref_lens):
        metas = [max(1, round(x * FPS)) for x in ref_lens]
        tramos = [(a, a + min(b - a, n)) for (a, b), n in zip(planos, metas)]
        # Mismo número de planos pero de otras duraciones (un clip de Motion Transfer con los cortes en otro sitio): plano
        # a plano solo si el montaje sigue durando como la referencia; si no, se recorta en proporción (vídeo 50 del lote
        # 10: cortes del clip en 2,3 y 5,2 s frente a 2,3 y 10,9 s, y salía de 8,75 s en vez de 14,5).
        if sum(b - a for a, b in tramos) >= MIN_DURACION_PLANO_A_PLANO * objetivo:
            return tramos, 'plano a plano', ref_cuts
    metas = [max(1, round((b - a) * objetivo / frames)) for a, b in planos]
    return [(a, a + min(b - a, n)) for (a, b), n in zip(planos, metas)], 'proporcional', ref_cuts


def emparejar_cortes(cortes_f, ref_cuts_s, tol_s=EMPAREJAR_CORTE_S):
    """Para cada corte de la referencia, en orden, el corte del clip más cercano a ≤ `tol_s` (en fotogramas). `None` si
    alguno no tiene pareja."""
    out, ultimo = [], 0
    for c in ref_cuts_s:
        cand = [f for f in cortes_f if f > ultimo and abs(f / FPS - c) <= tol_s]
        if not cand:
            return None
        f = min(cand, key=lambda f: abs(f / FPS - c))
        out.append(f)
        ultimo = f
    return out


def tiempo_en_salida(t, tramos, modo, ref, ref_cuts):
    """Dónde cae en el montaje el instante `t` de la referencia."""
    total = sum(b - a for a, b in tramos)
    if modo == 'plano a plano':
        ref_bordes = [0.0] + list(ref_cuts) + [ref]
        salida = 0
        for k, (a, b) in enumerate(tramos):
            if t < ref_bordes[k + 1] or k == len(tramos) - 1:
                return round(min(salida + round((t - ref_bordes[k]) * FPS), salida + (b - a) - 1, total - 1))
            salida += b - a
    return min(total - 1, round(t * total / ref)) if ref > 0 else 0


def cortes_del_montaje(tramos):
    """Fotogramas de salida donde empieza cada tramo después del primero."""
    out, t = [], 0
    for a, b in tramos[:-1]:
        t += b - a
        out.append(t)
    return out


def rotulos_replica(edicion, frames, tramos=None, modo='entero'):
    """Rótulos de una réplica copiados de la referencia, en la caja 06B: con el montaje al tiempo de la referencia,
    en el mismo instante que en ella; con el clip entero, en el punto proporcional (Codex, `render-local.py`:
    `round(t × fotogramas / duración de la referencia)`)."""
    ref = float(edicion.get('duracion_s') or 0)
    filas = [r for r in edicion.get('rotulos') or [] if str(r.get('texto') or '').strip()]
    if ref <= 0 or not filas:
        return []
    tramos = tramos or [(0, frames)]
    total = sum(b - a for a, b in tramos)
    ref_cuts = sorted(float(c) for c in edicion.get('cortes_s') or [] if 0 < float(c) < ref)
    cortes_salida = cortes_del_montaje(tramos)
    inicios, usadas = [], []
    for i, r in enumerate(filas):
        f = 0 if i == 0 else max(1, tiempo_en_salida(float(r['desde_s']), tramos, modo, ref, ref_cuts))
        if i and modo == 'proporcional' and cortes_salida and not r.get('fase'):
            # En la referencia el cambio cae en un corte: aquí, en el corte del montaje más cercano (≤ 0,4 s).
            cerca = min(cortes_salida, key=lambda c: abs(c - f))
            if abs(cerca - f) <= 0.4 * FPS:
                f = cerca
        if inicios and f <= inicios[-1]:
            continue
        inicios.append(f)
        usadas.append(r)
    out = []
    for i, f in enumerate(inicios):
        fin = inicios[i + 1] if i + 1 < len(inicios) else total
        r = usadas[i]
        texto = str(r['texto'])
        out.append(dict(role='cta' if r.get('cta') else ('main' if i == 0 else 'extra'), text=texto, lines=lineas(r['texto']),
                        start=round(f / FPS, 4), end=round(fin / FPS, 4),
                        fase=r.get('fase'), motivo_fase=r.get('motivo')))
    return out


def franjas_replica(edicion, tramos, modo):
    """Dónde y cuándo trae el clip replicado el texto que copió de la referencia (Motion Transfer y Wan copian el
    píxel): cada franja con texto de la referencia (`franjas`: top/bottom, 0 arriba, y su ventana desde_s→hasta_s),
    llevada a segundos del montaje. El montador la difumina antes de poner nuestros rótulos (textos.md, arreglo 4)."""
    ref = float(edicion.get('duracion_s') or 0)
    if ref <= 0:
        return []
    ref_cuts = sorted(float(c) for c in edicion.get('cortes_s') or [] if 0 < float(c) < ref)
    total = sum(b - a for a, b in tramos)
    out = []
    for f in edicion.get('franjas') or []:
        try:
            a, b = max(0.0, float(f['desde_s'])), min(ref, float(f['hasta_s']))
            top, bottom = float(f['top']), float(f['bottom'])
        except (KeyError, TypeError, ValueError):
            continue
        if b <= a or bottom <= top:
            continue
        fa = 0 if a <= 0 else tiempo_en_salida(a, tramos, modo, ref, ref_cuts)
        fb = total if b >= ref - 1e-6 else tiempo_en_salida(b, tramos, modo, ref, ref_cuts)
        if fb > fa:
            out.append(dict(top=top, bottom=bottom, desde_s=round(fa / FPS, 4), hasta_s=round(fb / FPS, 4)))
    return out


def textos_gancho(edicion, spec):
    """Con gancho nuevo + cuerpos (Codex: el CTA no se hereda a ciegas de la referencia, se pone al final): el rótulo
    principal es el primero de la referencia adaptado y el CTA, el de la referencia adaptado (o el de siempre)."""
    filas = [r for r in (edicion or {}).get('rotulos') or [] if str(r.get('texto') or '').strip()]
    main = next((r for r in filas if not r.get('cta')), None)
    cta = next((r for r in filas if r.get('cta')), None)
    return main, cta


def sin_repetidos(filas):
    """Un rótulo repetido justo detrás de sí mismo es el mismo: se queda el primero (EisWerk vídeo 134: «Vs...» doble)."""
    clave = lambda r: (bool(r.get('cta')), ' '.join(str(r['texto']).replace('…', '...').split()).lower())
    return [r for i, r in enumerate(filas) if i == 0 or clave(r) != clave(filas[i - 1])]


def rotulos_fijos(spec):
    """Los rótulos que fijó el dueño en «¿Qué quieres cambiar?» con el mapa del montaje (vídeo 172): todos, en su orden,
    cada uno en su plano (`plano`: 1 = el primero, −1 = el último) o en su segundo del vídeo montado. Mandan sobre el
    patrón (el CTA ya no va siempre al último corte) y no se pierde ninguno (antes, con gancho + cuerpo, solo quedaban
    el primero y el CTA)."""
    filas = sin_repetidos([r for r in spec.get('rotulosFijos') or [] if str(r.get('texto') or '').strip()])
    out = []
    for i, r in enumerate(filas):
        plano = r.get('plano')
        out.append(dict(role='cta' if r.get('cta') else ('main' if i == 0 else 'extra'), text=str(r['texto']),
                        lines=lineas(r['texto']), fijo=True, start=float(r.get('desde_s') or 0.0),
                        fase=r.get('fase'), motivo_fase=r.get('motivo'),
                        plano=int(plano) if isinstance(plano, (int, float)) and int(plano) != 0 else None))
    return out


def rotulos_historia(spec, edicion, tramos):
    """Reserva los dos últimos planos y reparte el resto en cortes distintos, sin huecos."""
    textos = spec.get('texts') or {}
    filas = (edicion or {}).get('rotulos') or []
    cuerpo = [r for r in filas if not r.get('cta') and r.get('texto')]
    cta = next((r['texto'] for r in filas if r.get('cta')), None) or textos.get('cta') or cta_standard(spec)
    if not cuerpo:
        cuerpo = [dict(texto=textos.get('main') or (spec.get('product') or {}).get('name') or ' ')]
    fin = tramos[-1]['out_frame']
    cortes = [t['in_frame'] for t in tramos]
    limite = max(0, len(cortes) - 2)
    duracion = float((edicion or {}).get('duracion_s') or fin / FPS)
    cuerpo = cuerpo[:limite]
    indices = []
    for i, fila in enumerate(cuerpo):
        objetivo = float(fila.get('desde_s') or 0) * fin / duracion
        posibles = range(indices[-1] + 1, limite - len(cuerpo) + i + 1) if i else [0]
        indices.append(min(posibles, key=lambda k: abs(cortes[k] - objetivo)))
    marcas = [cortes[i] for i in indices] + [cortes[limite], fin]
    return [dict(role='cta' if i == len(cuerpo) else 'main' if not i else 'extra',
                 text=texto, lines=lineas(texto), start=round(marcas[i] / FPS, 4), end=round(marcas[i+1] / FPS, 4))
            for i, texto in enumerate([r['texto'] for r in cuerpo] + [cta])]


def montaje_de_lampara(spec, path, edicion, work):
    """Una réplica de lámpara de pared, montada como los vídeos aprobados (`montaje_lampara.py`)."""
    marca = spec['lampara']
    rgb = ml.fotogramas_rgb(path)
    frames = min(len(rgb), m.video_frames(path))
    luz = min(frames - 2, ml.fotograma_encendido(rgb, marca['apagadoMs'] / 1000, marca['encendidoMs'] / 1000))
    habla = [(float(d['startS']), float(d['endS'])) for d in spec.get('dialogueRequired') or []]
    lista = ml.planos(frames, ml.cortes(rgb, luz), luz, habla)
    song = spec['song']
    drop = song.get('dropMs')
    lista, ruta, golpe, nota = ml.colocar(lista, luz, song['path'], None if drop is None else drop / 1000, work)
    textos = spec.get('texts') or {}
    filas = [r for r in (edicion or {}).get('rotulos') or [] if str(r.get('texto') or '').strip()]
    cta = next((r['texto'] for r in filas if r.get('cta')), None) or textos.get('cta') or cta_standard(spec)
    if not any(not r.get('cta') for r in filas):
        filas = [dict(texto=textos.get('main') or (spec.get('product') or {}).get('name') or ' ', desde_s=0)]
    ref = float((edicion or {}).get('duracion_s') or 0) or frames / FPS
    return dict(clips=[dict(role='replica', path=path, lampara=True, **p) for p in lista], song=ruta, drop=round(golpe, 4), nota=nota,
                t=round(ml.segundo_encendido(lista, luz), 4), rotulos=ml.rotulos(filas, lista, frames, ref, cta))


def construir_plan(spec, clips, work, font, gancho=None, pistas=None, con_audio=False):
    """El plan del montador v1 para la ficha. `clips`: [(papel, ruta normalizada)]; `gancho`: (in, out) del
    gancho; `con_audio`: si el único clip trae audio (réplica sin canción)."""
    avisos = []
    hooks = [p for r, p in clips if r == 'hook']
    bodies = [p for r, p in clips if r == 'body']
    if hooks and bodies:
        tipo = 'gancho+cuerpo'
        a, b = gancho
        hook_spec = next((c for c in spec.get('clips', []) if c.get('role') == 'hook'), {})
        # `voz`: la toma tiene diálogo (método Wan: la canción baja mientras hablan, `montador.wan_mix_graph`).
        plan_clips = [dict(role='hook', path=hooks[0], in_frame=a, out_frame=b, **({'voz': True} if hook_spec.get('speech') else {}))]
        body_specs = [c for c in spec.get('clips', []) if c.get('role') == 'body']
        for i, p in enumerate(bodies):
            trim = body_specs[i].get('trim') if i < len(body_specs) else None
            voz = {'voz': True} if i < len(body_specs) and body_specs[i].get('speech') else {}
            if trim is None:
                plan_clips.append(dict(role='body', auto=True, path=p, **voz))
            else:
                a, b = trim['fromS'], trim['toS']
                if not (math.isfinite(a) and math.isfinite(b) and 0 <= a < b and b - a >= (0.2 if spec.get('tomasReferencia') else 0.5)):
                    raise Fallo('Tramo de cuerpo inválido')
                end = round(b * m.FPS)
                total = m.video_frames(p)
                if end > total:
                    # El clip replicado puede durar unos fotogramas menos que la referencia (gancho generado + resto
                    # replicado hasta el final, vídeos 286 y 287): hasta TRAMO_HOLGURA_S se corta en su último fotograma.
                    if end - total > round(TRAMO_HOLGURA_S * m.FPS) or round(a * m.FPS) >= total - 1:
                        raise Fallo('El tramo supera la duración del cuerpo')
                    end = total
                plan_clips.append(dict(role='body', path=p, in_frame=round(a * m.FPS), out_frame=end, **voz))
        if spec.get('kind') == 'adaptar_referencia':
            for plano, clip in zip(plan_clips, [hook_spec, *body_specs]):
                limite = max(1, math.floor(clip['durationMs'] * m.FPS / 1000))
                inicio = 0 if plano['role'] == 'hook' else plano['in_frame']
                fin = min(inicio + limite, plano['out_frame'])
                # Si la acción sigue, cabe hasta un 60 % más de material en el mismo tiempo.
                if not clip.get('speech') and plano['role'] == 'body':
                    fin = min(clip.get('fin_accion', fin), inicio + math.floor(limite * 1.6))
                plano.update(in_frame=inicio, out_frame=fin, out_frames=min(limite, fin - inicio),
                             adaptar_referencia=True)
    else:
        tipo = 'replica'
        plan_clips = [dict(role='replica', auto=True, path=p) for _, p in clips[:1]]
        if (spec.get('product') or {}).get('kind') == 'cancion' and len(clips) == 1:
            # Canción personalizada: el clip ENTERO, sin cortes ni patrón de virales (la letra va sincronizada
            # con las reacciones de todo el clip; tarjeta 89 salía troceada en 17 planos y 16 s).
            try:
                entero_s = m.video_frames(clips[0][1]) / m.FPS
            except (Exception, SystemExit):
                entero_s = 600.0
            plan_clips = [dict(role='replica', auto=True, path=clips[0][1], ventanas=[[0.0, entero_s]])]
        if len(clips) > 1:
            plan_clips += [dict(role='body', auto=True, path=p) for _, p in clips[1:]]
    edicion = spec.get('edicionReferencia') or None
    exacta = spec.get('replicaExacta') or None
    if exacta and not float((edicion or {}).get('duracion_s') or 0):
        # Réplica con Wan sin lectura de la edición: los segundos y cortes de la referencia de la tarjeta.
        edicion = dict(edicion or {}, duracion_s=float(exacta['duracionS']), cortes_s=list(exacta.get('cortesS') or []))
    lampara = None
    copia = None  # réplica editada como su referencia (Codex): clip entero, rótulos y drop de la referencia
    historia = spec.get('historia')
    if historia:
        plan_clips = [dict(role='replica', path=clips[0][1], speed=1, voz=bool(t.get('voz')),
                           in_frame=round(t['desdeS'] * FPS), out_frame=round(t['hastaS'] * FPS))
                      for t in historia['tramos']]
    elif spec.get('lampara') and spec.get('song') and not spec.get('fullMotionMs') and tipo == 'replica' and len(clips) == 1:
        lampara = montaje_de_lampara(spec, clips[0][1], edicion, work)
        plan_clips = lampara['clips']
        copia = dict(rotulos=lampara['rotulos'], drop_t=lampara['t'], modo='lámpara',
                     tramos=[(p['in_frame'], p['out_frame']) for p in plan_clips], franjas=[])
    elif spec.get('fullMotionMs') and tipo == 'replica' and len(clips) == 1:
        # La transferencia ya está sincronizada. Solo importan los rótulos, en su segundo original.
        frames = m.video_frames(clips[0][1])
        plan_clips = [dict(role='replica', path=clips[0][1], in_frame=0, out_frame=frames, speed=1)]
        if edicion:
            rot = rotulos_replica(dict(edicion, duracion_s=frames / FPS, cortes_s=[]), frames)
            copia = dict(rotulos=rot, drop_t=0, modo='entero', tramos=[(0, frames)], franjas=[])
    elif tipo == 'replica' and len(clips) == 1 and edicion and ((edicion.get('rotulos') or []) or exacta):
        frames = m.video_frames(clips[0][1])
        tramos, modo, ref_cuts = planos_como_referencia(clips[0][1], frames, edicion)
        rot = rotulos_replica(edicion, frames, tramos, modo)
        # Réplica con Wan (vídeo 304): el clip se recorta a la duración y los cortes de la referencia aunque la
        # referencia no tenga rótulos (antes entraba con el patrón de los virales o entero).
        if rot or exacta:
            # Sin `auto`: los tramos fijos (o el clip entero), sin el patrón de los virales.
            plan_clips = [dict(role='replica', path=clips[0][1], in_frame=a, out_frame=b) for a, b in tramos]
            ref = float(edicion['duracion_s'])
            if modo == 'proporcional' and len(tramos) > 1:
                drop_f = cortes_del_montaje(tramos)[0]  # el primer cambio de plano del montaje, como en la referencia
            else:
                drop_f = tiempo_en_salida(ref_cuts[0], tramos, modo, ref, ref_cuts) if ref_cuts else 0
            drop_t = round(drop_f / FPS, 4)
            # Sin franjas difuminadas (Emmanuel, 09/12/2026: «una puta banda que tapa medio vídeo»): el prompt del clip ya
            # quita el texto de la referencia, así que difuminar su sitio tapaba vídeo limpio. Nuestro rótulo va encima.
            copia = dict(rotulos=rot, drop_t=drop_t, modo=modo, tramos=tramos, franjas=[])

    song = spec.get('song')
    personalized = (spec.get('product') or {}).get('kind') == 'cancion'
    if personalized and not song:
        raise Fallo('Falta la canción personalizada: no se monta con el audio original')
    if personalized:
        audio = dict(mode='cancion', song=song['path'], drop=0.0, product_shown={'t': 0.0},
                     music_gain_db=0, peak_limit=0.94)
    elif song:
        drop_ms = song.get('dropMs')
        if drop_ms is None:
            audio = dict(mode='cancion', song=song['path'], drop=float(song.get('startMs') or 0) / 1000,
                         product_shown={'t': 0.0})
            avisos.append('La canción no tiene el drop marcado: suena desde su inicio')
        else:
            # Gancho: el drop al empezar el cuerpo (product_shown vacío). Réplica: al empezar el 2º plano.
            shown = {} if tipo == 'gancho+cuerpo' else {'plano': 1}
            if copia:
                # Como la referencia: el drop en su primer cambio de plano (punto proporcional del clip).
                shown = {'t': copia['drop_t']}
            audio = dict(mode='cancion', song=song['path'], drop=float(drop_ms) / 1000, product_shown=shown)
        # Con cortes fijos (los de la referencia), la canción se mueve hasta ½ beat para que caigan en su beat.
        audio.update(music_gain_db=0, peak_limit=0.94, alinear_beats=True)
        if lampara:
            # El drop, en el fotograma en que se enciende: nada lo mueve después.
            audio.pop('alinear_beats', None)
            audio.update(song=lampara['song'], drop=lampara['drop'], product_shown={'t': lampara['t']})
        if spec.get('metodoWan'):
            # La mezcla aprobada: canción ×2,6 y sonido de los clips ×0,8, con limitador (montador.build_wan_mix).
            audio['mezcla_clips'] = dict(WAN_MEZCLA)
    elif spec.get('nativeAudio'):
        audio = dict(mode='nativo')
    elif (spec.get('referenceAudio') or {}).get('path'):
        # Modo «referencia»: el montador lo hace con su audio externo, desde 0 y recortado a la duración.
        audio = dict(mode='externo', path=spec['referenceAudio']['path'], offset=0, nota=NOTA_REFERENCIA)
    elif tipo == 'replica' and (len(plan_clips) == 1 or copia) and con_audio:
        audio = dict(mode='original')
    else:
        audio = dict(mode='silencio')
        avisos.append(SIN_AUDIO)
    # Con canción y un plan que no pide diálogo, el audio del clip no entra: Wan se inventa voces y cuentas que nadie
    # pidió (vídeos 22 y 8 de TaschenKniff, lotes 121 y 128, 14/12/2026). Solo suena la canción.
    sin_dialogo = 'dialogueRequired' in spec and not spec.get('dialogueRequired')
    if historia and song:
        golpe = historia.get('golpeS')
        audio.pop('alinear_beats', None)
        if golpe is not None and song.get('dropMs') is not None:
            audio['product_shown'] = {'t': golpe}
            # Con un drop demasiado temprano, la música arranca en cero, sin silencio.
            audio['song_shift_s'] = max(0, golpe - audio['drop'])
        else:
            audio['product_shown'] = {'t': 0}
        if golpe is not None and spec.get('lampara'):
            # «Desde cero» con una lámpara: el mismo cuidado, el golpe en el fotograma en que se enciende.
            rgb = ml.fotogramas_rgb(clips[0][1])
            luz = ml.fotograma_encendido(rgb, max(0, golpe - 0.35), golpe + 0.35)
            drop = song.get('dropMs')
            _, ruta, marca, nota = ml.colocar([dict(p, voz=True) for p in plan_clips], luz, song['path'],
                                              None if drop is None else drop / 1000, work)
            audio.pop('song_shift_s', None)
            audio.update(song=ruta, drop=round(marca, 4), product_shown={'t': round(luz / FPS, 4)})
        if not any(t['voz'] for t in plan_clips) and not spec.get('dialogueRequired'):
            audio['mezcla_clips'] = dict(cancion=1.0, clips=0.35, limite=0.95)
        elif spec.get('nativeAudio'):
            audio['mezcla_clips'] = dict(WAN_MEZCLA, cancion=0.35, clips=1.0)
    elif spec.get('nativeAudio') and song and not sin_dialogo:
        audio['mezcla_clips'] = dict(WAN_MEZCLA, cancion=0.35, clips=1.0)
        if not lampara:
            for clip in plan_clips:
                clip['voz'] = True
    # El contrato viaja hasta el render y su informe; audio_propio añade la voz con la canción debajo.
    if spec.get('dialogueRequired'):
        audio['dialogue_required'] = spec['dialogueRequired']
        audio['preserve_spoken_clips'] = True
    texts = spec.get('texts') or {}
    main_ref, cta_ref = textos_gancho(edicion, spec) if not (copia and copia['rotulos']) else (None, None)
    ritmo = dict((pistas or {}).get('ritmo') or {})
    if (pistas or {}).get('cta') == 'penultimo':
        # El CTA entra un corte antes: el último plano «no cabe» si dura menos que esto.
        ritmo['cta_min_s'] = round(float((ritmo.get('final') or m.PATRON['final'])[2]) + 0.1, 3)
    notas = [f"Montaje automático del vídeo {spec.get('videoId')} ({spec.get('kind')})."]
    if lampara:
        notas.append(f"Montaje de lámpara: se enciende en {lampara['t']} s y ahí cae la canción ({lampara['nota']}); "
                     f"velocidades {[p['speed'] for p in plan_clips]}.")
    elif copia:
        notas.append(f"Edición copiada de la referencia (Codex): tramos {copia['modo']} {copia['tramos']}, "
                     f"{len(copia['rotulos'])} rótulo(s) en el tiempo de la referencia, drop en {copia['drop_t']} s.")
    elif edicion and (main_ref or cta_ref):
        notas.append('Rótulos de la referencia adaptados; el CTA en el corte del último plano (gancho nuevo + cuerpos).')
    if pistas:
        notas.append(f"Referencia de edición: {pistas['planos']} planos, cuerpo {ritmo.get('body')}, final {ritmo.get('final')}, "
                     f"CTA en el {pistas.get('cta') or 'último'} corte, BPM {pistas.get('bpm')}.")
    if spec.get('_notaWan'):
        notas.append(spec['_notaWan'])
    fijos = rotulos_fijos(spec)
    if fijos:
        notas.append(f"{len(fijos)} rótulo(s) fijados por el dueño, cada uno en su plano o su segundo del montaje.")
    narrativos = None
    if not copia and edicion and edicion.get('narrativa'):
        # El cuerpo empieza tras el gancho real; nunca se arrastra el problema sobre él.
        original_transition = float(edicion['narrativa']['transitionS'])
        transition = original_transition
        if tipo == 'gancho+cuerpo':
            transition = min(transition, (gancho[1] - gancho[0]) / FPS)
        narrativos = []
        for i, r in enumerate(edicion.get('rotulos') or []):
            start = float(r['desde_s'])
            if r.get('fase') == 'problem' and start >= transition:
                continue
            if start >= original_transition:
                start = transition + (start - original_transition)
            narrativos.append(dict(role='cta' if r.get('cta') else ('main' if i == 0 else 'extra'),
                                   text=r['texto'], lines=lineas(r['texto']), start=start,
                                   fase=r.get('fase'), motivo_fase=r.get('motivo')))
    plan = dict(
        id=f"auto-{spec.get('videoId')}", version=1, tipo=tipo, clips=plan_clips, audio=audio,
        texts=fijos if fijos else copia['rotulos'] if copia and copia['rotulos'] else narrativos if narrativos else [
            dict(role='main', text=str(main_ref['texto']) if main_ref else (texts.get('main') or (spec.get('product') or {}).get('name') or ' '),
                 lines=lineas(main_ref['texto']) if main_ref else None),
            dict(role='cta', text=str(cta_ref['texto']) if cta_ref else (texts.get('cta') or cta_standard(spec)),
                 lines=lineas(cta_ref['texto']) if cta_ref else None)],
        narrativa=(edicion or {}).get('narrativa'),
        zoom=dict(enabled=False), ritmo=ritmo, font=font, notas=notas,
        **({'franjas': copia['franjas']} if copia and copia.get('franjas') else {}),
        # Con las tomas de la referencia, cada clip es UN plano continuo: los planos del montaje son sus tramos (un corte
        # falso dentro de un clip adelantaba el CTA sobre otro rótulo, vídeo 80 de EisWerk).
        **({'planos_por_tramo': True} if spec.get('tomasReferencia') and spec.get('metodoWan') else {}),
        work_dir=str(Path(work) / 'montador'), revision_dir=str(Path(work) / 'revision'),
        output=str(Path(work) / SALIDA))
    if lampara:
        plan['planos_por_tramo'] = True
        plan['ritmo']['cta_min_s'] = 0
    if historia:
        plan['planos_por_tramo'] = True
        plan['ritmo']['cta_min_s'] = 0
        if not fijos:
            plan['texts'] = rotulos_historia(spec, edicion, plan_clips)
    if personalized and spec.get('lyrics'):
        plan['subtitles'] = spec['lyrics']
    return plan, avisos


# ---------------------------------------------------------------- resumen
# Solo estos avisos invalidan el montaje (falta el informe o el render no cuadra con su línea de tiempo).
# Los avisos creativos del patrón (plano largo, corte no previsto, rótulo fuera de beat) se enseñan, no paran el lote.
AVISOS_BLOQUEANTES = ('El montador no hizo la autocomprobación', 'Fotogramas: esperados', 'La duración del render no coincide', 'Un rótulo cae fuera')


def resumen(work, copia=None):
    chk_file = Path(work) / 'revision' / f'{Path(SALIDA).stem} - autocomprobacion.json'
    if not chk_file.exists():
        return dict(ok=False, avisos=['El montador no hizo la autocomprobación'], planos=None, cortesEnBeat=None, intentos=None)
    chk = json.loads(chk_file.read_text())
    return dict(ok=bool(chk.get('ok')), avisos=list(chk.get('avisos') or [])[:20], planos=len(chk.get('planos') or []),
                cortesEnBeat=f"{chk.get('cortes_en_beat', 0)}/{len(chk.get('cortes_s') or [])}",
                intentos=len(chk.get('intentos') or []) or None)


def motivo(error):
    text = str(error).strip()
    lines = [x for x in text.splitlines() if x.strip()]
    if not lines:
        return 'El montador no pudo montar el vídeo'
    short = lines[0] if len(lines) == 1 else f'{lines[0]} {lines[-1].strip()}'
    return short[:400]


def montar(spec, work, fuente=None):
    work = Path(work)
    work.mkdir(parents=True, exist_ok=True)
    avisos = list(spec.get('avisos') or [])
    font = herramientas(avisos, fuente)
    clips = spec.get('clips') or []
    if not clips:
        raise Fallo('La ficha no trae clips')
    norm_dir = work / 'clips'
    norm_dir.mkdir(exist_ok=True)
    norm = []
    for i, c in enumerate(clips):
        if not Path(c.get('path', '')).is_file():
            raise Fallo('Falta un clip descargado')
        norm.append((c.get('role'), normalizar(c['path'], str(norm_dir / f'{i:02d}-{c.get("role")}.mp4'))))
    if spec.get('song') and not Path(spec['song'].get('path', '')).is_file():
        raise Fallo('Falta la canción descargada')
    if not spec.get('song') and spec.get('referenceAudio') and not Path(spec['referenceAudio'].get('path', '')).is_file():
        raise Fallo('Falta el audio de la referencia descargado')

    pistas = None
    ref = (spec.get('referencia') or {}).get('breakdown')
    if ref:
        try:
            pistas = pistas_referencia(json.loads(Path(ref).read_text()))
        except (OSError, ValueError) as error:
            avisos.append(f'No se pudo leer el desglose de la referencia ({error})')
        if pistas is None:
            avisos.append('La referencia de edición tiene muy pocos planos: se monta con el patrón de siempre')

    gancho = None
    hooks = [p for r, p in norm if r == 'hook']
    if spec.get('metodoWan') and hooks and any(r == 'body' for r, _ in norm):
        spec, gancho, nota = preparar_metodo_wan(spec, norm)
        spec['_notaWan'] = nota  # va a las notas del plan, no a los avisos
    elif hooks and any(r == 'body' for r, _ in norm):
        an = m.analyze_clip(hooks[0], m.CACHE / 'analisis_clips')
        objetivo = (spec.get('hookMs') or 0) / 1000 or (pistas or {}).get('gancho_s') or HOOK_MAX_S
        # La adaptación es la apertura completa, sin el recorte de un gancho corto.
        # Si la tarjeta pide cortarla antes («replica solo hasta que saca el buzo de la caja»: hookMs), hasta ahí.
        # Con tomas generadas aparte, el tramo replicado ya viene recortado: entra entero (vídeos 143 y 144).
        if spec.get('kind') == 'adaptacion_concepto' or spec.get('hookExact'):
            hasta = int(round((spec.get('hookMs') or 0) / 1000 * m.FPS)) if spec.get('hookMs') else an['frames']
            gancho = (0, max(1, min(an['frames'], hasta)))
        else:
            gancho = rango_gancho(an, objetivo, an['frames'])
    con_audio = len(norm) == 1 and not spec.get('song') and tiene_audio(norm[0][1])
    plan, mas = construir_plan(spec, norm, work, font, gancho=gancho, pistas=pistas, con_audio=con_audio)
    avisos += mas
    plan_path = work / 'plan.json'
    plan_path.write_text(json.dumps(plan, indent=1, ensure_ascii=False))

    argv = sys.argv
    sys.argv = ['montador.py', str(plan_path), '--sobrescribir']
    try:
        # Lo que el montador escribe por pantalla (su resumen) va a montador.log, junto al plan.
        with open(work / 'montador.log', 'w') as log, contextlib.redirect_stdout(log):
            m.main()
    except SystemExit as error:
        if error.code not in (None, 0):
            raise Fallo(motivo(error.code)) from None
    finally:
        sys.argv = argv
    salida = work / SALIDA
    if not salida.is_file():
        raise Fallo('El montador no dejó el vídeo')
    dur = float(json.loads(run([m.FFPROBE, '-v', 'error', '-show_entries', 'format=duration', '-of', 'json', salida]))['format']['duration'])
    copia = plan.get('tipo') == 'replica' and not any(c.get('auto') for c in plan['clips'])
    check = resumen(work, copia)
    bloqueantes = [a for a in check['avisos'] if a.startswith(AVISOS_BLOQUEANTES)]
    if not check['ok'] and (bloqueantes or not check['avisos']):
        raise Fallo("La autocomprobación del montaje falta o no es válida: " + "; ".join(bloqueantes or ['informe negativo sin motivo']))
    return dict(ok=True, salida=SALIDA, duracion_s=round(dur, 3), autocomprobacion=check, avisos=avisos,
                pistas_referencia=pistas)


def escenas(video):
    """Los planos que se ven en un vídeo ya montado, con el mismo detector de cortes que usa el montador para anclar
    los rótulos (`analyze_clip`): el mapa que recibe el editor de cambios (vídeo 172: ffmpeg veía 3 planos donde hay 7)."""
    for name in ('FFMPEG', 'FFPROBE'):
        if not Path(getattr(m, name)).exists() and shutil.which(name.lower()):
            setattr(m, name, shutil.which(name.lower()))
    if os.environ.get('MONTADOR_CACHE'):
        m.CACHE = Path(os.environ['MONTADOR_CACHE'])
    a = m.analyze_clip(video, m.CACHE / 'analisis_clips')
    # Los tiempos con la duración real del archivo (el detector cuenta fotogramas; no todos los vídeos van a 24 fps).
    try:
        dur = float(m.probe(video)['format']['duration'])
    except (Exception, SystemExit):
        dur = a['frames'] / FPS
    por_fotograma = dur / max(1, a['frames'])
    cortes, ultimo = [], 0.0
    for f in a.get('cortes_internos_f') or []:
        t = f * por_fotograma
        if 0.3 <= t <= dur - 0.3 and t - ultimo >= 0.3:
            cortes.append(round(t, 3))
            ultimo = t
    return dict(ok=True, duracion_s=round(dur, 3), cortes_s=cortes)


def main(args=None):
    args = list(sys.argv[1:] if args is None else args)
    if args[:1] == ['--escenas'] and len(args) == 2:
        # Solo el mapa de un vídeo montado (lo usa `mapa-montaje.ts`): JSON en la salida.
        try:
            print(json.dumps(escenas(args[1])))
        except Exception as error:  # noqa: BLE001
            print(json.dumps(dict(ok=False, error=str(error)[:300])))
        return 0
    fuente = None
    if '--fuente' in args:
        i = args.index('--fuente')
        fuente = args[i + 1]
        del args[i:i + 2]
    if len(args) != 2:
        sys.exit(__doc__)
    spec_path, work = Path(args[0]), Path(args[1])
    work.mkdir(parents=True, exist_ok=True)
    try:
        result = montar(json.loads(spec_path.read_text()), work, fuente)
    except Fallo as error:
        result = dict(ok=False, error=str(error))
    except Exception as error:  # cualquier otro fallo: el motivo, sin rutas largas
        result = dict(ok=False, error=motivo(f'{type(error).__name__}: {error}'))
    (work / RESULTADO).write_text(json.dumps(result, ensure_ascii=False, indent=1, allow_nan=False, default=str))
    print(json.dumps({k: v for k, v in result.items() if k != 'pistas_referencia'}, ensure_ascii=False))
    return 0 if result['ok'] else 1


if __name__ == '__main__':
    sys.exit(main())
