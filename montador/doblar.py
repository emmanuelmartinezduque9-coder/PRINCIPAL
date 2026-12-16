#!/usr/bin/env python3
"""doblar: «Traducir el diálogo al alemán» — separa la voz de la música, y vuelve a mezclar la voz doblada.

Copia de lo que funcionó en Codex el 19/11/2026 (`EDITOR/dialogue_stems.py` + `EDITOR/reference_dubbing.py`,
prueba real `AUTOMATIZACION SEGA/Audio/Pruebas/Df5AlGsNWCn/DE`):
  1. BandIt v2, checkpoint multilingüe (Watcharasupat et al., pesos CC BY-SA 4.0), separa el audio en
     voz (`speech`), música (`music`) y efectos (`sfx`), canal a canal, a 48 kHz.
  2. Un MP4 con SOLO la voz (`dialogue-only.mp4`) se sube a Higgsfield, modelo `dubbing`
     (`target_language: deu`), que la vuelve a decir en alemán. Eso lo hace la web (montaje-nube.ts).
  3. La voz alemana se mezcla sobre la música y los efectos ORIGINALES, sin tocarlos:
     `amix=inputs=3:normalize=0` + limitador a 0,98 (el mismo filtro de Codex). La duración no cambia.

Única diferencia con Codex: el modelo corre en ONNX (la conversión de rea-video, mismos pesos, ya en la imagen de
Railway) en vez de PyTorch, para no meter PyTorch en la imagen. `test_doblar.py` comprueba que da lo mismo.

Uso (`--resultado <archivo.json>` antes de la orden deja también el resultado en ese archivo):
  python doblar.py transcribir <audio_o_video>
      → canción entera con Whisper large-v3-turbo, idioma, frases y palabras con tiempos (sin separación ni VAD).
  python doblar.py separar <audio_o_video> <carpeta> [--video <referencia.mp4>]
      → carpeta/{mix,speech,music,sfx}.wav y carpeta/dialogue-only.mp4 (la voz sobre la imagen de la referencia
        si se da; si no, sobre negro). Imprime un JSON con niveles por pista, `voz` (si hay palabras, su idioma y sus
        frases con los datos de Whisper) y `candidatas` (frases del mismo idioma que quedaron en la música).
  python doblar.py rescatar <carpeta> [desde:hasta …] [--video ref.mp4]
      → pasa a la voz las frases de la música que son habla y rehace dialogue-only.mp4.
  python doblar.py mezclar <carpeta> <doblaje.mp4|wav> <salida.m4a>
      → salida.m4a = música + efectos originales + voz doblada, con la duración del original.
  python doblar.py comprobar <montaje.m4a> [--origen en] [--destino de]
      → las frases que siguen en el idioma original (Whisper, idioma frase a frase).
  python doblar.py tramo <carpeta> <desde> <hasta> <trozo.mp4> [--video ref.mp4]
      → el MP4 con solo la voz de ese trozo (moviendo a la voz lo que quedara en la música), para volver a doblarlo.
  python doblar.py injertar <voz_doblada> <trozo_doblado> <desde> <salida.wav>
      → la voz doblada con el trozo nuevo en su sitio.
  python doblar.py verificar <montaje.mp4> <carpeta> --destino de [--origen en]
      → comprobación final del vídeo montado: separa su voz y la voz que haya en la música y devuelve en `quedan` las
        frases que siguen sonando en el idioma original (Whisper large-v3-turbo). `doblaje.ts` decide con Claude si son
        diálogo (entonces el montaje no vale y se vuelve a doblar) o la letra de una canción (se queda igual).
"""
import argparse
import json
import os
import subprocess
import sys
from pathlib import Path

import numpy as np

RATE = 48000
STEMS = ('speech', 'music', 'sfx')  # orden de las máscaras del modelo (rea-video las llama speech/music/effects)
TOLERANCIA_S = 0.15  # la de Codex: si el doblaje dura distinto, no se mezcla
NEGRO = 'color=c=black:s=720x1280:r=24'


class Fallo(Exception):
    """Un motivo para la persona."""


def ffmpeg(*args, entrada=None):
    r = subprocess.run(['ffmpeg', '-nostdin', '-v', 'error', '-y', *map(str, args)], input=entrada, capture_output=True)
    if r.returncode:
        raise Fallo(f'ffmpeg falló: {r.stderr.decode(errors="replace").strip().splitlines()[-1:]}')
    return r.stdout


def duracion(path):
    out = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', str(path)],
                         capture_output=True, text=True)
    try:
        return float(out.stdout.strip())
    except ValueError:
        raise Fallo(f'No se puede leer la duración de {Path(path).name}') from None


def tiene_audio(path):
    out = subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0',
                          str(path)], capture_output=True, text=True)
    return bool(out.stdout.strip())


def modelo():
    """La sesión ONNX de BandIt v2 (rea-video la baja una vez a $REA_VIDEO_MODELS y comprueba su SHA-256)."""
    try:
        import onnxruntime as ort
        from rea_video import effects
        from rea_video.stems import MODEL_THREADS
    except ImportError as error:
        raise Fallo(f'Falta rea-video/onnxruntime para separar la voz ({error})') from None
    so = ort.SessionOptions()
    so.intra_op_num_threads = MODEL_THREADS
    return effects, ort.InferenceSession(str(effects.ensure_model()), so, providers=['CPUExecutionProvider'])


def rms_db(x):
    return round(float(20 * np.log10(np.sqrt(np.mean(np.square(x, dtype='float64'))) + 1e-9)), 1)


# large-v3-turbo (25/11/2026): `base` oía «Der hier ist nur für mich» como español al 16 % y `small` como inglés; el
# turbo transcribe bien las frases cortas dobladas y la voz sobre villancicos (lote 10). Se puede cambiar con
# WHISPER_MODELO para las pruebas.
WHISPER_MODELO = os.environ.get('WHISPER_MODELO') or 'large-v3-turbo'
UMBRAL_VOZ_DB = -45.0
UMBRAL_IDIOMA = 0.5
# Una frase sigue en el idioma original si Whisper lo da como el más probable con al menos esta probabilidad y dura
# al menos MIN_FRASE_S: en frases cortas dobladas el turbo duda (la alemana «Der hier ist nur für mich» salió «en» al
# 0,25) y el inglés de verdad sale al 0,99–1,00. Lo más corto («Ja.») no se puede juzgar.
UMBRAL_ORIGINAL = 0.5
MIN_FRASE_S = 0.6
# Y al menos dos palabras: una palabra suelta («I.», «Yeah») suele ser un trozo de la canción que Claude no puede
# reconocer sin más (vídeo 46: «I.» de «but the fire is so delightful» se dobló como diálogo).
MIN_PALABRAS = 2


RELLENO_S = 0.25      # margen alrededor de una frase al moverla o doblarla
FUNDIDO_S = 0.04
WHISPER_RATE = 16000


def whisper():
    """El modelo Whisper large-v3-turbo (faster-whisper, CPU) o `None` si no está instalado."""
    try:
        from faster_whisper import WhisperModel
    except ImportError:
        return None
    return WhisperModel(WHISPER_MODELO, device='cpu', compute_type='int8',
                        download_root=os.environ.get('WHISPER_MODELS') or str(Path.home() / '.cache' / 'principal-whisper'))


def leer(path, rate=RATE):
    """Audio estéreo float32 [n, 2] a `rate`."""
    raw = ffmpeg('-i', path, '-map', '0:a:0', '-vn', '-ac', '2', '-ar', rate, '-f', 'f32le', 'pipe:1')
    return np.frombuffer(raw, dtype='<f4').reshape(-1, 2).copy()


def escribir_wav(path, datos, rate=RATE):
    ffmpeg('-f', 'f32le', '-ar', rate, '-ac', 2, '-i', 'pipe:0', '-c:a', 'pcm_f32le', path,
           entrada=np.ascontiguousarray(datos, dtype='<f4').tobytes())


def mono16k(x):
    """[n, 2] a 48 kHz → mono a 16 kHz para Whisper."""
    m = x.mean(axis=1).astype(np.float32)
    n = int(len(m) * WHISPER_RATE / RATE)
    return np.interp(np.linspace(0, len(m) - 1, n), np.arange(len(m)), m).astype(np.float32)


MAX_NO_HABLA = 0.6  # `no_speech_prob` de Whisper por encima de esto: no es habla
UMBRAL_CANDIDATA = 0.3  # idioma de una frase de la música para ofrecérsela a Claude (habla o canto)


def frases(modelo, x, vad=True, idiomas=()):
    """Frases de `x` ([n, 2] a 48 kHz) con su idioma (frase a frase) y lo seguro que está Whisper de que es habla:
    [{desde, hasta, texto, idioma, prob, no_habla, confianza}] (`no_habla` = `no_speech_prob`, `confianza` =
    `avg_logprob`). Sirven para decidir si es diálogo o letra cantada (`doblaje.ts` lo pregunta a Claude)."""
    audio = mono16k(x)
    trozos, _ = modelo.transcribe(audio, vad_filter=vad, beam_size=1)
    out = []
    for t in trozos:
        texto = t.text.strip()
        if not texto:
            continue
        a, b = int(t.start * WHISPER_RATE), int(t.end * WHISPER_RATE)
        trozo = audio[a:max(b, a + WHISPER_RATE // 2)]
        idioma, prob, todos = modelo.detect_language(trozo) if len(trozo) >= WHISPER_RATE // 4 else (None, 0.0, None)
        f = dict(desde=round(t.start, 2), hasta=round(t.end, 2), texto=texto[:200], idioma=idioma,
                 prob=round(float(prob), 2), no_habla=round(float(t.no_speech_prob), 2),
                 confianza=round(float(t.avg_logprob), 2))
        if idiomas:
            p = dict(todos or [])
            f['probs'] = {i: round(float(p.get(i, 0.0)), 2) for i in idiomas if i}
        out.append(f)
    return out



def transcribir(fuente):
    """Canción de referencia entera con Whisper, sin separar pistas ni filtrar el canto con VAD."""
    if not tiene_audio(fuente):
        raise Fallo('La referencia no trae audio para crear la canción')
    w = whisper()
    if w is None:
        raise Fallo('Falta Whisper para transcribir la canción de referencia')
    trozos, info = w.transcribe(str(fuente), vad_filter=False, beam_size=1, word_timestamps=True)
    lista, words = [], []
    for t in trozos:
        lista.append(dict(desde=round(t.start, 3), hasta=round(t.end, 3), texto=t.text.strip(),
                          no_habla=getattr(t, 'no_speech_prob', None), confianza=getattr(t, 'avg_logprob', None),
                          prob=getattr(info, 'language_probability', None)))
        for word in t.words or []:
            words.append(dict(word=word.word.strip(), startMs=round(word.start * 1000), endMs=round(word.end * 1000)))
    texto = ' '.join(f['texto'] for f in lista).strip()
    if not texto:
        raise Fallo('Whisper no pudo transcribir la canción de referencia')
    return dict(ok=True, idioma=info.language, texto=texto, frases=lista, words=words, segundos=duracion(fuente))


def en_idioma_original(f, origen, destino):
    """¿La frase `f` (de `frases`) sigue en el idioma original? Habla (no_habla ≤ MAX_NO_HABLA), de al menos MIN_FRASE_S,
    que no está en el idioma del anuncio y cuyo idioma más probable es el original (o, sin saberlo, otro) con al menos
    UMBRAL_ORIGINAL. Las dudas de Whisper en frases cortas dobladas no cuentan."""
    if not f.get('idioma') or f['idioma'] == destino or f['no_habla'] > MAX_NO_HABLA:
        return False
    if f['hasta'] - f['desde'] < MIN_FRASE_S:
        return False
    if len([p for p in f.get('texto', '').split() if any(c.isalpha() or c.isdigit() for c in p)]) < MIN_PALABRAS:
        return False
    if origen and f['idioma'] != origen:
        return False
    return f['prob'] >= UMBRAL_ORIGINAL


def detectar_dialogo(modelo, voz_wav, voz_db):
    """¿Hay voz con palabras en la pista de voz y en qué idioma? Sin palabras, con una voz casi muda o con un idioma
    dudoso (< 0,5) no hay. Devuelve también sus `frases`; si es HABLA o CANTO lo decide después `doblaje.ts` (Claude con
    el texto y los datos de Whisper). `None` si falta Whisper: entonces no se dobla."""
    if voz_db < UMBRAL_VOZ_DB:
        return dict(hay=False, idioma=None, probabilidad=None, texto='', motivo='voz casi muda', frases=[])
    if modelo is None:
        return None
    trozos, info = modelo.transcribe(str(voz_wav), vad_filter=True, beam_size=1, without_timestamps=True)
    texto = ' '.join(t.text for t in trozos).strip()
    prob = round(float(info.language_probability), 2)
    hay = bool(texto) and prob >= UMBRAL_IDIOMA
    lista = [f for f in frases(modelo, leer(voz_wav)) if f['no_habla'] <= MAX_NO_HABLA] if hay else []
    return dict(hay=hay, idioma=info.language, probabilidad=prob, texto=texto[:300], frases=lista,
                motivo=None if hay else ('sin palabras' if not texto else 'idioma dudoso'))


def voces_mdx(x):
    """Las voces de `x` ([n, 2] a 48 kHz) con UVR MDX-Net (rea-video): (voces, resto) a 48 kHz."""
    from rea_video import stems as mdx
    tmp = Path(os.environ.get('TMPDIR') or '/tmp') / f'doblar-mdx-{os.getpid()}.wav'
    try:
        escribir_wav(tmp, x)
        mezcla = mdx.load_stereo(tmp)  # [2, n] a 44,1 kHz
        voces, _ = mdx.separate(mezcla)
        escribir_wav(tmp, voces.T, rate=mdx.SR)
        v = leer(tmp)
    finally:
        tmp.unlink(missing_ok=True)
    n = min(len(v), len(x))
    v = np.pad(v[:n], ((0, len(x) - n), (0, 0)))
    return v, x - v


def ventana(n, a, b):
    """Peso 0–1 de la ventana [a, b) (muestras) con fundidos, sobre n muestras."""
    w = np.zeros(n, np.float32)
    a, b = max(0, a), min(n, b)
    if b <= a:
        return w
    f = max(1, int(FUNDIDO_S * RATE))
    w[a:b] = 1
    w[a:a + f] = np.linspace(0, 1, min(f, b - a))
    w[max(a, b - f):b] = np.linspace(1, 0, b - max(a, b - f))
    return w


def ampliar(voces, a, b, hueco=0.3, maximo=1.2, umbral_db=-42.0):
    """Amplía [a, b] (s) hacia los lados mientras sigan sonando voces (`voces`, [n, 2] a 48 kHz) con huecos de como mucho
    `hueco` s y hasta `maximo` s por lado: Whisper corta tarde o temprano las frases gritadas o pegadas a otra."""
    paso = int(0.05 * RATE)
    m = voces.mean(axis=1)
    n = len(m) // paso
    db = 20 * np.log10(np.sqrt(np.mean(np.square(m[:n * paso].reshape(n, paso), dtype='float64'), axis=1)) + 1e-9)
    activo = db > umbral_db

    def borde(i, d):
        limite, sin_voz = int(maximo / 0.05), 0
        j = i
        for k in range(1, limite + 1):
            t = i + d * k
            if not 0 <= t < n:
                break
            if activo[t]:
                j, sin_voz = t, 0
            else:
                sin_voz += 1
                if sin_voz * 0.05 > hueco:
                    break
        return j

    ia, ib = min(n - 1, max(0, int(a / 0.05))), min(n - 1, max(0, int(b / 0.05)))
    return round(borde(ia, -1) * 0.05, 2), round((borde(ib, 1) + 1) * 0.05, 2)


def mover_voz_de_la_musica(carpeta, tramos):
    """La voz que BandIt dejó en la música (o en los efectos) dentro de `tramos` [(desde, hasta) s] pasa a la pista de voz
    (UVR MDX separa voces y resto en esos trozos); fuera de ellos la música no se toca."""
    voz, musica, efectos = (leer(carpeta / f'{n}.wav') for n in STEMS)
    peso = np.zeros(len(musica), np.float32)
    for a, b in tramos:
        peso = np.maximum(peso, ventana(len(musica), int((a - RELLENO_S) * RATE), int((b + RELLENO_S) * RATE)))
    for nombre, pista in (('music', musica), ('sfx', efectos)):
        v, _ = voces_mdx(pista)
        movida = v * peso[:, None]
        voz = voz + movida
        pista -= movida
        escribir_wav(carpeta / f'{nombre}.wav', pista)
    escribir_wav(carpeta / 'speech.wav', voz)


def video_dialogo(carpeta, video, salida, desde=None, hasta=None):
    """MP4 con SOLO la voz (la que se sube a Higgsfield), con la imagen de la referencia o negro; con `desde`/`hasta`,
    solo ese trozo. La duración se fija con `-t` (con la fuente negra infinita, `-shortest` se pasa casi un segundo)."""
    corte = (['-ss', f'{desde:.3f}', '-to', f'{hasta:.3f}'] if desde is not None else [])
    largo = (hasta - desde) if desde is not None else duracion(carpeta / 'speech.wav')
    fin = ['-t', f'{largo:.3f}']
    if video and Path(video).is_file():
        ffmpeg(*corte, '-i', video, *corte, '-i', carpeta / 'speech.wav', '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'libx264',
               '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '256k', *fin, salida)
    else:
        ffmpeg('-f', 'lavfi', '-i', NEGRO, *corte, '-i', carpeta / 'speech.wav', '-map', '0:v:0', '-map', '1:a:0', '-c:v',
               'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '256k', *fin, salida)


def pistas_bandit(x):
    effects, sesion = modelo()
    # Como en Codex: canal a canal (el modelo es mono).
    return np.stack([effects.separate(np.ascontiguousarray(x[:, c]), sesion) for c in range(2)], axis=-1)  # 3, n, 2


def separar(fuente, carpeta, video=None, destino=None):
    """Voz, música y efectos de `fuente` en `carpeta` (WAV estéreo de 48 kHz en coma flotante) y `dialogue-only.mp4`.
    Las frases en otro idioma que el anuncio que haya en la música y los efectos salen como `candidatas` (BandIt mete a
    veces el diálogo en la música), sin mover nada; `doblaje.ts` decide con Claude si cada frase es habla o letra
    cantada y solo dobla la habla (`rescatar`). Una canción no se traduce nunca."""
    carpeta = Path(carpeta)
    carpeta.mkdir(parents=True, exist_ok=True)
    if not tiene_audio(fuente):
        raise Fallo('La referencia no trae audio: no hay diálogo que traducir')
    x = leer(fuente)
    if len(x) < RATE // 2:
        raise Fallo('El audio de la referencia dura menos de medio segundo')
    pistas = pistas_bandit(x)
    escribir_wav(carpeta / 'mix.wav', x)
    for i, nombre in enumerate(STEMS):
        escribir_wav(carpeta / f'{nombre}.wav', pistas[i])
    r = dict(ok=True, segundos=round(len(x) / RATE, 3), mix_db=rms_db(x),
             **{f'{n}_db': rms_db(pistas[i]) for i, n in enumerate(STEMS)})
    w = whisper()
    voz = detectar_dialogo(w, carpeta / 'speech.wav', r['speech_db'])
    candidatas = []
    if w is not None:
        # También con la voz muda: BandIt mete a veces TODO el diálogo en la música (vídeo 22: «Three, two, one,
        # let's…»). Son solo candidatas: Claude decide frase a frase si son habla o la letra de la canción.
        for i, nombre in ((1, 'music'), (2, 'sfx')):
            voces, _ = voces_mdx(pistas[i])  # Whisper oye mejor las voces aisladas que la música entera
            for f in frases(w, voces):
                # Umbral bajo a propósito: en frases cortas Whisper duda del idioma (la cuenta atrás del vídeo 22 salió
                # «en» al 0,50 una vez y por debajo otra, y se quedó sin doblar). Quien decide es Claude (habla/canto).
                if f['idioma'] and f['idioma'] != destino and f['prob'] >= UMBRAL_CANDIDATA and f['no_habla'] <= MAX_NO_HABLA:
                    a, b = ampliar(voces, f['desde'], f['hasta'])
                    candidatas.append(dict(f, pista=nombre, desde=a, hasta=b))
    dialogo = carpeta / 'dialogue-only.mp4'
    video_dialogo(carpeta, video, dialogo)
    # Lo que se oye en el audio entero (contexto para decidir habla o canto: una frase sola no dice si es un verso;
    # lote 11, vídeo 65).
    mezcla = [dict(f, pista='mezcla') for f in frases(w, x)] if w is not None else []
    r.update(dialogo=str(dialogo), voz=voz, candidatas=candidatas, mezcla=mezcla)
    return r


UMBRAL_MUJER_HZ = 165.0   # tono medio por encima: voz de mujer (o de niño); por debajo de 145 Hz, de hombre
UMBRAL_HOMBRE_HZ = 145.0
F0_MIN, F0_MAX = 60.0, 600.0


def tono_de(x, a, b):
    """Tono de la voz de `x` ([n, 2] a 48 kHz) en [a, b] s: mediana del tono (Hz) en lo sonoro, qué parte de lo que suena
    tiene tono (una voz susurrada casi no tiene), volumen y género estimado. `None` si ahí no suena nada."""
    import librosa
    y = x[max(0, int(a * RATE)):max(0, int(b * RATE))].mean(axis=1).astype(np.float32)
    if len(y) < RATE // 5:
        return None
    y = librosa.resample(y, orig_sr=RATE, target_sr=16000)
    rms = librosa.feature.rms(y=y, frame_length=1024, hop_length=256)[0]
    activo = rms > 10 ** (-45 / 20)
    if activo.sum() < 4:
        return None
    f0, sonoro, _ = librosa.pyin(y, fmin=F0_MIN, fmax=F0_MAX, sr=16000, frame_length=1024, hop_length=256)
    n = min(len(activo), len(sonoro))
    activo, sonoro, f0 = activo[:n], sonoro[:n], f0[:n]
    validos = f0[activo & sonoro & ~np.isnan(f0)]
    # Pegado al suelo del rango: no es un tono de verdad (ruido o voz susurrada sin vibración de las cuerdas vocales).
    validos = validos[validos > F0_MIN * 1.15]
    con_tono = float(len(validos)) / float(activo.sum())
    mediana = float(np.median(validos)) if len(validos) >= 3 else None
    genero = None if mediana is None else 'mujer' if mediana >= UMBRAL_MUJER_HZ else 'hombre' if mediana < UMBRAL_HOMBRE_HZ else None
    mascara = np.zeros(len(y), bool)
    rep = np.repeat(activo, 256)[:len(y)]
    mascara[:len(rep)] = rep
    return dict(f0=None if mediana is None else round(mediana, 1), con_tono=round(con_tono, 2),
                db=round(float(20 * np.log10(np.sqrt(np.mean(np.square(y[mascara]))) + 1e-9)), 1),
                genero=genero, susurro=con_tono < 0.25)


def voces(carpeta, doblaje, ventanas):
    """Por cada ventana de diálogo, el tono de la voz original (pista de voz de `carpeta`, tras `rescatar`) y el de la
    voz doblada (`doblaje`): si el doblaje cambió el género o salió susurrado, `doblaje.ts` rehace esa frase con una voz
    del género de la referencia (vídeo 165: mujer gritando de alegría → voz de hombre susurrando)."""
    original = leer(Path(carpeta) / 'speech.wav')
    doblada = leer(doblaje) if doblaje else None
    salida = []
    for a, b in ventanas:
        o = tono_de(original, a, b)
        d = tono_de(doblada, a, b) if doblada is not None else None
        mal = []
        if o and d:
            if o['genero'] and d['genero'] and o['genero'] != d['genero']:
                mal.append(f"el doblaje suena a {d['genero']} y la referencia a {o['genero']}")
            if d['susurro'] and not o['susurro']:
                mal.append('el doblaje sale susurrado (casi sin tono) y la referencia no')
        salida.append(dict(desde=a, hasta=b, original=o, doblada=d, mal=mal))
    return dict(ok=True, ventanas=salida)


def colocar(base, salida, clips, segundos=None):
    """Voz doblada `base` (o silencio de `segundos` s) con cada clip (ruta, desde, hasta) en su ventana: dentro de la
    ventana se quita la voz de `base` y suena el clip, sin el silencio de sus bordes, acelerado si no cabe (como mucho
    1,35×; si aun así no cabe, se corta con un fundido). Fuera de las ventanas, `base` queda igual."""
    if base:
        x = leer(base)
    else:
        if not segundos:
            raise Fallo('Sin voz base hace falta la duración')
        x = np.zeros((int(segundos * RATE), 2), np.float32)
    x = x.copy()
    hechos = []
    for ruta, a, b in clips:
        ia, ib = max(0, int(a * RATE)), min(len(x), int(b * RATE))
        if ib <= ia:
            continue
        nivel = _rms_activo(x[ia:ib])
        x[ia:ib] *= (1 - ventana(len(x), ia, ib))[ia:ib, None]
        c = leer(ruta)
        m = np.abs(c).max(axis=1)
        sonido = np.nonzero(m > 10 ** (-40 / 20))[0]
        if len(sonido):
            c = c[max(0, sonido[0] - RATE // 50):sonido[-1] + RATE // 20]
        # Al volumen de la voz que sustituye (la frase nueva de ElevenLabs sale ~5 dB más baja: vídeo 165).
        propio = _rms_activo(c)
        ganancia = 1.0 if not nivel or not propio else float(np.clip(nivel / propio, 0.25, 4.0))
        c = c * ganancia
        hueco = ib - ia
        ritmo = 1.0
        if len(c) > hueco:
            ritmo = min(1.35, len(c) / hueco)
            if ritmo > 1.001:
                tmp = Path(str(salida) + f'.clip{len(hechos)}.wav')
                escribir_wav(tmp, c)
                c = leer_ritmo(tmp, ritmo)
                tmp.unlink(missing_ok=True)
        if len(c) > hueco:
            c = c[:hueco] * ventana(hueco, 0, hueco)[:, None]
        x[ia:ia + len(c)] += c
        hechos.append(dict(desde=a, hasta=b, ritmo=round(ritmo, 3), segundos=round(len(c) / RATE, 2), ganancia_db=round(20 * np.log10(ganancia), 1)))
    escribir_wav(salida, x)
    return dict(ok=True, salida=str(salida), clips=hechos)


def _rms_activo(x, umbral_db=-45.0):
    """Volumen (RMS) de lo que suena en `x` (tramos de 50 ms por encima de `umbral_db`); 0 si no suena nada."""
    paso = int(0.05 * RATE)
    m = x.mean(axis=1) if x.ndim == 2 else x
    n = len(m) // paso
    if n == 0:
        return 0.0
    tramos = np.sqrt(np.mean(np.square(m[:n * paso].reshape(n, paso), dtype='float64'), axis=1))
    activos = tramos[tramos > 10 ** (umbral_db / 20)]
    return float(np.sqrt(np.mean(np.square(activos)))) if len(activos) else 0.0


def leer_ritmo(path, ritmo):
    """`path` acelerado `ritmo` veces sin cambiar el tono (atempo de ffmpeg)."""
    raw = ffmpeg('-i', path, '-filter:a', f'atempo={ritmo:.4f}', '-ac', '2', '-ar', RATE, '-f', 'f32le', 'pipe:1')
    return np.frombuffer(raw, dtype='<f4').reshape(-1, 2).copy()


def rescatar(carpeta, tramos, video=None, habla=None):
    """Deja en la pista de voz SOLO lo que es habla: pasa a la voz la voz de la música en `tramos` [(desde, hasta)] (frases
    de habla que BandIt dejó en la música) y, con `habla` (todas las ventanas de habla), devuelve a la música lo que la
    voz tenga fuera de ellas (canto: no se dobla y sigue sonando igual). Rehace `dialogue-only.mp4`."""
    carpeta = Path(carpeta)
    if tramos:
        mover_voz_de_la_musica(carpeta, tramos)
    if habla is not None:
        voz, musica = leer(carpeta / 'speech.wav'), leer(carpeta / 'music.wav')
        peso = np.zeros(len(voz), np.float32)
        for a, b in habla:
            peso = np.maximum(peso, ventana(len(voz), int((a - RELLENO_S) * RATE), int((b + RELLENO_S) * RATE)))
        n = min(len(voz), len(musica))
        fuera = voz[:n] * (1 - peso[:n, None])
        escribir_wav(carpeta / 'music.wav', musica[:n] + fuera)
        escribir_wav(carpeta / 'speech.wav', voz[:n] - fuera)
    video_dialogo(carpeta, video, carpeta / 'dialogue-only.mp4')
    return dict(ok=True, tramos=[[a, b] for a, b in tramos], habla=[[a, b] for a, b in (habla or [])])


def comprobar(audio, origen, destino, ventanas=None):
    """Frases del montaje doblado que siguen en el idioma ORIGINAL del diálogo (`origen`) DENTRO de las ventanas del
    diálogo (`ventanas` [(desde, hasta)]; fuera está la canción, que no se traduce nunca): [{desde, hasta, texto, idioma}].
    Whisper detecta el idioma frase a frase."""
    w = whisper()
    if w is None:
        return None
    quedan = []
    oidas = frases(w, leer(audio))
    comprobar.oidas = oidas  # todo lo oído: `doblaje.ts` mira además si la traducción tiene sentido
    for f in oidas:
        dentro = ventanas is None or any(f['desde'] < b + RELLENO_S and f['hasta'] > a - RELLENO_S for a, b in ventanas)
        if dentro and en_idioma_original(f, origen, destino):
            quedan.append(dict(desde=f['desde'], hasta=f['hasta'], texto=f['texto'][:120], idioma=f['idioma'], probabilidad=f['prob']))
    return quedan


def verificar(video, carpeta, destino, origen=None):
    """Comprobación final del vídeo montado (orden del dueño, 25/11/2026: nunca se entrega un diálogo sin traducir):
    separa su audio como al doblar (BandIt: voz; UVR MDX: la voz que quede en la música y los efectos) y devuelve las
    frases que siguen en el idioma original, con su pista. Si son diálogo o una canción lo decide `doblaje.ts`."""
    carpeta = Path(carpeta)
    carpeta.mkdir(parents=True, exist_ok=True)
    if not tiene_audio(video):
        return dict(ok=True, comprobado=True, quedan=[], frases=[])
    x = leer(video)
    w = whisper()
    if w is None:
        raise Fallo('Falta Whisper para comprobar el idioma del vídeo montado')
    effects, sesion = modelo()
    pistas = np.stack([effects.separate(np.ascontiguousarray(x[:, c]), sesion) for c in range(2)], axis=-1)
    oidas, quedan = [], []
    # También el audio entero: una letra traducida cantada sobre la música no siempre queda en la voz ni en las voces de
    # la música (lote 11, vídeo 65).
    fuentes = [('voz', pistas[0])] + [(n, voces_mdx(pistas[i])[0]) for i, n in ((1, 'music'), (2, 'sfx'))] + [('mezcla', x)]
    for nombre, pista in fuentes:
        if rms_db(pista) < UMBRAL_VOZ_DB:
            continue
        for f in frases(w, pista, idiomas=(origen, destino)):
            f = dict(f, pista=nombre)
            oidas.append(f)
            if en_idioma_original(f, origen, destino):
                quedan.append(f)
    return dict(ok=True, comprobado=True, quedan=quedan, frases=oidas)


def tramo(carpeta, desde, hasta, salida, video=None):
    """Prepara un trozo para volver a doblarlo: la voz que quede en la música en [desde, hasta] pasa a la pista de voz y
    se hace el MP4 con solo ese trozo de voz (con margen)."""
    carpeta = Path(carpeta)
    mover_voz_de_la_musica(carpeta, [(desde, hasta)])
    a = max(0.0, desde - RELLENO_S)
    b = min(duracion(carpeta / 'speech.wav'), hasta + RELLENO_S)
    video_dialogo(carpeta, video, salida, a, b)
    return dict(ok=True, desde=round(a, 3), hasta=round(b, 3), salida=str(salida))


def injertar(doblaje, trozo, desde, salida):
    """La voz doblada entera con el trozo vuelto a doblar puesto en su sitio (desde `desde` s), con fundidos."""
    voz = leer(doblaje)
    nuevo = leer(trozo)
    a = int(desde * RATE)
    b = min(len(voz), a + len(nuevo))
    w = ventana(len(voz), a, b)[:, None]
    pieza = np.zeros_like(voz)
    pieza[a:b] = nuevo[:b - a]
    escribir_wav(salida, voz * (1 - w) + pieza * w)
    return dict(ok=True, salida=str(salida))


def restaurar(doblado, original, salida, ventanas):
    """El audio doblado con el ORIGINAL puesto en `ventanas` [(desde, hasta)] (letra de una canción que se tradujo: vuelve
    tal cual, sin doblar otra vez), con fundidos. Misma duración que el doblado."""
    d, o = leer(doblado), leer(original)
    n = len(d)
    o = np.pad(o[:n], ((0, max(0, n - len(o))), (0, 0)))
    peso = np.zeros(n, np.float32)
    for a, b in ventanas:
        peso = np.maximum(peso, ventana(n, int(a * RATE), int(b * RATE)))
    tmp = Path(salida).with_suffix('.wav')
    escribir_wav(tmp, d * (1 - peso[:, None]) + o * peso[:, None])
    ffmpeg('-i', tmp, '-c:a', 'aac', '-b:a', '256k', '-ar', RATE, salida)
    tmp.unlink(missing_ok=True)
    return dict(ok=True, salida=str(salida), ventanas=[[a, b] for a, b in ventanas])


ANTES_S, DESPUES_S = 0.25, 0.5  # margen de la voz doblada alrededor de cada ventana de diálogo
HUECO_ANTES_S, HUECO_DESPUES_S = 0.12, 0.2  # lo que se quita de la voz original alrededor de cada frase
FUNDIDO_MEZCLA_S = 0.06
TECHO = 0.98
UMBRAL_HABLADA_DB = -42.0  # por encima, en la pista de voz (o en la doblada), hay alguien hablando
# Techo del limitador en la zona del doblaje, con margen para el AAC del montaje (vídeo 165: con 0,89 el montaje 231 salió
# a 0,899, por encima de −1 dBFS). La comprobación exige ≤ PICO_MAX (−1 dBFS) en el audio ya codificado.
LIMITE_PICO = 0.84
PICO_MAX = 0.891
# La voz doblada sola, antes de sumarla a la música: sus picos se bajan a este techo (vídeo 165: la voz rehecha, igualada en
# volumen, llegaba a 1,77 y el limitador de la mezcla tenía que bajar 7,7 dB de golpe la música con ella: sonaba bombeada
# y distorsionada). Limitada la voz, la música apenas se toca.
LIMITE_VOZ = 0.6
# Dentro del habla ORIGINAL no puede quedar voz (fuera se conserva el canto, vídeo 189).
# Orden de Emmanuel, 30/11/2026, vídeo 165: «quiero que separes completamente la
# canción del diálogo, que la canción se escuche limpia»). Se mide en la música que queda debajo del doblaje: la voz que
# encuentra el separador de voces en su tramo de 100 ms más fuerte (por debajo de UMBRAL_VOZ_FONDO_DB, nada audible bajo una
# voz a −16 dB) y Whisper no tiene que entender ninguna palabra en ella.
UMBRAL_VOZ_FONDO_DB = -45.0
SILENCIO_VOZ_FONDO_DB = -60.0  # por debajo, ni se pregunta a Whisper (con nada, se inventa «Thank you.»)


def limitar(x, zona, limite=LIMITE_PICO):
    """Baja el volumen de `x` ([n, 2]) SOLO en `zona` (0–1 por muestra) lo justo para que ningún pico pase de `limite`:
    ganancia por bloques de 2 ms con anticipación y retención de 10 ms y vuelta suave en 120 ms. Sin recortar la onda
    (el recorte suena a distorsión). Fuera de la zona, la señal no se toca."""
    n = len(x)
    paso = max(1, int(0.002 * RATE))
    k = -(-n // paso)
    pico = np.pad(np.abs(x).max(axis=1), (0, k * paso - n)).reshape(k, paso).max(axis=1)
    g = np.minimum(1.0, limite / np.maximum(pico, 1e-9))
    lado = 5  # 5 bloques = 10 ms a cada lado
    ventana_g = g.copy()
    for d in range(1, lado + 1):
        ventana_g[:-d] = np.minimum(ventana_g[:-d], g[d:])
        ventana_g[d:] = np.minimum(ventana_g[d:], g[:-d])
    vuelta = max(1, int(0.12 / 0.002))
    suave = np.convolve(ventana_g, np.ones(vuelta) / vuelta, 'same')
    g = np.minimum(ventana_g, suave)  # nunca más ganancia que la necesaria
    g = np.repeat(g, paso)[:n]
    # En toda la zona (también en sus fundidos) la ganancia entera: ponderarla dejaba pasar picos por encima del techo.
    ganancia = np.where(zona > 0, g, 1.0)
    return x * ganancia[:, None]


def voz_bajo_el_doblaje(fondo, zona, w=None):
    """¿Queda voz en la música que suena bajo la voz doblada? `fondo` ([n, 2]) es la mezcla SIN la voz doblada y `zona`
    (0–1) interior del habla original, sin la cola ampliada del doblaje. Devuelve el nivel de voz (separador de voces, tramo de 100 ms más fuerte, en dB), las
    palabras que Whisper entienda en esa voz y `limpia` (sin palabras y por debajo de UMBRAL_VOZ_FONDO_DB)."""
    v, _ = voces_mdx(fondo)
    v = v[:len(zona)] * zona[:len(v), None]
    if not len(v) or not zona.any():
        return dict(limpia=True, voz_db=None, palabras=[], whisper=w is not None)
    # Canal a canal (una voz en contrafase se anularía al sumarlos) y con el último trozo incompleto (revisión de Codex).
    paso = int(0.1 * RATE)
    k = -(-len(v) // paso)
    bloques = np.pad(v, ((0, k * paso - len(v)), (0, 0))).reshape(k, paso, 2)
    tramos = 20 * np.log10(np.sqrt(np.mean(np.square(bloques, dtype='float64'), axis=1)) + 1e-9)  # [k, 2]
    voz_db = round(float(tramos.max()), 1)
    palabras = []
    if w is not None and voz_db > SILENCIO_VOZ_FONDO_DB:
        canal = int(np.argmax(tramos.max(axis=0)))
        for f in frases(w, v[:, [canal, canal]]):
            if f['no_habla'] <= MAX_NO_HABLA and any(c.isalpha() for c in f['texto']):
                palabras.append(dict(desde=f['desde'], hasta=f['hasta'], texto=f['texto'][:120], idioma=f['idioma']))
    return dict(limpia=not palabras and voz_db <= UMBRAL_VOZ_FONDO_DB, voz_db=voz_db, palabras=palabras, whisper=w is not None)


def comprobar_letra(original, resultado, excluida, w):
    """Whisper sin VAD fuera del habla ORIGINAL, incluida la cola del doblaje alargado.
    Compara palabras en orden y con multiplicidad, en cada hueco por separado.
    """
    import re
    if w is None:
        # Sin Whisper no se puede medir: no se para el doblaje por eso (el lote nunca se para).
        return dict(comprobado=False, conservada=True, faltan=[])
    libre = excluida == 0
    bordes = np.diff(np.r_[False, libre, False].astype(int))
    faltan = []
    for a, b in zip(np.flatnonzero(bordes == 1), np.flatnonzero(bordes == -1)):
        if b - a < RATE // 4:
            continue
        def palabras(x):
            texto = ' '.join(f['texto'] for f in frases(w, x[a:b], vad=False) if f['no_habla'] <= MAX_NO_HABLA)
            return re.findall(r"[^\W_]+", texto.casefold())
        esperadas, oidas = palabras(original), iter(palabras(resultado))
        for palabra in esperadas:
            if not any(p == palabra for p in oidas):
                faltan.append(dict(desde=round(a / RATE, 3), hasta=round(b / RATE, 3), palabra=palabra))
    return dict(comprobado=True, conservada=not faltan, faltan=faltan)


def mezclar(carpeta, doblaje, salida, ventanas=None, fuerte=False, silenciar=None):
    """Sustrae la voz separada SOLO dentro del habla original, con fundidos de 60 ms internos.
    El doblaje puede alargarse sin ampliar la sustracción: fuera queda el original con su letra.
    `silenciar` elimina otras frases habladas con el mismo límite. Comprueba limpieza solo en
    el habla original, picos y palabras de la referencia fuera del habla en el resultado AAC.
    La segunda pasada fuerte tampoco amplía ventanas. Sin ventanas, mezcla heredada de pistas.
    """
    carpeta = Path(carpeta)
    largo = duracion(carpeta / 'speech.wav')
    if not tiene_audio(doblaje):
        raise Fallo('El doblaje no trae audio')
    if abs(duracion(doblaje) - largo) > TOLERANCIA_S:
        raise Fallo(f'El doblaje dura {duracion(doblaje):.2f} s y el original {largo:.2f} s: no se mezcla')
    if not ventanas:
        ffmpeg('-i', carpeta / 'music.wav', '-i', carpeta / 'sfx.wav', '-i', doblaje,
               '-filter_complex', '[0:a][1:a][2:a]amix=inputs=3:duration=first:normalize=0,alimiter=limit=0.98:level=0:latency=1[a]',
               '-map', '[a]', '-c:a', 'aac', '-b:a', '256k', '-ar', RATE, '-t', f'{largo:.3f}', salida)
        return dict(ok=True, segundos=round(duracion(salida), 3), salida=str(salida))
    original = leer(carpeta / 'mix.wav')
    n = len(original)
    ajustar = lambda x: np.pad(x[:n], ((0, max(0, n - len(x))), (0, 0)))
    voz = ajustar(leer(doblaje))
    pico_voz = round(float(np.abs(voz).max()), 3)
    voz = limitar(voz, np.ones(n, np.float32), LIMITE_VOZ)
    originales = list(ventanas)
    # La voz doblada nunca se corta (vídeo 166): cada ventana llega hasta donde acaba de verdad la voz doblada.
    ventanas = [(min(a, a2), max(b, b2)) for a, b in ventanas for a2, b2 in [ampliar(voz, a, b, hueco=HUECO_VOZ_S, maximo=MAX_ALARGAR_S)]]
    f = max(1, int(FUNDIDO_MEZCLA_S * RATE))

    def mascara(margen_antes, margen_despues, tramos=None):
        m = np.zeros(n, np.float32)
        for a, b in (ventanas if tramos is None else tramos):
            i0, i1 = max(0, int((a - margen_antes) * RATE)), min(n, int((b + margen_despues) * RATE))
            if i1 <= i0:
                continue
            w = np.ones(i1 - i0, np.float32)
            k = min(f, (i1 - i0) // 2)
            if k:
                w[:k] = np.linspace(0, 1, k)
                w[-k:] = np.linspace(1, 0, k)
            m[i0:i1] = np.maximum(m[i0:i1], w)
        return m

    doblada = mascara(ANTES_S, DESPUES_S)[:, None]
    # Nunca ampliar el hueco con la voz alemana ni con actividad del canto separado.
    # Fundidos cortos DENTRO de las ventanas de habla originales, sin margen sobre la letra.
    hablada = ajustar(leer(carpeta / 'speech.wav'))
    paso = int(0.02 * RATE)
    bloques = np.pad(hablada, ((0, (-n) % paso), (0, 0))).reshape(-1, paso, 2)
    activa = np.sqrt(np.mean(np.square(bloques, dtype='float64'), axis=(1, 2))) > 10 ** (UMBRAL_HABLADA_DB / 20)
    activa = np.convolve(activa.astype(float), np.ones(25), 'same') > 0
    actividad = np.repeat(activa, paso)[:n].astype(np.float32)
    actividad = np.convolve(actividad, np.ones(f) / f, 'same').astype(np.float32)
    habla = mascara(0, 0, originales) * actividad
    callar = mascara(0, 0, silenciar or [])
    cubre = np.maximum(habla, callar)
    comprobar_zona = (cubre >= 1).astype(np.float32)
    excluida = mascara(0, 0, originales + list(silenciar or []))
    # Excluir también los extremos exactos, donde el peso del fundido es cero.
    for a, b in originales + list(silenciar or []):
        excluida[max(0, int(a * RATE)):min(n, int(b * RATE))] = 1
    # Donde suena la voz doblada (también su cola alargada) Whisper oye las dos voces a la vez: ahí no se mide la letra.
    excluida = np.maximum(excluida, (doblada[:, 0] > 0).astype(np.float32))
    _, instrumental = voces_mdx(original)
    instrumental = ajustar(instrumental)
    w = None
    intentos = []
    for nivel in ((1,) if fuerte else (0, 1)):
        if nivel == 0:
            fondo, hueco = instrumental, cubre[:, None]
        else:
            # Separador fuerte: otra pasada, siempre con el mismo hueco acotado al habla original.
            restos, _ = voces_mdx(instrumental)
            fondo = instrumental - ajustar(restos)
            hueco = cubre[:, None]
        bajo_la_voz = original * (1 - hueco) + fondo * hueco
        salida_audio = bajo_la_voz + voz * doblada
        # Solo donde hay doblaje puede pasarse de nivel: ahí, y solo ahí, se baja el volumen lo justo (limitador, sin
        # recortar la onda). El resto es el original tal cual.
        zona_suave = np.maximum(doblada[:, 0], hueco[:, 0])
        antes = np.abs(salida_audio).max(axis=1)
        salida_audio = limitar(salida_audio, zona_suave)
        sonando = antes > 0.05
        g = np.abs(salida_audio).max(axis=1)[sonando] / antes[sonando] if sonando.any() else np.ones(1)
        bajada_db = round(float(-20 * np.log10(max(1e-9, g.min()))), 1)
        bajada_3db_pct = round(float((g < 10 ** (-3 / 20)).mean() * 100), 1)  # parte del sonido con más de 3 dB menos
        zona = (doblada[:, 0] > 0) | (hueco[:, 0] > 0)
        pico = np.abs(salida_audio) > TECHO
        sitio = pico & zona[:, None]
        salida_audio[sitio] = np.sign(salida_audio[sitio]) * (TECHO + (1 - TECHO) * np.tanh((np.abs(salida_audio[sitio]) - TECHO) / (1 - TECHO)))
        tmp = carpeta / 'mezcla-traducida.wav'
        escribir_wav(tmp, salida_audio)
        ffmpeg('-i', tmp, '-c:a', 'aac', '-b:a', '256k', '-ar', RATE, '-t', f'{largo:.3f}', salida)
        final = leer(salida)
        k = min(len(final), len(zona))
        dentro = zona[:k]
        pico_final = round(float(np.abs(final[:k][dentro]).max()) if dentro.any() else 0.0, 3)
        if w is None:
            w = whisper() or False
        medida = voz_bajo_el_doblaje(bajo_la_voz, comprobar_zona, w or None)
        medida.update(nivel='fuerte' if nivel else 'normal', pico=pico_final, pico_voz_doblada=pico_voz, limitador_db=bajada_db, limitador_mas_3db_pct=bajada_3db_pct,
                      pico_dbfs=round(float(20 * np.log10(max(pico_final, 1e-9))), 2))
        letra = comprobar_letra(original, ajustar(final), excluida, w or None)
        medida['letra'] = letra
        medida['limpia'] = bool(medida['limpia'] and pico_final <= PICO_MAX and letra['conservada'])
        intentos.append(medida)
        if medida['limpia']:
            break
    ultimo = intentos[-1]
    return dict(ok=True, segundos=round(duracion(salida), 3), salida=str(salida), fuera_de_ventanas='original',
                pico_en_ventanas=ultimo['pico'], fuerte=ultimo['nivel'] == 'fuerte', limpia=ultimo['limpia'], limpieza=intentos)


def preparar_dialogo(fuente, carpeta, ventanas):
    """Ventanas de habla para ElevenLabs (drop_background_audio=true), sin separación local."""
    carpeta = Path(carpeta)
    carpeta.mkdir(parents=True, exist_ok=True)
    x = leer(fuente)
    mask = np.zeros(len(x), np.float32)
    for a, b in ventanas:
        mask[max(0, round(a * RATE)):min(len(x), round(b * RATE))] = 1
    audio = carpeta / 'dialogue-input.wav'
    escribir_wav(audio, x * mask[:, None])
    ffmpeg('-f', 'lavfi', '-i', NEGRO, '-i', audio, '-c:v', 'libx264', '-preset', 'ultrafast',
           '-c:a', 'aac', '-shortest', carpeta / 'dialogue-only.mp4')
    return dict(ok=True)


VOZ_ORIGINAL_DB = -16.0   # volumen de la voz mientras habla: se entiende con la canción a su volumen de siempre
MAX_SUBIDA_DB = 12.0


def voz_original(fuente, salida, ventanas):
    """La voz de `fuente` sola (WAV, mismo tiempo que la referencia) en `ventanas`, para ponerla sobre la canción elegida
    (EisWerk, vídeo 130). En cada ventana, la separación en la que Whisper entiende más de lo que se dice: la pista de
    voz de BandIt (sin música ni canto) o, si dejó la voz en la música, las voces de MDX. Devuelve texto e idioma."""
    x = leer(fuente)
    w = whisper()
    if w is None:
        raise Fallo('Falta Whisper para comprobar la voz de la referencia')
    effects, sesion = modelo()
    banda = np.stack([effects.separate(np.ascontiguousarray(x[:, c]), sesion)[0] for c in range(2)], axis=-1)
    mdx = None
    out, informe = np.zeros_like(x), []
    for desde, hasta in ventanas:
        a, b = max(0, int(desde * RATE)), min(len(x), int(hasta * RATE))
        if b <= a:
            informe.append(dict(desde=desde, hasta=hasta, idioma=None, texto=''))
            continue
        oir = lambda y: frases(w, y[a:b], vad=False)
        idioma_de = lambda fs: max(fs, key=lambda f: f['hasta'] - f['desde'])['idioma'] if fs else None
        texto_de = lambda fs: ' '.join(f['texto'] for f in fs).strip()
        mezcla, pista, elegida = oir(x), oir(banda), banda
        idioma = idioma_de(pista) or idioma_de(mezcla)
        if not pista or cobertura(texto_de(mezcla), texto_de(pista), idioma)[0] < MIN_COBERTURA:
            if mdx is None:
                mdx = voces_mdx(x)[0]
            otra = oir(mdx)
            if cobertura(texto_de(mezcla), texto_de(otra), idioma)[0] > (cobertura(texto_de(mezcla), texto_de(pista), idioma)[0] if pista else 0):
                pista, elegida = otra, mdx
                idioma = idioma_de(otra) or idioma
        out[a:b] = elegida[a:b]
        informe.append(dict(desde=desde, hasta=hasta, idioma=idioma, texto=texto_de(pista)[:200], pista='mdx' if elegida is mdx else 'voz'))
    activo = _rms_activo(out)
    if activo <= 0:
        raise Fallo('No queda voz al separarla de la música de la referencia')
    out *= min(10 ** (VOZ_ORIGINAL_DB / 20) / activo, 10 ** (MAX_SUBIDA_DB / 20))
    escribir_wav(salida, out)
    return dict(ok=True, salida=str(salida), ventanas=informe)


def correlacion_normalizada(cross, sx, sy, sx2, sy2, safe):
    denom = np.sqrt(np.maximum(0, sy2 - sy * sy / safe) * np.maximum(0, sx2 - sx * sx / safe))
    return np.divide(cross - sx * sy / safe, denom, out=np.zeros_like(cross), where=denom > 1e-10)


def correlacion_cancion(cancion, referencia, excluir=(), rate=8000):
    """Desfase: segundo de canción = segundo de referencia + desfase. Sin modelos ni red.

    NCC con máscara de habla y energía de cada solapamiento; exige al menos 3 s
    y la mitad de la referencia útil para no aceptar coincidencias en los bordes.
    """
    def mono(path):
        return np.frombuffer(ffmpeg('-i', path, '-ac', 1, '-ar', rate, '-f', 'f32le', '-'), '<f4').astype(np.float64)
    song, ref = mono(cancion), mono(referencia)
    mask = np.ones(len(ref))
    for a, b in excluir:
        mask[max(0, int(a * rate)):min(len(ref), int(b * rate))] = 0
    if mask.sum() < 3 * rate or len(song) < 3 * rate:
        return dict(ok=True, coincide=False, correlacion=0, desfase=0)
    # Correlación lineal FFT (también admite desfases negativos).
    size = 1 << (len(song) + len(ref) - 2).bit_length()
    def corr(a, b):
        return np.fft.irfft(np.fft.rfft(a, size) * np.fft.rfft(b[::-1], size), size)[:len(a) + len(b) - 1]
    ones = np.ones(len(song))
    count = corr(ones, mask)
    sy, sy2 = corr(song, mask), corr(song * song, mask)
    sx, sx2 = corr(ones, ref * mask), corr(ones, ref * ref * mask)
    cross = corr(song, ref * mask)
    safe = np.maximum(count, 1)
    score = correlacion_normalizada(cross, sx, sy, sx2, sy2, safe)
    score[count < max(3 * rate, mask.sum() * .5)] = 0
    best = int(np.argmax(score))
    offset = (best - len(ref) + 1) / rate
    gain = max(0, cross[best] / max(sy2[best], 1e-12))
    return dict(ok=True, coincide=bool(score[best] >= .5), correlacion=round(float(score[best]), 6),
                desfase=offset, ganancia=float(gain))


def sincronizar_cancion(video, cancion, referencia, plan, salida, excluir=()):
    result = correlacion_cancion(cancion, referencia, excluir)
    if not result['coincide']:
        return result
    applied = json.loads(Path(plan).read_text())
    fps = applied.get('frames', 0) / applied.get('duration_s', 1) or 30
    planos = applied.get('planos', [])
    if not planos or not any(p['role'] in ('hook', 'replica') for p in planos):
        raise Fallo('Falta el mapa de planos de la referencia para sincronizar la canción')
    song = leer(cancion)
    n = round(duracion(video) * RATE)
    audio = np.zeros((n, 2), np.float32)
    # Fuera de la referencia continúa la canción; cada plano replicado impone su tiempo exacto.
    cursor = result['desfase']
    for p in planos:
        start, end = max(0, round(p['start_s'] * RATE)), min(n, round(p['end_s'] * RATE))
        speed = float(p.get('speed') or 1)
        if p['role'] in ('hook', 'replica'):
            cursor = p['in_frame'] / fps + result['desfase']
        else:
            speed = 1
        indexes = (cursor + np.arange(max(0, end - start)) / RATE * speed) * RATE
        for ch in range(2):
            audio[start:end, ch] = np.interp(indexes, np.arange(len(song)), song[:, ch], left=0, right=0)
        cursor += (end - start) / RATE * speed
    audio *= result['ganancia']
    audio = limitar(audio, np.ones(n, np.float32))
    tmp = Path(str(salida) + '.wav')
    escribir_wav(tmp, audio)
    ffmpeg('-i', video, '-i', tmp, '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '256k', '-shortest', salida)
    tmp.unlink(missing_ok=True)
    pico = float(np.abs(leer(salida)).max())
    if pico > PICO_MAX:
        raise Fallo(f'La canción sincronizada supera −1 dBFS (pico {pico:.6f})')
    return dict(**result, salida=str(salida), pico=pico)


BAJADA_CANCION_DB = 6.0   # bajo el diálogo (250 ms en la canción sincronizada)
MIN_PALABRAS_OIDAS = 2
# La voz doblada nunca se corta (vídeo 166, montaje 242: «3, 2, 1. Mal sie…»): cada tramo se alarga mientras siga
# sonando la voz, con huecos de como mucho HUECO_VOZ_S y hasta MAX_ALARGAR_S por lado, aunque pise el plano siguiente.
HUECO_VOZ_S = 0.35
MAX_ALARGAR_S = 1.5  # sin pasarse: lo que ElevenLabs genere lejos del diálogo no entra (vídeo 83)
# Lo que se oye en el vídeo montado tiene que contener el texto ENTERO de la voz doblada de ese tramo: al menos esta parte
# de sus palabras y siempre la última.
MIN_COBERTURA = 0.8
NUMEROS = {'de': {'0': 'null', '1': 'eins', '2': 'zwei', '3': 'drei', '4': 'vier', '5': 'fünf', '6': 'sechs', '7': 'sieben',
                  '8': 'acht', '9': 'neun', '10': 'zehn'},
           'es': {'0': 'cero', '1': 'uno', '2': 'dos', '3': 'tres', '4': 'cuatro', '5': 'cinco', '6': 'seis', '7': 'siete',
                  '8': 'ocho', '9': 'nueve', '10': 'diez'}}


def palabras_de(texto, idioma):
    """Las palabras de `texto` en minúsculas, sin signos, con los números escritos (Whisper escribe a veces «3» y a
    veces «drei»)."""
    import re
    numeros = NUMEROS.get(idioma, {})
    return [numeros.get(p, p) for p in re.findall(r"[\w']+", (texto or '').lower())]


def cobertura(esperado, oido, idioma):
    """Qué parte de las palabras de `esperado` está en `oido` (en cualquier orden) y si está la última."""
    e, o = palabras_de(esperado, idioma), set(palabras_de(oido, idioma))
    if not e:
        return 1.0, True
    return round(sum(1 for p in e if p in o) / len(e), 2), e[-1] in o


def unir(tramos):
    """Une los tramos [(a, b, en)] de la voz que se pisan (la misma voz alargada dos veces) si suenan con el mismo
    desplazamiento; si no, los deja como están."""
    out = []
    for a, b, en in sorted(tramos):
        if out and a <= out[-1][1] and abs((en - a) - (out[-1][2] - out[-1][0])) < 0.05:
            out[-1] = (out[-1][0], max(out[-1][1], b), out[-1][2])
        else:
            out.append((a, b, en))
    return out


def encima(video, voz, salida, tramos, destino, sincronizada=False, elegida=False):
    """La voz doblada (`voz`, en el tiempo de la referencia) puesta SOBRE el audio del vídeo montado (la canción elegida) solo
    en `tramos` [(desde, hasta, en)]: la voz de [desde, hasta] suena a partir del segundo `en` del vídeo (vídeo 166: con la
    canción «navideña2», solo la cuenta atrás en alemán; ninguna otra voz). Cada tramo se alarga hasta donde de verdad
    acaba la voz (nunca se corta a mitad de palabra: montaje 242, «3, 2, 1. Mal sie…») y la comprobación exige oír el texto
    ENTERO de esa voz (Whisper sobre la voz sola contra Whisper sobre el vídeo: MIN_COBERTURA y la última palabra). La canción baja BAJADA_CANCION_DB bajo esa voz y
    fuera de los tramos queda igual. Comprueba en el resultado: Whisper oye el idioma `destino` en cada tramo (al menos
    MIN_PALABRAS_OIDAS palabras), fuera de los tramos el audio es el de antes (la canción, sin ninguna voz añadida) y el
    pico no pasa de −1 dBFS. `ok` es si se pudo hacer; `bien`, si además todo eso se cumple."""
    sincronizada = sincronizada or elegida
    if not tiene_audio(video):
        raise Fallo('El vídeo montado no trae audio sobre el que poner la voz')
    x = leer(video)
    n = len(x)
    v = leer(voz)
    v = limitar(v, np.ones(len(v), np.float32), LIMITE_VOZ)
    pista = np.zeros_like(x)
    zona = np.zeros(n, np.float32)
    f = max(1, int(FUNDIDO_MEZCLA_S * RATE))
    colocados = []
    w = whisper()
    # Cada tramo, hasta donde de verdad suena la voz doblada (nunca a mitad de palabra o de frase), y unidos si se pisan.
    alargados = []
    for tramo in tramos:
        desde, hasta, en = tramo[:3]
        if sincronizada:
            alargados.append((desde, hasta, en, tramo[3] if len(tramo) > 3 else 1))
        else:
            a2, b2 = ampliar(v, desde, hasta, hueco=HUECO_VOZ_S, maximo=MAX_ALARGAR_S)
            a2, b2 = min(a2, desde), max(b2, hasta)
            alargados.append((a2, b2, en - (desde - a2)))
    for tramo in (alargados if sincronizada else unir(alargados)):
        desde, hasta, en = tramo[:3]
        speed = tramo[3] if len(tramo) > 3 else 1
        a = max(0, int((desde - (0 if sincronizada else ANTES_S)) * RATE))
        b = min(len(v), int((hasta + (0 if sincronizada else DESPUES_S)) * RATE))
        t = int((en - (desde - a / RATE) / speed) * RATE)
        if b <= a or t >= n:
            colocados.append(dict(desde=desde, hasta=hasta, en=en, colocado=False))
            continue
        # El texto ENTERO de esa voz (Whisper sobre la voz sola): lo que después tiene que oírse en el vídeo montado.
        esperado = ' '.join(fr['texto'] for fr in frases(w, v[a:b], vad=False)).strip() if w is not None else ''
        trozo = v[a:b].copy()
        if speed != 1 and len(trozo):
            # atempo conserva el tono del doblaje al seguir la velocidad del plano.
            factors, remaining = [], speed
            while remaining > 2:
                factors.append(2); remaining /= 2
            while remaining < .5:
                factors.append(.5); remaining /= .5
            factors.append(remaining)
            raw = ffmpeg('-f', 'f32le', '-ar', RATE, '-ac', 2, '-i', 'pipe:0',
                         '-af', ','.join(f'atempo={x}' for x in factors), '-f', 'f32le', '-', entrada=trozo.astype('<f4').tobytes())
            trozo = np.frombuffer(raw, '<f4').reshape(-1, 2).copy()[:round((hasta - desde) * RATE / speed)]
        if t < 0:
            trozo, t = trozo[-t:], 0
        trozo = trozo[:n - t]
        k = min(f, len(trozo) // 2)
        if k:
            trozo[:k] *= np.linspace(0, 1, k)[:, None]
            trozo[-k:] *= np.linspace(1, 0, k)[:, None]
        pista[t:t + len(trozo)] += trozo
        zona[t:t + len(trozo)] = 1
        colocados.append(dict(desde=round(desde, 2), hasta=round(hasta, 2), en=round(en, 3), colocado=True, esperado=esperado[:200],
                              oir=(round(t / RATE, 2), round((t + len(trozo)) / RATE, 2))))
    if not zona.any():
        raise Fallo('Ningún tramo de voz cae dentro del vídeo montado')
    # La ruta sincronizada aprobada usa rampas de 250 ms; la selectiva conserva 300 ms.
    rampa = int((0.25 if sincronizada else 0.3) * RATE)
    # Media móvil con suma acumulada (una convolución de 0,6 s sobre todo el audio tardaba minutos).
    acumulada = np.concatenate([[0.0], np.cumsum(np.pad(zona.astype('float64'), (rampa, rampa)))])
    suave = ((acumulada[2 * rampa + 1:] - acumulada[:-(2 * rampa + 1)]) / (2 * rampa + 1))[:n].astype(np.float32)
    suave = np.maximum(suave, zona)
    # Canción elegida por el dueño (05/12/2026): no baja bajo el diálogo, suena siempre al mismo volumen.
    bajada = 1 - (1 - 10 ** (-(0.0 if elegida else BAJADA_CANCION_DB) / 20)) * np.clip(suave * 2, 0, 1)
    tocado = suave > 0
    audio = x * bajada[:, None] + pista
    audio = limitar(audio, tocado.astype(np.float32))
    tmp = Path(str(salida) + '.wav')
    escribir_wav(tmp, audio)
    ffmpeg('-i', video, '-i', tmp, '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '256k', '-ar', RATE,
           '-movflags', '+faststart', '-shortest', salida)
    tmp.unlink(missing_ok=True)
    final = leer(salida)
    k = min(len(final), n)
    fuera = ~tocado[:k]
    igual = float(np.corrcoef(final[:k][fuera].ravel(), x[:k][fuera].ravel())[0, 1]) if fuera.sum() > RATE // 10 else 1.0
    pico = float(np.abs(final[:k]).max())
    oido = []
    for c in colocados:
        if not c.get('colocado'):
            continue
        a, b = int(max(0, c['oir'][0] - 0.2) * RATE), int(min(k / RATE, c['oir'][1] + 0.3) * RATE)
        trozo = final[a:b]
        frs = frases(w, trozo, vad=False) if w is not None else []
        if not sincronizada and w is not None and not any(fr.get('idioma') == destino for fr in frs):
            # Con la canción debajo Whisper puede dudar: también sobre las voces separadas del tramo.
            frs = frases(w, voces_mdx(trozo)[0], vad=False) or frs
        texto = ' '.join(fr['texto'] for fr in frs).strip()
        idiomas = sorted({fr['idioma'] for fr in frs if fr.get('idioma')})
        palabras = len([p for p in texto.split() if any(ch.isalpha() or ch.isdigit() for ch in p)])
        parte, ultima = cobertura(c.get('esperado', ''), texto, destino)
        entera = bool(c.get('esperado')) and parte >= MIN_COBERTURA and ultima
        c.update(oido=texto[:200], idiomas=idiomas, cobertura=parte, ultima_palabra=ultima,
                 se_oye=bool(w is not None and destino in idiomas and palabras >= (1 if sincronizada else MIN_PALABRAS_OIDAS) and (elegida or entera)))
        oido.append(c)
    problemas = []
    if w is None:
        problemas.append('falta Whisper para comprobar que se oye la voz')
    problemas += [f"no se oye entera la voz en {destino} en {c['oir'][0]}–{c['oir'][1]} s (tenía que decir «{c.get('esperado') or '?'}»; Whisper: «{c['oido'] or 'nada'}»)" for c in oido if not c['se_oye']]
    problemas += [f"tramo {c['desde']}–{c['hasta']} s fuera del vídeo" for c in colocados if not c.get('colocado')]
    if elegida:
        problemas = [] if any(c.get("se_oye") for c in oido) else ["Whisper no oye habla en el idioma de destino en ninguna ventana"]
    if igual < 0.99:
        problemas.append(f'fuera de la voz el audio cambió (correlación {igual:.3f})')
    if pico > PICO_MAX:
        problemas.append(f'pico {pico} (más de −1 dBFS)')
    return dict(ok=True, bien=not problemas, problemas=problemas, tramos=colocados, fuera_igual=round(igual, 4), pico=pico,
                salida=str(salida))


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument('--resultado', type=Path, help='además de imprimirlo, deja el JSON del resultado en este archivo')
    cmds = p.add_subparsers(dest='orden', required=True)
    tr = cmds.add_parser('transcribir')
    tr.add_argument('fuente', type=Path)
    s = cmds.add_parser('separar')
    s.add_argument('fuente', type=Path)
    s.add_argument('carpeta', type=Path)
    s.add_argument('--video', type=Path)
    s.add_argument('--destino', help='idioma del anuncio (ISO 639-1)')
    c = cmds.add_parser('comprobar')
    c.add_argument('audio', type=Path)
    c.add_argument('--origen')
    c.add_argument('--destino')
    c.add_argument('--ventanas', nargs='*', help='desde:hasta del diálogo (fuera no se mira: es la canción)')
    rs = cmds.add_parser('rescatar')
    rs.add_argument('carpeta', type=Path)
    rs.add_argument('tramos', nargs='*', help='desde:hasta en segundos')
    rs.add_argument('--video', type=Path)
    rs.add_argument('--habla', nargs='*', help='desde:hasta de TODA la habla (fuera, la voz vuelve a la música)')
    t = cmds.add_parser('tramo')
    t.add_argument('carpeta', type=Path)
    t.add_argument('desde', type=float)
    t.add_argument('hasta', type=float)
    t.add_argument('salida', type=Path)
    t.add_argument('--video', type=Path)
    j = cmds.add_parser('injertar')
    j.add_argument('doblaje', type=Path)
    j.add_argument('trozo', type=Path)
    j.add_argument('desde', type=float)
    j.add_argument('salida', type=Path)
    v = cmds.add_parser('verificar')
    v.add_argument('video', type=Path)
    v.add_argument('carpeta', type=Path)
    v.add_argument('--destino', required=True)
    v.add_argument('--origen')
    rt = cmds.add_parser('restaurar')
    rt.add_argument('doblado', type=Path)
    rt.add_argument('original', type=Path)
    rt.add_argument('salida', type=Path)
    rt.add_argument('--ventanas', nargs='+', required=True, help='desde:hasta donde vuelve el audio original')
    vc = cmds.add_parser('voces')
    vc.add_argument('carpeta', type=Path)
    vc.add_argument('--doblaje', type=Path)
    vc.add_argument('--ventanas', nargs='+', required=True, help='desde:hasta de cada frase de diálogo')
    co = cmds.add_parser('colocar')
    co.add_argument('salida', type=Path)
    co.add_argument('clips', nargs='+', help='ruta=desde:hasta de cada frase nueva')
    co.add_argument('--base', type=Path, help='voz doblada sobre la que se colocan (fuera de las ventanas queda igual)')
    co.add_argument('--segundos', type=float, help='sin base: duración total')
    m = cmds.add_parser('mezclar')
    m.add_argument('carpeta', type=Path)
    m.add_argument('doblaje', type=Path)
    m.add_argument('salida', type=Path)
    m.add_argument('--ventanas', nargs='*', help='desde:hasta del diálogo: la voz doblada solo suena ahí')
    m.add_argument('--fuerte', action='store_true', help='empezar ya con el separador fuerte (otra pasada y hueco entero)')
    m.add_argument('--silenciar', nargs='*', help='desde:hasta de frases que no se doblan ni se oyen (instrumental)')
    direct = cmds.add_parser('preparar-dialogo')
    direct.add_argument('fuente', type=Path)
    direct.add_argument('carpeta', type=Path)
    direct.add_argument('--ventanas', nargs='+', required=True)
    vo = cmds.add_parser('voz-original')
    vo.add_argument('fuente', type=Path)
    vo.add_argument('salida', type=Path)
    vo.add_argument('--ventanas', nargs='+', required=True)
    sync = cmds.add_parser('sincronizar-cancion')
    for name in ('video', 'cancion', 'referencia', 'plan', 'salida'):
        sync.add_argument(name, type=Path)
    sync.add_argument('--excluir', nargs='*', default=[])
    en = cmds.add_parser('encima')
    en.add_argument('video', type=Path)
    en.add_argument('voz', type=Path)
    en.add_argument('salida', type=Path)
    en.add_argument('--tramos', nargs='+', required=True, help='desde:hasta:en — la voz de [desde, hasta] (s de la voz) suena en el segundo «en» del vídeo')
    en.add_argument('--destino', required=True, help='idioma que tiene que oírse (ISO 639-1)')
    en.add_argument('--sincronizada', action='store_true')
    en.add_argument('--elegida', action='store_true')
    a = p.parse_args(argv)
    try:
        if a.orden == 'transcribir':
            r = transcribir(a.fuente)
        elif a.orden == 'separar':
            r = separar(a.fuente, a.carpeta, a.video, a.destino)
        elif a.orden == 'comprobar':
            ventanas = [tuple(float(v) for v in x.split(':')) for x in a.ventanas] if a.ventanas is not None else None
            quedan = comprobar(a.audio, a.origen, a.destino, ventanas)
            r = dict(ok=True, comprobado=quedan is not None, quedan=quedan or [], frases=getattr(comprobar, 'oidas', []))
        elif a.orden == 'rescatar':
            habla = [tuple(float(v) for v in x.split(':')) for x in a.habla] if a.habla is not None else None
            r = rescatar(a.carpeta, [tuple(float(v) for v in x.split(':')) for x in a.tramos], a.video, habla)
        elif a.orden == 'tramo':
            r = tramo(a.carpeta, a.desde, a.hasta, a.salida, a.video)
        elif a.orden == 'injertar':
            r = injertar(a.doblaje, a.trozo, a.desde, a.salida)
        elif a.orden == 'restaurar':
            r = restaurar(a.doblado, a.original, a.salida, [tuple(float(v) for v in x.split(':')) for x in a.ventanas])
        elif a.orden == 'voces':
            r = voces(a.carpeta, a.doblaje, [tuple(float(v) for v in x.split(':')) for x in a.ventanas])
        elif a.orden == 'colocar':
            clips = []
            for x in a.clips:
                ruta, tramo = x.rsplit('=', 1)
                d, h = tramo.split(':')
                clips.append((Path(ruta), float(d), float(h)))
            r = colocar(a.base, a.salida, clips, a.segundos)
        elif a.orden == 'preparar-dialogo':
            r = preparar_dialogo(a.fuente, a.carpeta, [tuple(map(float, x.split(':'))) for x in a.ventanas])
        elif a.orden == 'voz-original':
            r = voz_original(a.fuente, a.salida, [tuple(map(float, x.split(':'))) for x in a.ventanas])
        elif a.orden == 'sincronizar-cancion':
            r = sincronizar_cancion(a.video, a.cancion, a.referencia, a.plan, a.salida, [tuple(map(float, x.split(':'))) for x in a.excluir])
        elif a.orden == 'encima':
            r = encima(a.video, a.voz, a.salida, [tuple(float(v) for v in x.split(':')) for x in a.tramos], a.destino, a.sincronizada, a.elegida)
        elif a.orden == 'verificar':
            r = verificar(a.video, a.carpeta, a.destino, a.origen)
        else:
            ventanas = [tuple(float(v) for v in x.split(':')) for x in a.ventanas] if a.ventanas else None
            silenciar = [tuple(float(v) for v in x.split(':')) for x in a.silenciar] if a.silenciar else None
            r = mezclar(a.carpeta, a.doblaje, a.salida, ventanas, a.fuerte, silenciar)
    except Fallo as error:
        r = dict(ok=False, error=str(error))
    print(json.dumps(r, ensure_ascii=False))
    if a.resultado:
        a.resultado.write_text(json.dumps(r, ensure_ascii=False))
    return 0 if r['ok'] else 1


if __name__ == '__main__':
    sys.exit(main())
