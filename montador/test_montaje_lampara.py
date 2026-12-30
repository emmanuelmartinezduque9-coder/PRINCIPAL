#!/usr/bin/env python3
"""Pruebas del montaje de lámparas: planos acelerados, la luz en el golpe y los rótulos en los cortes."""
import shutil
import sys
import tempfile
import unittest
import wave
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import montaje_lampara as ml  # noqa: E402

FPS = ml.FPS
# En la aplicación los localiza `montar_auto.py`; aquí, igual, desde el PATH.
for nombre in ('FFMPEG', 'FFPROBE'):
    setattr(ml.m, nombre, shutil.which(nombre.lower()) or getattr(ml.m, nombre))


def cancion(path, tramos):
    """WAV de prueba: [(segundos, amplitud)]."""
    import numpy as np
    sr = 22050
    x = np.concatenate([a * np.sin(2 * np.pi * 110 * np.arange(int(s * sr)) / sr) for s, a in tramos])
    with wave.open(str(path), 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr)
        w.writeframes((x * 32000).astype('<i2').tobytes())
    return str(path)


class Lampara(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(); self.dir = Path(self.tmp.name)
        self.lista = ml.planos(15 * FPS, [6 * FPS, 9 * FPS, 11 * FPS, 13 * FPS], 10 * FPS)

    def tearDown(self):
        self.tmp.cleanup()

    def test_planos_acelerados(self):
        self.assertEqual([p['speed'] for p in self.lista], [1.25, 1.5, 1.3, 1.5, 1.5])
        hablado = ml.planos(15 * FPS, [6 * FPS], 10 * FPS, [(1, 3)])
        self.assertEqual(hablado[0]['speed'], 1.1)

    def test_golpe_marcado(self):
        song = cancion(self.dir / 'a.wav', [(9, .1), (12, .9)])
        lista, ruta, golpe, _ = ml.colocar(self.lista, 10 * FPS, song, 9.0, self.dir)
        self.assertEqual((ruta, golpe, lista), (song, 9.0, self.lista))

    def test_aprieta_un_poco(self):
        t = ml.segundo_encendido(self.lista, 10 * FPS)
        song = cancion(self.dir / 'b.wav', [(t - .5, .1), (14, .9)])
        lista, _, golpe, _ = ml.colocar(self.lista, 10 * FPS, song, t - .5, self.dir)
        self.assertLessEqual(ml.segundo_encendido(lista, 10 * FPS), golpe)
        self.assertTrue(all(p['speed'] <= ml.V_TOPE for p in lista))

    def test_otro_golpe(self):
        song = cancion(self.dir / 'c.wav', [(2, .1), (4, .9), (3, .1), (12, .9)])
        _, ruta, golpe, _ = ml.colocar(self.lista, 10 * FPS, song, 2.0, self.dir)
        self.assertEqual(ruta, song); self.assertAlmostEqual(golpe, 9.0, delta=.1)

    def test_entrada_repetida(self):
        song = cancion(self.dir / 'd.wav', [(2, .1), (18, .9)])
        lista, ruta, golpe, _ = ml.colocar(self.lista, 10 * FPS, song, 2.0, self.dir)
        self.assertNotEqual(ruta, song); self.assertGreaterEqual(golpe, ml.segundo_encendido(lista, 10 * FPS))
        self.assertTrue(any(abs(g - golpe) < .1 for g, _ in ml.golpes(ruta)))

    def test_rotulos_en_cortes(self):
        r = ml.rotulos([dict(texto='Uno', desde_s=0), dict(texto='Dos', desde_s=9.2)], self.lista, 15 * FPS, 15, 'Ya')
        cortes = [0]
        for p in self.lista:
            cortes.append(cortes[-1] + ml.salida(p))
        self.assertEqual([x['role'] for x in r], ['main', 'extra', 'cta'])
        self.assertEqual([round(x['start'] * FPS) for x in r], [0, cortes[2], cortes[3]])
        self.assertEqual(round(r[-1]['end'] * FPS), cortes[-1])

    def test_encendido_y_cortes(self):
        import numpy as np
        rgb = np.full((72, 96, 54, 3), 90, np.float32)
        rgb[40:] = (200, 150, 80)
        self.assertEqual(ml.fotograma_encendido(rgb, 1.5, 1.75), 40)
        self.assertEqual(ml.cortes(rgb, 40), [])


if __name__ == '__main__':
    unittest.main()
