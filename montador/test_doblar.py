#!/usr/bin/env python3
"""Pruebas de doblar.py («Traducir el diálogo al alemán»): la mezcla deja la música y los efectos ORIGINALES y solo
cambia la voz, con la duración del original; un doblaje de otra duración no se mezcla; y, si el modelo BandIt v2
está en la máquina (imagen de Railway o rea-video en el Mac), la separación deja voz, música, efectos y el vídeo
con solo la voz. Sin red. `python3 -I montador/test_doblar.py` (también desde vitest, tests/doblaje.test.ts)."""
import importlib.util
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

HAS_NUMPY = importlib.util.find_spec('numpy') is not None
FFMPEG = shutil.which('ffmpeg') and shutil.which('ffprobe')

if HAS_NUMPY:
    import numpy as np
    import doblar  # noqa: E402

RATE = 48000


def tono(path, freq, segundos, canales=2, volumen=0.3):
    t = np.arange(int(RATE * segundos)) / RATE
    x = (volumen * np.sin(2 * np.pi * freq * t)).astype('<f4')
    x = np.repeat(x[:, None], canales, axis=1)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(RATE), '-ac', str(canales), '-i', 'pipe:0',
                    '-c:a', 'pcm_f32le', str(path)], input=x.tobytes(), check=True)


def tono_en(path, freq, segundos, desde, hasta, volumen=0.3):
    """Como `tono`, pero solo suena entre `desde` y `hasta` (una voz doblada real solo suena donde se habla)."""
    t = np.arange(int(RATE * segundos)) / RATE
    x = np.where((t >= desde) & (t < hasta), volumen * np.sin(2 * np.pi * freq * t), 0).astype('<f4')
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(RATE), '-ac', '2', '-i', 'pipe:0',
                    '-c:a', 'pcm_f32le', str(path)], input=np.repeat(x[:, None], 2, axis=1).tobytes(), check=True)


def leer(path):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(path), '-map', '0:a:0', '-ac', '2', '-ar', str(RATE), '-f', 'f32le', '-'],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, '<f4').reshape(-1, 2).astype('float64')


def video_con(audio, salida, segundos):
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'lavfi', '-i', f'color=c=black:s=64x64:r=24:d={segundos}', '-i', str(audio),
                    '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', str(salida)],
                   check=True)


@unittest.skipUnless(HAS_NUMPY, 'falta numpy')
class IdiomaOriginal(unittest.TestCase):
    """Qué frase del vídeo montado sigue en el idioma original (lote 10, 25/11/2026)."""

    def frase(self, idioma, prob, desde=1.0, hasta=2.4, no_habla=0.05):
        return dict(desde=desde, hasta=hasta, texto='Ten seconds, I promise.', idioma=idioma, prob=prob, no_habla=no_habla, confianza=-0.3)

    def test_el_ingles_de_verdad_cuenta(self):
        self.assertTrue(doblar.en_idioma_original(self.frase('en', 1.0), 'en', 'de'))  # «Ten seconds, I promise.»
        self.assertTrue(doblar.en_idioma_original(self.frase('en', 0.6), None, 'de'))

    def test_una_frase_alemana_corta_con_whisper_dudando_no_cuenta(self):
        # «Der hier ist nur für mich.» salió «en» al 0,25 con large-v3-turbo.
        self.assertFalse(doblar.en_idioma_original(self.frase('en', 0.25), 'en', 'de'))
        self.assertFalse(doblar.en_idioma_original(self.frase('de', 1.0), 'en', 'de'))

    def test_lo_muy_corto_o_que_no_es_habla_no_se_juzga(self):
        self.assertFalse(doblar.en_idioma_original(self.frase('en', 0.63, 5.62, 5.82), 'en', 'de'))  # «Ja.»
        self.assertFalse(doblar.en_idioma_original(self.frase('en', 0.99, no_habla=0.9), 'en', 'de'))

    def test_una_palabra_suelta_no_cuenta(self):
        # «I.» de «but the fire is so delightful» (vídeo 46) se dobló como diálogo.
        self.assertFalse(doblar.en_idioma_original(dict(self.frase('en', 0.9), texto='I.'), 'en', 'de'))
        self.assertTrue(doblar.en_idioma_original(dict(self.frase('en', 0.9), texto='Wait, what?'), 'en', 'de'))

    def test_con_idioma_original_conocido_otro_idioma_no_cuenta(self):
        self.assertFalse(doblar.en_idioma_original(self.frase('es', 0.9), 'en', 'de'))


class SeparadorDePrueba:
    """En lugar de UVR MDX: la «voz» es lo que suena entre 250 y 1000 Hz y cada pasada quita esa parte de `x` en la
    proporción `quita` (1 = toda; 0,9 deja un 10 % de restos). Sin Whisper."""
    def __init__(self, quita=1.0):
        self.quita, self.llamadas = quita, 0

    def __call__(self, x):
        self.llamadas += 1
        espectro = np.fft.rfft(x, axis=0)
        f = np.fft.rfftfreq(len(x), 1 / RATE)
        banda = (f > 250) & (f < 1000)
        voz = np.zeros_like(espectro)
        voz[banda] = espectro[banda] * self.quita
        v = np.fft.irfft(voz, n=len(x), axis=0).astype(np.float32)
        return v, (x - v).astype(np.float32)


@unittest.skipUnless(HAS_NUMPY and FFMPEG, 'faltan numpy o ffmpeg')
class Mezcla(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix='doblar-'))
        tono(self.dir / 'music.wav', 220, 3)
        tono(self.dir / 'sfx.wav', 3000, 3, volumen=0.05)
        tono(self.dir / 'speech.wav', 500, 3)
        self.separador = SeparadorDePrueba()
        self._mdx, self._whisper = doblar.voces_mdx, doblar.whisper
        doblar.voces_mdx = lambda x: self.separador(x)
        self._frases = doblar.frases
        doblar.whisper = lambda: object()
        doblar.frases = lambda *args, **kwargs: []

    def tearDown(self):
        doblar.voces_mdx, doblar.whisper = self._mdx, self._whisper
        doblar.frases = self._frases
        shutil.rmtree(self.dir, ignore_errors=True)

    def test_la_musica_y_los_efectos_quedan_igual_y_solo_cambia_la_voz(self):
        tono(self.dir / 'voz-de.wav', 700, 3)
        video_con(self.dir / 'voz-de.wav', self.dir / 'dub.mp4', 3)
        r = doblar.mezclar(self.dir, self.dir / 'dub.mp4', self.dir / 'salida.m4a')
        self.assertTrue(r['ok'])
        self.assertAlmostEqual(r['segundos'], 3.0, delta=0.06)
        salida, dub = leer(self.dir / 'salida.m4a'), leer(self.dir / 'dub.mp4')
        fondo = leer(self.dir / 'music.wav') + leer(self.dir / 'sfx.wav')
        n = min(len(salida), len(dub), len(fondo)) - RATE // 10
        resto = salida[RATE // 10:n] - dub[RATE // 10:n]
        # Lo que queda al quitar la voz doblada es la música + efectos originales (solo la pérdida del AAC).
        self.assertGreater(np.corrcoef(resto.ravel(), fondo[RATE // 10:n].ravel())[0, 1], 0.99)
        # Y la voz inglesa (500 Hz) no está.
        espectro = np.abs(np.fft.rfft(salida[:, 0]))
        f = np.fft.rfftfreq(len(salida), 1 / RATE)
        self.assertLess(espectro[np.abs(f - 500) < 3].max(), espectro[np.abs(f - 700) < 3].max() / 50)

    def test_con_ventanas_fuera_suena_el_original_identico_y_dentro_solo_cambia_la_voz(self):
        # Orden del 29/11/2026: la canción, idéntica a la original fuera del diálogo; dentro, música + voz doblada.
        with tempfile.TemporaryDirectory() as d:
            d = Path(d)
            carpeta = d / 'stems'
            carpeta.mkdir()
            tono(carpeta / 'mix.wav', 440, 6.0, volumen=0.3)        # «la canción original»
            tono(carpeta / 'music.wav', 220, 6.0, volumen=0.1)      # lo que el separador da como música
            tono(carpeta / 'sfx.wav', 220, 6.0, volumen=0.0001)
            tono(carpeta / 'speech.wav', 300, 6.0, volumen=0.1)
            tono_en(d / 'doblaje.wav', 900, 6.0, 2.0, 3.0, volumen=0.2)
            self.assertEqual(doblar.main(['mezclar', str(carpeta), str(d / 'doblaje.wav'), str(d / 'm.m4a'), '--ventanas', '2:3']), 0)
            x = leer(d / 'm.m4a')[:, 0]
            o = leer(carpeta / 'mix.wav')[:, 0]
            nivel = lambda v, a, b: float(np.sqrt(np.mean(v[int(a * RATE):int(b * RATE)] ** 2)))
            # Fuera: mismo volumen que el original (±0,3 dB) y misma forma de onda (correlación casi 1).
            for a, b in ((0.2, 1.5), (4.0, 5.8)):
                self.assertAlmostEqual(20 * np.log10(nivel(x, a, b) / nivel(o, a, b)), 0, delta=0.3)
                seg = slice(int(a * RATE), int(b * RATE))
                self.assertGreater(np.corrcoef(x[seg], o[seg])[0, 1], 0.99)
            # Dentro: ya no está el original (440 Hz) y sí la voz doblada (900 Hz).
            seg = x[int(2.3 * RATE):int(2.7 * RATE)]
            espectro = np.abs(np.fft.rfft(seg))
            frec = np.fft.rfftfreq(len(seg), 1 / RATE)
            banda = lambda c: espectro[(frec > c - 15) & (frec < c + 15)].max()
            self.assertGreater(banda(900), 5 * banda(440))

    def test_una_ventana_larga_solo_abre_hueco_donde_se_habla(self):
        # Vídeo 98: Whisper alargó la frase sobre segundos de canción; ahí sigue el original.
        with tempfile.TemporaryDirectory() as d:
            d = Path(d)
            carpeta = d / 'stems'
            carpeta.mkdir()
            tono(carpeta / 'mix.wav', 440, 6.0, volumen=0.3)
            tono(carpeta / 'music.wav', 220, 6.0, volumen=0.1)
            tono(carpeta / 'sfx.wav', 220, 6.0, volumen=0.0001)
            x = np.zeros((6 * RATE, 2), '<f4')
            t = np.arange(RATE) / RATE
            x[4 * RATE:5 * RATE] = (0.2 * np.sin(2 * np.pi * 300 * t))[:, None]   # se habla solo de 4 a 5 s
            subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(RATE), '-ac', '2', '-i', 'pipe:0', '-c:a', 'pcm_f32le',
                            str(carpeta / 'speech.wav')], input=x.tobytes(), check=True)
            y = np.zeros((6 * RATE, 2), '<f4')
            y[4 * RATE:5 * RATE] = (0.2 * np.sin(2 * np.pi * 900 * t))[:, None]
            subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(RATE), '-ac', '2', '-i', 'pipe:0', '-c:a', 'pcm_f32le',
                            str(d / 'doblaje.wav')], input=y.tobytes(), check=True)
            self.assertEqual(doblar.main(['mezclar', str(carpeta), str(d / 'doblaje.wav'), str(d / 'm.m4a'), '--ventanas', '1:5.5']), 0)
            m = leer(d / 'm.m4a')[:, 0]
            o = leer(carpeta / 'mix.wav')[:, 0]
            seg = slice(int(1.5 * RATE), int(3.3 * RATE))   # dentro de la ventana, pero sin voz: el original
            self.assertGreater(np.corrcoef(m[seg], o[seg])[0, 1], 0.99)

    def test_la_voz_doblada_fuerte_no_satura_la_mezcla(self):
        # Vídeo 165: voz nueva + música pasaban de 1,0 y el AAC recortaba (sonaba distorsionado).
        tono(self.dir / 'music.wav', 220, 3, volumen=0.6)
        tono_en(self.dir / 'voz-de.wav', 700, 3, 1.0, 2.0, volumen=0.6)
        video_con(self.dir / 'voz-de.wav', self.dir / 'dub.mp4', 3)
        tono(self.dir / 'mix.wav', 220, 3, volumen=0.6)
        r = doblar.mezclar(self.dir, self.dir / 'dub.mp4', self.dir / 'salida.m4a', [(1.0, 2.0)])
        self.assertLessEqual(r['pico_en_ventanas'], doblar.PICO_MAX)
        salida, original = leer(self.dir / 'salida.m4a'), leer(self.dir / 'mix.wav')
        # Fuera de la ventana, el original igual.
        a, b = int(0.2 * RATE), int(0.7 * RATE)
        self.assertGreater(np.corrcoef(salida[a:b].ravel(), original[a:b].ravel())[0, 1], 0.99)

    def ventana_con_voz(self, d, quita):
        """Vídeo 165: la canción (220 Hz) con la voz inglesa (500 Hz) encima de 1 a 2 s; el doblaje (1200 Hz) en esa ventana."""
        carpeta = d / 'stems'
        carpeta.mkdir()
        t = np.arange(3 * RATE) / RATE
        cancion = 0.3 * np.sin(2 * np.pi * 220 * t)
        ingles = np.where((t >= 1) & (t < 2), 0.3 * np.sin(2 * np.pi * 500 * t), 0)
        aleman = np.where((t >= 1) & (t < 2), 0.3 * np.sin(2 * np.pi * 1200 * t), 0)
        escribe = lambda ruta, x: subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(RATE), '-ac', '2', '-i', 'pipe:0', '-c:a', 'pcm_f32le', str(ruta)],
                                                 input=np.repeat(x[:, None], 2, axis=1).astype('<f4').tobytes(), check=True)
        escribe(carpeta / 'mix.wav', cancion + ingles)
        escribe(carpeta / 'music.wav', cancion + 0.3 * ingles)   # el separador de diálogo dejó voz en la música
        escribe(carpeta / 'sfx.wav', 0 * t)
        escribe(carpeta / 'speech.wav', 0.7 * ingles)
        escribe(d / 'doblaje.wav', aleman)
        self.separador = SeparadorDePrueba(quita)
        return doblar.mezclar(carpeta, d / 'doblaje.wav', d / 'm.m4a', [(1.0, 2.0)])

    def test_letra_tras_dialogo_se_conserva_con_doblaje_alargado_normal_y_fuerte(self):
        # 500 Hz = canto que MDX eliminaría; 1200 Hz = alemán que continúa sobre él.
        for fuerte in (False, True):
            with self.subTest(fuerte=fuerte), tempfile.TemporaryDirectory() as d:
                d = Path(d)
                t = np.arange(4 * RATE) / RATE
                musica = 0.1 * np.sin(2 * np.pi * 220 * t)
                voces = 0.1 * np.sin(2 * np.pi * 500 * t) * (t >= 1)
                doblar.escribir_wav(d / 'mix.wav', np.repeat((musica + voces)[:, None], 2, axis=1))
                tono_en(d / 'speech.wav', 500, 4, 1, 2, volumen=0.1)
                tono_en(d / 'dub.wav', 1200, 4, 1, 3.2, volumen=0.1)
                r = doblar.mezclar(d, d / 'dub.wav', d / 'out.m4a', [(1, 2)], fuerte=fuerte)
                self.assertTrue(r['limpia'])  # el canto durante la cola NO es habla residual
                x = leer(d / 'out.m4a')[int(2.1 * RATE):int(2.9 * RATE), 0]
                amplitud = lambda hz: 2 * abs(np.mean(x * np.exp(-2j * np.pi * hz * np.arange(len(x)) / RATE)))
                self.assertGreater(amplitud(500), 0.09)
                self.assertGreater(amplitud(1200), 0.09)

    def test_comprobacion_letra_detecta_palabras_perdidas_en_cola_alargada(self):
        original = np.ones((3 * RATE, 2), np.float32)
        excluida = np.zeros(3 * RATE, np.float32)
        excluida[:RATE] = 1
        doblar.frases = lambda w, x, vad=True: [dict(texto='of the year' if x.mean() > 0.5 else 'with the kids', no_habla=0)]
        buena = doblar.comprobar_letra(original, original, excluida, object())
        mala = doblar.comprobar_letra(original, original * 0, excluida, object())
        self.assertTrue(buena['conservada'])
        self.assertFalse(mala['conservada'])
        self.assertEqual([f['palabra'] for f in mala['faltan']], ['of', 'the', 'year'])
        # Sin Whisper no se mide y no se para el doblaje.
        sin = doblar.comprobar_letra(original, original, excluida, None)
        self.assertFalse(sin['comprobado'])
        self.assertTrue(sin['conservada'])

    def test_bajo_la_voz_doblada_suena_el_instrumental_sin_la_voz_original(self):
        # Orden de Emmanuel (30/11/2026): la canción limpia bajo el diálogo; la música del separador de diálogo ya no se usa.
        with tempfile.TemporaryDirectory() as d:
            r = self.ventana_con_voz(Path(d), 1.0)
            self.assertTrue(r['limpia'])
            self.assertEqual([m['nivel'] for m in r['limpieza']], ['normal'])
            self.assertLess(r['limpieza'][0]['voz_db'], doblar.UMBRAL_VOZ_FONDO_DB)
            m = leer(Path(d) / 'm.m4a')[int(1.3 * RATE):int(1.7 * RATE), 0]
            espectro = np.abs(np.fft.rfft(m))
            f = np.fft.rfftfreq(len(m), 1 / RATE)
            banda = lambda c: espectro[(f > c - 15) & (f < c + 15)].max()
            self.assertGreater(banda(220), 20 * banda(500))   # la canción sí, la voz inglesa no
            self.assertGreater(banda(1200), 20 * banda(500))  # y la voz alemana
            self.assertLessEqual(r['pico_en_ventanas'], doblar.PICO_MAX)

    def test_si_quedan_restos_de_voz_se_repite_con_el_separador_fuerte(self):
        with tempfile.TemporaryDirectory() as d:
            r = self.ventana_con_voz(Path(d), 0.9)   # cada pasada deja un 10 %: con dos, un 1 %
            self.assertEqual([m['nivel'] for m in r['limpieza']], ['normal', 'fuerte'])
            self.assertFalse(r['limpieza'][0]['limpia'])
            self.assertGreater(r['limpieza'][0]['voz_db'], doblar.UMBRAL_VOZ_FONDO_DB)
            self.assertTrue(r['limpia'])
            self.assertTrue(r['fuerte'])

    def test_si_ni_con_el_fuerte_queda_limpia_lo_dice(self):
        with tempfile.TemporaryDirectory() as d:
            medir = doblar.voz_bajo_el_doblaje
            doblar.voz_bajo_el_doblaje = lambda fondo, zona, w=None: dict(limpia=False, voz_db=-20.0, palabras=[], whisper=False)
            try:
                r = self.ventana_con_voz(Path(d), 0.0)   # un separador que no separa nada
            finally:
                doblar.voz_bajo_el_doblaje = medir
            self.assertTrue(r['ok'])
            self.assertFalse(r['limpia'])
            self.assertEqual([m['nivel'] for m in r['limpieza']], ['normal', 'fuerte'])

    def test_una_voz_en_contrafase_o_al_final_no_pasa_por_limpia(self):
        # Revisión de Codex: al sumar los canales una voz en contrafase se anulaba, y el último trozo de <100 ms no se medía.
        t = np.arange(int(1.05 * RATE)) / RATE
        voz = 0.2 * np.sin(2 * np.pi * 500 * t)
        contrafase = np.stack([voz, -voz], axis=1).astype(np.float32)
        zona = np.ones(len(t), np.float32)
        self.assertFalse(doblar.voz_bajo_el_doblaje(contrafase, zona)['limpia'])
        al_final = np.zeros((len(t), 2), np.float32)
        al_final[RATE:] = voz[RATE:, None]
        self.assertFalse(doblar.voz_bajo_el_doblaje(al_final, zona)['limpia'])

    def test_las_frases_que_se_callan_suenan_sin_voz(self):
        # Vídeo 166: solo se dobla una frase; las demás de habla se cambian por la música sin voz.
        with tempfile.TemporaryDirectory() as d:
            d = Path(d)
            carpeta = d / 'stems'
            carpeta.mkdir()
            t = np.arange(4 * RATE) / RATE
            cancion = 0.3 * np.sin(2 * np.pi * 220 * t)
            ingles = np.where(((t >= 0.5) & (t < 1.2)) | ((t >= 2.5) & (t < 3.2)), 0.3 * np.sin(2 * np.pi * 500 * t), 0)
            aleman = np.where((t >= 0.5) & (t < 1.2), 0.3 * np.sin(2 * np.pi * 1200 * t), 0)
            escribe = lambda ruta, x: subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(RATE), '-ac', '2', '-i', 'pipe:0', '-c:a', 'pcm_f32le', str(ruta)],
                                                     input=np.repeat(x[:, None], 2, axis=1).astype('<f4').tobytes(), check=True)
            escribe(carpeta / 'mix.wav', cancion + ingles)
            escribe(carpeta / 'music.wav', cancion)
            escribe(carpeta / 'sfx.wav', 0 * t)
            escribe(carpeta / 'speech.wav', ingles)
            escribe(d / 'doblaje.wav', aleman)
            r = doblar.mezclar(carpeta, d / 'doblaje.wav', d / 'm.m4a', [(0.5, 1.2)], silenciar=[(2.5, 3.2)])
            self.assertTrue(r['limpia'])
            m = leer(d / 'm.m4a')[int(2.6 * RATE):int(3.1 * RATE), 0]
            espectro = np.abs(np.fft.rfft(m))
            f = np.fft.rfftfreq(len(m), 1 / RATE)
            banda = lambda c: espectro[(f > c - 15) & (f < c + 15)].max()
            self.assertGreater(banda(220), 20 * banda(500))   # en la frase callada: la canción, sin la voz inglesa

    def test_encima_pone_la_voz_sobre_la_cancion_solo_en_su_tramo(self):
        doblar.whisper = lambda: None
        # Vídeo 166: con la canción elegida, la cuenta atrás alemana en su segundo; el resto, la canción igual.
        with tempfile.TemporaryDirectory() as d:
            d = Path(d)
            tono(d / 'cancion.wav', 220, 6, volumen=0.3)
            video_con(d / 'cancion.wav', d / 'montaje.mp4', 6)
            t = np.arange(8 * RATE) / RATE
            voz = np.where((t >= 1.0) & (t < 2.0), 0.3 * np.sin(2 * np.pi * 1200 * t), 0)   # en la referencia, de 1 a 2 s
            subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(RATE), '-ac', '2', '-i', 'pipe:0', '-c:a', 'pcm_f32le', str(d / 'voz.wav')],
                           input=np.repeat(voz[:, None], 2, axis=1).astype('<f4').tobytes(), check=True)
            r = doblar.encima(d / 'montaje.mp4', d / 'voz.wav', d / 'salida.mp4', [(1.0, 2.0, 3.0)], 'de')
            self.assertTrue(r['ok'])
            self.assertFalse(r['bien'])                       # sin Whisper no se puede dar por bueno
            self.assertIn('falta Whisper para comprobar que se oye la voz', r['problemas'])
            self.assertGreater(r['fuera_igual'], 0.99)
            self.assertLessEqual(r['pico'], doblar.PICO_MAX)
            x = leer(d / 'salida.mp4')[:, 0]
            def banda(a, b, c):
                seg = x[int(a * RATE):int(b * RATE)]
                e = np.abs(np.fft.rfft(seg)); f = np.fft.rfftfreq(len(seg), 1 / RATE)
                return e[(f > c - 15) & (f < c + 15)].max()
            self.assertGreater(banda(3.2, 3.8, 1200), 20 * banda(0.2, 0.8, 1200))   # suena en el 3, no al principio
            self.assertGreater(banda(3.2, 3.8, 220), 0)                           # con la canción debajo

    def test_encima_nunca_corta_la_voz_aunque_el_tramo_pedido_acabe_antes(self):
        # Vídeo 166, montaje 242: se pidió la frase 0–1,68 s y la voz alemana seguía hasta 2,86 s («… mal sehen, wie es
        # aussieht»): salía «3, 2, 1. Mal sie…». Ahora el tramo llega hasta el final de la voz.
        with tempfile.TemporaryDirectory() as d:
            d = Path(d)
            tono(d / 'cancion.wav', 220, 6, volumen=0.3)
            video_con(d / 'cancion.wav', d / 'montaje.mp4', 6)
            t = np.arange(8 * RATE) / RATE
            voz = np.where((t >= 1.0) & (t < 2.9), 0.3 * np.sin(2 * np.pi * 1200 * t), 0)
            subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(RATE), '-ac', '2', '-i', 'pipe:0', '-c:a', 'pcm_f32le', str(d / 'voz.wav')],
                           input=np.repeat(voz[:, None], 2, axis=1).astype('<f4').tobytes(), check=True)
            r = doblar.encima(d / 'montaje.mp4', d / 'voz.wav', d / 'salida.mp4', [(1.0, 1.6, 1.0)], 'de')
            tramo = r['tramos'][0]
            self.assertGreaterEqual(tramo['hasta'], 2.85)
            x = leer(d / 'salida.mp4')[:, 0]
            def voz_en(a, b):
                seg = x[int(a * RATE):int(b * RATE)]
                e = np.abs(np.fft.rfft(seg)); f = np.fft.rfftfreq(len(seg), 1 / RATE)
                return e[(f > 1185) & (f < 1215)].max()
            self.assertGreater(voz_en(2.5, 2.8), 20 * voz_en(0.2, 0.5))   # a 2,5–2,8 s la voz sigue sonando

    def test_la_comprobacion_exige_el_texto_entero(self):
        self.assertEqual(doblar.cobertura('Drei, zwei, eins. Mal sehen, wie es aussieht.', '3, 2, 1, mal sehen, wie es aussieht.', 'de'), (1.0, True))
        parte, ultima = doblar.cobertura('Drei, zwei, eins. Mal sehen, wie es aussieht.', '3, 2, 1. Mal sie.', 'de')
        self.assertLess(parte, doblar.MIN_COBERTURA)
        self.assertFalse(ultima)

    def test_tramos_que_se_pisan_se_unen(self):
        self.assertEqual(doblar.unir([(0.0, 2.9, 0.0), (1.82, 2.94, 1.82)]), [(0.0, 2.94, 0.0)])
        self.assertEqual(doblar.unir([(0.0, 1.0, 0.0), (5.0, 6.0, 3.0)]), [(0.0, 1.0, 0.0), (5.0, 6.0, 3.0)])

    def test_la_voz_doblada_con_picos_se_limita_antes_de_la_mezcla(self):
        # Vídeo 165: la voz rehecha llegaba a 1,77 y el limitador de la mezcla bajaba la música 7,7 dB de golpe.
        t = np.arange(3 * RATE) / RATE
        x = np.repeat((1.7 * np.sin(2 * np.pi * 700 * t))[:, None], 2, axis=1).astype(np.float32)
        y = doblar.limitar(x, np.ones(len(x), np.float32), doblar.LIMITE_VOZ)
        self.assertLessEqual(np.abs(y).max(), doblar.LIMITE_VOZ + 1e-6)

    def test_el_limitador_solo_baja_lo_justo_y_solo_en_su_zona(self):
        t = np.arange(2 * RATE) / RATE
        x = np.repeat((1.2 * np.sin(2 * np.pi * 300 * t))[:, None], 2, axis=1).astype(np.float32)
        zona = np.zeros(len(x), np.float32)
        zona[RATE // 2:3 * RATE // 2] = 1
        y = doblar.limitar(x, zona)
        self.assertLessEqual(np.abs(y[int(0.7 * RATE):int(1.3 * RATE)]).max(), doblar.LIMITE_PICO + 1e-6)
        self.assertTrue(np.allclose(y[:int(0.3 * RATE)], x[:int(0.3 * RATE)]))

    def test_un_doblaje_de_otra_duracion_no_se_mezcla(self):
        tono(self.dir / 'corta.wav', 700, 2)
        video_con(self.dir / 'corta.wav', self.dir / 'dub.mp4', 2)
        with self.assertRaises(doblar.Fallo):
            doblar.mezclar(self.dir, self.dir / 'dub.mp4', self.dir / 'salida.m4a')

    def test_la_orden_deja_el_resultado_en_el_archivo_pedido(self):
        tono(self.dir / 'voz-de.wav', 700, 3)
        video_con(self.dir / 'voz-de.wav', self.dir / 'dub.mp4', 3)
        out = self.dir / 'r.json'
        code = doblar.main(['--resultado', str(out), 'mezclar', str(self.dir), str(self.dir / 'dub.mp4'), str(self.dir / 's.m4a')])
        self.assertEqual(code, 0)
        self.assertIn('"ok": true', out.read_text())


@unittest.skipUnless(HAS_NUMPY and FFMPEG, 'faltan numpy o ffmpeg')
class Colocar(unittest.TestCase):
    """Voz rehecha (vídeo 165): la frase nueva suena en su ventana, sin la voz vieja; fuera, la voz doblada queda igual."""
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix='colocar-'))
        tono(self.dir / 'base.wav', 700, 4)
        tono(self.dir / 'frase.wav', 400, 1.5)

    def tearDown(self):
        shutil.rmtree(self.dir, ignore_errors=True)

    def test_la_frase_nueva_sustituye_a_la_vieja_solo_en_su_ventana(self):
        r = doblar.colocar(self.dir / 'base.wav', self.dir / 'salida.wav', [(self.dir / 'frase.wav', 1.0, 3.0)])
        self.assertTrue(r['ok'])
        self.assertEqual(r['clips'][0]['ritmo'], 1.0)
        x, base = leer(self.dir / 'salida.wav'), leer(self.dir / 'base.wav')
        # Fuera de la ventana, idéntica a la base.
        self.assertLess(np.abs(x[:int(0.9 * RATE)] - base[:int(0.9 * RATE)]).max(), 1e-4)
        self.assertLess(np.abs(x[int(3.1 * RATE):] - base[int(3.1 * RATE):len(x)]).max(), 1e-4)
        # Dentro: la frase (400 Hz) y nada de la voz vieja (700 Hz).
        dentro = x[int(1.2 * RATE):int(2.3 * RATE), 0]
        espectro = np.abs(np.fft.rfft(dentro))
        f = np.fft.rfftfreq(len(dentro), 1 / RATE)
        self.assertGreater(espectro[np.abs(f - 400) < 3].max(), espectro[np.abs(f - 700) < 3].max() * 50)

    def test_la_frase_nueva_suena_al_volumen_de_la_voz_que_sustituye(self):
        tono(self.dir / 'baja.wav', 400, 1.5, volumen=0.1)
        r = doblar.colocar(self.dir / 'base.wav', self.dir / 'salida.wav', [(self.dir / 'baja.wav', 1.0, 3.0)])
        self.assertAlmostEqual(r['clips'][0]['ganancia_db'], 9.5, delta=0.5)
        dentro = leer(self.dir / 'salida.wav')[int(1.3 * RATE):int(2.2 * RATE)]
        self.assertAlmostEqual(np.sqrt(np.mean(dentro ** 2)), 0.3 / np.sqrt(2), delta=0.02)

    def test_si_no_cabe_se_acelera_y_no_se_sale_de_su_ventana(self):
        r = doblar.colocar(None, self.dir / 'salida.wav', [(self.dir / 'frase.wav', 1.0, 2.0)], segundos=4)
        self.assertGreater(r['clips'][0]['ritmo'], 1.3)
        x = leer(self.dir / 'salida.wav')
        self.assertLess(np.abs(x[int(2.05 * RATE):]).max(), 1e-4)
        self.assertGreater(np.abs(x[int(1.2 * RATE):int(1.8 * RATE)]).max(), 0.1)


HAS_LIBROSA = importlib.util.find_spec('librosa') is not None


@unittest.skipUnless(HAS_NUMPY and FFMPEG and HAS_LIBROSA, 'falta librosa')
class Voces(unittest.TestCase):
    """El tono de cada ventana dice el género y si la voz doblada salió susurrada (sin tono)."""
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix='voces-'))
        tono(self.dir / 'speech.wav', 260, 3)
        tono(self.dir / 'hombre.wav', 110, 3)
        ruido = (np.random.default_rng(1).standard_normal((3 * RATE, 2)) * 0.1).astype('<f4')
        doblar.escribir_wav(self.dir / 'susurro.wav', ruido)

    def tearDown(self):
        shutil.rmtree(self.dir, ignore_errors=True)

    def test_mujer_frente_a_hombre_y_frente_a_susurro(self):
        r = doblar.voces(self.dir, self.dir / 'hombre.wav', [(0.5, 2.5)])
        v = r['ventanas'][0]
        self.assertEqual(v['original']['genero'], 'mujer')
        self.assertEqual(v['doblada']['genero'], 'hombre')
        self.assertTrue(any('hombre' in m for m in v['mal']))
        s = doblar.voces(self.dir, self.dir / 'susurro.wav', [(0.5, 2.5)])['ventanas'][0]
        self.assertTrue(s['doblada']['susurro'])
        self.assertTrue(any('susurrado' in m for m in s['mal']))


@unittest.skipUnless(HAS_NUMPY and FFMPEG, 'faltan numpy o ffmpeg')
class Reparar(unittest.TestCase):
    def test_restaurar_pone_el_original_solo_en_las_ventanas(self):
        with tempfile.TemporaryDirectory() as d:
            d = Path(d)
            tono(d / 'doblado.wav', 300, 3.0)
            tono(d / 'original.wav', 900, 3.0)
            r = doblar.main(['restaurar', str(d / 'doblado.wav'), str(d / 'original.wav'), str(d / 'r.m4a'), '--ventanas', '1:2'])
            self.assertEqual(r, 0)
            x = leer(d / 'r.m4a')[:, 0]
            def tono_de(a, b):
                seg = x[int(a * RATE):int(b * RATE)]
                f = np.fft.rfftfreq(len(seg), 1 / RATE)
                return f[np.argmax(np.abs(np.fft.rfft(seg)))]
            self.assertAlmostEqual(tono_de(0.2, 0.8), 300, delta=10)   # fuera: el doblado
            self.assertAlmostEqual(tono_de(1.2, 1.8), 900, delta=10)   # dentro: el original
            self.assertAlmostEqual(tono_de(2.2, 2.8), 300, delta=10)

    def test_injertar_pone_el_trozo_nuevo_en_su_sitio_y_deja_el_resto(self):
        d = Path(tempfile.mkdtemp(prefix='doblar-injertar-'))
        try:
            tono(d / 'voz.wav', 300, 4)
            tono(d / 'trozo.wav', 900, 1)
            doblar.injertar(d / 'voz.wav', d / 'trozo.wav', 2.0, d / 'salida.wav')
            x = leer(d / 'salida.wav')[:, 0]

            def pico(a, b):
                seg = x[int(a * RATE):int(b * RATE)]
                f = np.fft.rfftfreq(len(seg), 1 / RATE)
                return f[np.argmax(np.abs(np.fft.rfft(seg)))]
            self.assertAlmostEqual(pico(0.5, 1.5), 300, delta=5)
            self.assertAlmostEqual(pico(2.2, 2.8), 900, delta=5)
            self.assertAlmostEqual(pico(3.2, 3.9), 300, delta=5)
        finally:
            shutil.rmtree(d, ignore_errors=True)

    def test_ampliar_coge_la_voz_pegada_a_la_frase(self):
        x = np.zeros((RATE * 6, 2), np.float32)
        t = np.arange(int(RATE * 2.5)) / RATE
        x[int(1.5 * RATE):int(4.0 * RATE)] = (0.3 * np.sin(2 * np.pi * 200 * t))[:, None]  # voz de 1,5 a 4 s
        a, b = doblar.ampliar(x, 2.5, 3.5)  # Whisper solo vio 2,5–3,5
        self.assertAlmostEqual(a, 1.5, delta=0.06)
        self.assertAlmostEqual(b, 4.0, delta=0.06)


def modelo_disponible():
    try:
        from rea_video import effects
        from rea_video.stems import models_dir
    except ImportError:
        return False
    return (models_dir() / effects.MODEL_NAME).is_file()


@unittest.skipUnless(HAS_NUMPY and FFMPEG and modelo_disponible(), 'sin el modelo BandIt v2 de rea-video en esta máquina')
class Separacion(unittest.TestCase):
    def test_separa_voz_musica_y_efectos_y_hace_el_video_con_solo_la_voz(self):
        d = Path(tempfile.mkdtemp(prefix='doblar-sep-'))
        try:
            tono(d / 'mezcla.wav', 220, 5)
            r = doblar.separar(d / 'mezcla.wav', d / 'pistas')
            self.assertTrue(r['ok'])
            for nombre in ('mix', 'speech', 'music', 'sfx'):
                self.assertAlmostEqual(doblar.duracion(d / 'pistas' / f'{nombre}.wav'), 5.0, delta=0.02)
            self.assertAlmostEqual(doblar.duracion(d / 'pistas' / 'dialogue-only.mp4'), 5.0, delta=0.1)
            # Un tono sostenido es música, no voz.
            self.assertGreater(r['music_db'], r['speech_db'])
        finally:
            shutil.rmtree(d, ignore_errors=True)



@unittest.skipUnless(HAS_NUMPY, 'falta numpy')
class TranscribirCancion(unittest.TestCase):
    def test_whisper_cancion_entera_sin_vad_con_tiempos(self):
        from unittest.mock import Mock, patch
        from types import SimpleNamespace as NS
        model = Mock()
        model.transcribe.return_value = ([NS(start=0.2, end=1.8, text=' Oma Hildegard', no_speech_prob=.14, avg_logprob=-.3, words=[
            NS(word=' Oma', start=0.2, end=0.7), NS(word=' Hildegard', start=0.7, end=1.8)])], NS(language='de', language_probability=.91))
        with patch.object(doblar, 'whisper', return_value=model), patch.object(doblar, 'tiene_audio', return_value=True), \
             patch.object(doblar, 'duracion', return_value=20):
            result = doblar.transcribir(Path('/referencia.mp4'))
        model.transcribe.assert_called_once_with('/referencia.mp4', vad_filter=False, beam_size=1, word_timestamps=True)
        self.assertEqual(result['idioma'], 'de')
        self.assertEqual(result['texto'], 'Oma Hildegard')
        self.assertEqual(result['frases'][0], dict(desde=.2, hasta=1.8, texto='Oma Hildegard',
                                                  prob=.91, no_habla=.14, confianza=-.3))
        self.assertEqual(result['segundos'], 20)
        self.assertEqual(result['words'][0], dict(word='Oma', startMs=200, endMs=700))

    def test_sin_whisper_falla_en_vez_de_generar_sin_contexto(self):
        from unittest.mock import patch
        with patch.object(doblar, 'whisper', return_value=None), patch.object(doblar, 'tiene_audio', return_value=True):
            with self.assertRaisesRegex(doblar.Fallo, 'Falta Whisper'):
                doblar.transcribir(Path('/referencia.mp4'))

@unittest.skipUnless(HAS_NUMPY and FFMPEG, 'necesita numpy y ffmpeg')
class CancionSincronizada(unittest.TestCase):
    def test_detecta_desfase_y_volumen_fuera_del_habla(self):
        with tempfile.TemporaryDirectory() as tmp:
            d = Path(tmp)
            rng = np.random.default_rng(189)
            song = rng.normal(0, .1, 8000 * 16).astype(np.float32)
            ref = song[8000 * 3:8000 * 13].copy() * .4
            ref[16000:32000] += rng.normal(0, .3, 16000)
            def save(name, x):
                doblar.ffmpeg('-f', 'f32le', '-ar', 8000, '-ac', 1, '-i', 'pipe:0', d / name, entrada=x.astype('<f4').tobytes())
            save('song.wav', song); save('ref.wav', ref)
            r = doblar.correlacion_cancion(d / 'song.wav', d / 'ref.wav', [(2, 4)])
            self.assertTrue(r['coincide'])
            self.assertAlmostEqual(r['desfase'], 3, places=3)
            self.assertGreater(r['correlacion'], .99)
            self.assertAlmostEqual(r['ganancia'], .4, places=3)
            # Desfase negativo: la referencia tiene tres segundos anteriores a la canción.
            save('late.wav', song[8000 * 3:])
            save('full.wav', song)
            r = doblar.correlacion_cancion(d / 'late.wav', d / 'full.wav')
            self.assertTrue(r['coincide'])
            self.assertAlmostEqual(r['desfase'], -3, places=3)

    def test_mapa_de_planos_y_velocidad_sin_separador(self):
        import json
        from unittest.mock import patch
        with tempfile.TemporaryDirectory() as tmp:
            d = Path(tmp)
            # Tres segundos a 220 Hz y tres a 440 Hz; el mapa salta al segundo 3 y lo acelera.
            t = np.arange(6 * RATE) / RATE
            song = (.1 * np.sin(2 * np.pi * np.where(t < 3, 220, 440) * t)).astype(np.float32)
            doblar.escribir_wav(d / 'song.wav', np.repeat(song[:, None], 2, axis=1))
            video_con(d / 'song.wav', d / 'input.mp4', 3)
            plan = dict(frames=90, duration_s=3, planos=[
                dict(role='replica', in_frame=90, out_frame=150, speed=2, start_s=0, end_s=1),
                dict(role='hook', in_frame=0, out_frame=60, speed=1, start_s=1, end_s=3)])
            (d / 'plan.json').write_text(json.dumps(plan))
            with patch.object(doblar, 'correlacion_cancion', return_value=dict(ok=True, coincide=True, desfase=0, correlacion=1, ganancia=.5)), \
                 patch.object(doblar, 'voces_mdx', side_effect=AssertionError('no debe separar')):
                r = doblar.sincronizar_cancion(d / 'input.mp4', d / 'song.wav', 'unused', d / 'plan.json', d / 'out.mp4')
            self.assertTrue(r['coincide'])
            x = leer(d / 'out.mp4')[:, 0]
            for a, b, hz in ((.1, .8, 880), (1.2, 2.8, 220)):
                seg = x[round(a * RATE):round(b * RATE)]
                peak = np.fft.rfftfreq(len(seg), 1 / RATE)[np.argmax(abs(np.fft.rfft(seg)))]
                self.assertAlmostEqual(peak, hz, delta=2)
                self.assertAlmostEqual(float(np.sqrt(np.mean(seg ** 2))), .05 / np.sqrt(2), delta=.002)

    def test_voz_sincronizada_sigue_velocidad_y_no_separa(self):
        from unittest.mock import patch
        with tempfile.TemporaryDirectory() as tmp:
            d = Path(tmp)
            tono(d / 'song.wav', 220, 4, volumen=.1)
            tono_en(d / 'voice.wav', 1200, 4, 1, 3, volumen=.2)
            video_con(d / 'song.wav', d / 'input.mp4', 4)
            heard = [dict(texto='Hallo', idioma='de')]
            with patch.object(doblar, 'whisper', return_value=object()), \
                 patch.object(doblar, 'frases', return_value=heard), \
                 patch.object(doblar, 'voces_mdx', side_effect=AssertionError('no debe separar')):
                r = doblar.encima(d / 'input.mp4', d / 'voice.wav', d / 'out.mp4', [(1, 3, 2, 2)], 'de', sincronizada=True)
            self.assertTrue(r['bien'], r['problemas'])
            self.assertGreater(r['fuera_igual'], .99)
            self.assertLessEqual(r['pico'], doblar.PICO_MAX)
            self.assertAlmostEqual(r['tramos'][0]['oir'][0], 2, delta=.02)
            self.assertAlmostEqual(r['tramos'][0]['oir'][1], 3, delta=.1)

    def test_cancion_distinta_no_sincroniza_ni_escribe_salida(self):
        with tempfile.TemporaryDirectory() as tmp:
            d = Path(tmp)
            rng = np.random.default_rng(12)
            for name in ('song.wav', 'ref.wav'):
                x = rng.normal(0, .1, 8000 * 10).astype('<f4')
                doblar.ffmpeg('-f', 'f32le', '-ar', 8000, '-ac', 1, '-i', 'pipe:0', d / name, entrada=x.tobytes())
            r = doblar.sincronizar_cancion('unused.mp4', d / 'song.wav', d / 'ref.wav', 'unused.json', d / 'out.mp4')
            self.assertFalse(r['coincide'])
            self.assertLess(r['correlacion'], .5)
            self.assertFalse((d / 'out.mp4').exists())

if __name__ == '__main__':
    unittest.main(verbosity=2)
