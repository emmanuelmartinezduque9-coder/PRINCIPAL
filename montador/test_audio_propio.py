#!/usr/bin/env python3
"""Pruebas de audio_propio.py (orden de Emmanuel, 30/11/2026: los clips de Seedance con su sonido). Sin red ni Whisper.
`python3 -I montador/test_audio_propio.py`."""
import importlib.util
import json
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
    import audio_propio
    import doblar
RATE = 48000


def wav(ruta, x):
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(RATE), '-ac', '2', '-i', 'pipe:0', '-c:a', 'pcm_f32le', str(ruta)],
                   input=np.repeat(x[:, None], 2, axis=1).astype('<f4').tobytes(), check=True)


def mp4(ruta, audio, segundos):
    """Vídeo negro de `segundos` con `audio` (o sin audio si es None)."""
    args = ['ffmpeg', '-v', 'error', '-y', '-f', 'lavfi', '-i', f'color=c=black:s=320x568:r=30:d={segundos}']
    if audio is not None:
        args += ['-i', str(audio), '-map', '0:v', '-map', '1:a', '-c:a', 'aac', '-b:a', '256k']
    subprocess.run(args + ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-t', str(segundos), str(ruta)], check=True)


def banda(x, c):
    e = np.abs(np.fft.rfft(x)); f = np.fft.rfftfreq(len(x), 1 / RATE)
    return e[(f > c - 15) & (f < c + 15)].max()


@unittest.skipUnless(HAS_NUMPY and FFMPEG, 'faltan numpy o ffmpeg')
class AudioPropio(unittest.TestCase):
    def setUp(self):
        self.d = Path(tempfile.mkdtemp(prefix='audio-propio-'))
        self._whisper = doblar.whisper
        doblar.whisper = lambda: None
        t = np.arange(6 * RATE) / RATE
        wav(self.d / 'cancion.wav', 0.3 * np.sin(2 * np.pi * 220 * t))       # el montaje: la canción
        mp4(self.d / 'montaje.mp4', self.d / 'cancion.wav', 6)
        t2 = np.arange(4 * RATE) / RATE
        wav(self.d / 'escena.wav', 0.2 * np.sin(2 * np.pi * 900 * t2))      # el sonido del clip de Seedance
        mp4(self.d / 'seedance.mp4', self.d / 'escena.wav', 4)
        mp4(self.d / 'mudo.mp4', None, 4)                                   # un clip de antes, sin audio
        # El plan aplicado: de 3 a 5 s del montaje suena el clip de Seedance (sus segundos 1 a 3).
        self.plan = self.d / 'plan.json'
        self.plan.write_text(json.dumps({'frames': 180, 'duration_s': 6, 'planos': [
            {'role': 'hook', 'path': str(self.d / 'otro.mp4'), 'in_frame': 0, 'out_frame': 90, 'speed': 1, 'start_s': 0, 'end_s': 3},
            {'role': 'body', 'path': str(self.d / 'seedance.mp4'), 'in_frame': 30, 'out_frame': 90, 'speed': 1, 'start_s': 3, 'end_s': 5}]}))

    def test_referencia_con_voz_solo_en_su_ventana(self):
        from unittest.mock import patch
        cancion = doblar.leer(self.d / 'cancion.wav')
        clip = self.d / 'seedance.mp4'
        voz = doblar.leer(clip)
        original = cancion.copy()
        original[RATE:2*RATE] += .15 * np.sin(2*np.pi*500*np.arange(RATE)/RATE)[:, None]
        ref = self.d / 'ref.wav'
        doblar.escribir_wav(ref, original)
        plan = dict(frames=120, duration_s=4, planos=[
            dict(start_s=0, end_s=2, in_frame=60, out_frame=120),
            dict(start_s=2, end_s=4, in_frame=0, out_frame=60)])
        salida = self.d / 'final.mp4'
        args = (clip, plan, salida, ref, [dict(startS=1, endS=2)])
        with patch.object(doblar, 'pistas_bandit', return_value=(original-cancion, cancion, cancion*0)):
            r = audio_propio.original(*args)
        self.assertTrue(r['musica'])
        self.assertEqual(r['dialogo'], [dict(startS=3, endS=4)])
        x = doblar.leer(salida)[:, 0]
        self.assertGreater(banda(x[:RATE], 220), 1000)
        self.assertLess(banda(x[:RATE], 900), 10)
        dentro = x[int(3.1*RATE):int(3.9*RATE)]
        self.assertGreater(banda(dentro, 900), 1000)
        self.assertGreater(banda(dentro, 220), 200)
        self.assertLess(banda(dentro, 500), 10)
        self.assertFalse(audio_propio.coincide_original(voz, r['huella']))
        self.assertTrue(audio_propio.coincide_original(doblar.leer(salida), r['huella']))
        with patch.object(doblar, 'pistas_bandit', side_effect=doblar.Fallo('BandIt')):
            r = audio_propio.original(*args)
        self.assertIn('BandIt', r['nota'])
        self.assertGreater(banda(doblar.leer(salida)[3*RATE:4*RATE, 0], 500), 1000)
        with patch.object(doblar, 'pistas_bandit', return_value=(original, cancion*0, cancion*0)):
            self.assertFalse(audio_propio.original(*args)['cambiado'])

    def test_564_los_recortes_de_los_planos_no_cortan_la_musica(self):
        """Vídeo 564 (SegensSchein): cada cambio de plano quitaba entre 0,1 y 0,3 s de canción."""
        from unittest.mock import patch
        ruido = np.random.default_rng(564).normal(0, .1, 6*RATE).astype(np.float32)
        ref = self.d / 'ref.wav'
        doblar.escribir_wav(ref, np.repeat(ruido[:, None], 2, axis=1))
        plan = dict(frames=120, duration_s=4, planos=[
            dict(start_s=0, end_s=1, in_frame=3), dict(start_s=1, end_s=2.5, in_frame=38), dict(start_s=2.5, end_s=4, in_frame=92)])
        salida = self.d / 'final.mp4'
        fuente = doblar.leer(ref)
        vacia = np.zeros_like(fuente)
        for frases in ([], [dict(startS=1.5, endS=2)]):
            with patch.object(doblar, 'pistas_bandit', return_value=(vacia, fuente, vacia)):
                audio_propio.original(self.d / 'seedance.mp4', plan, salida, ref, frases)
            x = doblar.leer(salida)[:, 0]
            for t in (.2, .9, 2.4, 3.2):
                i, j = round(t*RATE), round((t+.1)*RATE)
                a, b = x[i:i+RATE//4], fuente[j:j+RATE//4, 0]
                if not (frases and 1.1 < t < 2.2):
                    self.assertGreater(np.corrcoef(a, b)[0, 1], .8, (t, frases))

    def test_523_repone_la_referencia_si_solo_suena_wan(self):
        final = self.d / 'final.mp4'
        r = audio_propio.original(self.d / 'seedance.mp4', {}, final, self.d / 'cancion.wav', [])
        self.assertTrue(r['repuesto'])
        self.assertTrue(audio_propio.coincide_original(doblar.leer(final), r['huella']))

    def test_el_drop_no_puede_faltar_aunque_coincida_el_principio(self):
        x = doblar.leer(self.d / 'cancion.wav')
        huella = audio_propio.huella_original(x, np.zeros(len(x)))
        x[4*RATE:] = 0
        self.assertFalse(audio_propio.coincide_original(x, huella))

    def test_lote_154_del_montaje_al_revisor(self):
        t = np.arange(round(10.604 * RATE)) / RATE
        wav(self.d / 'referencia.wav', np.where(t < 6.5, .1, .35) * np.sin(2*np.pi*440*t))
        wav(self.d / 'wan.wav', .15 * np.sin(2*np.pi*880*t))
        mp4(self.d / 'wan.mp4', self.d / 'wan.wav', 10.604)
        final = self.d / 'salida.mp4'
        self.plan.write_text(json.dumps(dict(duration_s=10.604, frames=318, planos=[
            dict(in_frame=0, start_s=0, end_s=8.7), dict(in_frame=261, start_s=8.7, end_s=10.604)])))
        ventanas = self.d / 'ventanas.json'
        ventanas.write_text('[]')
        cmd = [sys.executable, '-B', str(HERE / 'audio_propio.py')]
        r = json.loads(subprocess.check_output(cmd + [self.d / 'wan.mp4', self.plan, final,
                       '--original', self.d / 'referencia.wav', '--ventanas', ventanas]))
        huella = self.d / 'huella.txt'
        huella.write_text(r['huella'])
        for archivo, esperado in [(final, True), (self.d / 'wan.mp4', False)]:
            revision = json.loads(subprocess.check_output(cmd + [archivo, '--huella', huella]))
            self.assertEqual(revision['coincide'], esperado)
        x = doblar.leer(final)
        self.assertGreater(audio_propio.db(x[7*RATE:]), audio_propio.db(x[:6*RATE]) + 8)

    def tearDown(self):
        doblar.whisper = self._whisper
        shutil.rmtree(self.d, ignore_errors=True)

    def test_sin_cancion_en_su_tramo_suena_el_clip_y_fuera_lo_de_antes(self):
        r = audio_propio.poner(self.d / 'montaje.mp4', self.plan, self.d / 's.mp4', [self.d / 'seedance.mp4'], 'sustituir', 'de')
        self.assertTrue(r['cambiado'])
        self.assertEqual(r['problemas'], [])
        x = doblar.leer(self.d / 's.mp4')[:, 0]
        dentro, fuera = x[int(3.3 * RATE):int(4.7 * RATE)], x[int(0.5 * RATE):int(2.5 * RATE)]
        self.assertGreater(banda(dentro, 900), 20 * banda(dentro, 220))   # el sonido del clip, sin lo de antes
        self.assertGreater(banda(fuera, 220), 20 * banda(fuera, 900))     # fuera, igual que antes
        self.assertGreater(r['tramos'][0]['salida_db'], audio_propio.UMBRAL_SILENCIO_DB)

    def test_con_cancion_el_clip_va_debajo_y_la_cancion_manda(self):
        r = audio_propio.poner(self.d / 'montaje.mp4', self.plan, self.d / 's.mp4', [self.d / 'seedance.mp4'], 'debajo', 'de')
        t = r['tramos'][0]
        self.assertTrue(t['puesto'])
        self.assertAlmostEqual(t['clip_db'] + t['ganancia_db'], t['cancion_db'] - audio_propio.GANANCIA_DEBAJO_DB, delta=0.2)
        x = doblar.leer(self.d / 's.mp4')[int(3.3 * RATE):int(4.7 * RATE), 0]
        self.assertGreater(banda(x, 220), banda(x, 900))                  # la canción por encima
        self.assertGreater(banda(x, 900), 0.05 * banda(x, 220))           # y la escena se oye

    def test_un_clip_mudo_no_se_toca_y_se_dice(self):
        plan = json.loads(self.plan.read_text())
        plan['planos'][1]['path'] = str(self.d / 'mudo.mp4')
        self.plan.write_text(json.dumps(plan))
        r = audio_propio.poner(self.d / 'montaje.mp4', self.plan, self.d / 's.mp4', [self.d / 'mudo.mp4'], 'sustituir', 'de')
        self.assertFalse(r['cambiado'])
        self.assertIn('no trae sonido', r['tramos'][0]['motivo'])

    def test_si_en_el_clip_se_habla_en_otro_idioma_no_se_usa(self):
        audio_propio.habla_en_otro_idioma = lambda w, x, destino: [dict(texto='Look at this!', idioma='en')]
        doblar.whisper = lambda: object()
        try:
            r = audio_propio.poner(self.d / 'montaje.mp4', self.plan, self.d / 's.mp4', [self.d / 'seedance.mp4'], 'sustituir', 'de')
        finally:
            import importlib
            importlib.reload(audio_propio)
        self.assertFalse(r['cambiado'])
        self.assertIn('otro idioma', r['tramos'][0]['motivo'])


if __name__ == '__main__':
    unittest.main(verbosity=2)
