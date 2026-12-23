#!/usr/bin/env python3
"""Pruebas del frente «montaje, ritmo y canciones» (auditoría del 08/12/2026): cortes fijos en el beat de la canción,
la voz de Wan por encima de la canción (sin bajar la canción), la réplica con Wan recortada como su referencia, el difuminado de las
franjas con texto del clip antes de nuestros rótulos y la canción corta (una pregunta). Sin red; las de montaje de
verdad se saltan si faltan ffmpeg, numpy, Pillow, librosa o una fuente TTF.
Se lanza con `python3 -I -B montador/test_montaje_ritmo.py`."""
import importlib.util
import json
import os
import shutil
import re
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

HAS_NUMPY = importlib.util.find_spec('numpy') is not None
HAS_PIL = importlib.util.find_spec('PIL') is not None
HAS_LIBROSA = importlib.util.find_spec('librosa') is not None
FFMPEG = shutil.which('ffmpeg') and shutil.which('ffprobe')
FONTS = [p for p in ('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', '/System/Library/Fonts/Supplemental/Arial.ttf',
                     '/Library/Fonts/Arial.ttf') if Path(p).is_file()]

import montar_auto as ma  # noqa: E402
import montador as mo  # noqa: E402

FPS = ma.FPS
SPEC = dict(version=1, videoId=287, title='Vídeo 287', kind='replicar', product=dict(name='EisWerk', language='de'),
            hookMs=None, texts=dict(main='EISWERK 😍', cta='Kommentiere „EisWerk“, wenn du auch eine willst! 🤩'),
            song=dict(path='/tmp/c.mp3', dropMs=9320, startMs=1500), editReferenceUrl=None)


def ffmpeg(*args):
    subprocess.run(['ffmpeg', '-v', 'error', '-y', *args], check=True)


class CancionEnLosCortes(unittest.TestCase):
    """Arreglo 1: con los cortes de la referencia fijos, se mueve la canción (±½ beat) y no los cortes."""

    def test_mueve_la_cancion_para_que_los_cortes_caigan_en_beat(self):
        beats = [round(0.2 + 0.5 * k, 4) for k in range(60)]   # 120 BPM, con un desfase de 0,2 s
        offset = 5.0                                              # el fragmento empieza en el 5,0 s de la canción
        cuts = [1.0, 2.5, 4.0]                                    # cortes de la referencia, a 0,2 s de cualquier beat
        d, con, sin = mo.alinear_cancion(cuts, beats, offset, 120)
        self.assertEqual(sin, 0)
        self.assertEqual(con, 3)
        self.assertLessEqual(abs(d), 0.25 + 1e-9)               # nunca más de ½ beat: el drop casi no se mueve
        self.assertEqual(mo.cortes_en_beat(cuts, [b - offset - d for b in beats]), 3)

    def test_sin_beats_o_sin_cortes_no_se_mueve(self):
        self.assertEqual(mo.alinear_cancion([], [1.0, 1.5], 3.0), (0.0, 0, 0))
        self.assertEqual(mo.alinear_cancion([1.0], [], 3.0), (0.0, 0, 0))

    def test_ya_en_beat_no_se_mueve(self):
        beats = [0.5 * k for k in range(40)]
        d, con, sin = mo.alinear_cancion([1.0, 2.0], beats, 4.0, 120)
        self.assertEqual((d, con, sin), (0.0, 2, 2))

    def test_la_autocomprobacion_de_la_replica_mide_los_cortes_en_beat(self):
        # Antes `cortes_en_beat` estaba escrito a 0 a mano (montador.py, self_check_replica): ningún montaje daba otra cifra.
        segs = [dict(section='replica', out_first=0, out_end=24), dict(section='replica', out_first=24, out_end=60)]
        with patch.object(mo, 'probe', return_value=dict(streams=[dict(codec_type='video', nb_read_frames='60', duration='2.5')])):
            check = mo.self_check_replica('render.mp4', segs, [], 60, beats=[0.5, 1.0, 1.5])
        self.assertEqual(check['cortes_en_beat'], 1)
        self.assertEqual(check['distancia_corte_beat_s'], [0.0])
        self.assertTrue(check['planos'][1]['en_beat'])

    def test_la_cancion_personalizada_no_se_mueve(self):
        spec = dict(SPEC, product=dict(name='Suena', language='de', kind='cancion'), song=dict(path='/c.mp3', dropMs=0, startMs=0))
        plan, _ = ma.construir_plan(spec, [('clip', '/clip.mp4')], '/w', '/f.ttf')
        self.assertNotIn('alinear_beats', plan['audio'])
        plan, _ = ma.construir_plan(SPEC, [('clip', '/clip.mp4')], '/w', '/f.ttf')
        self.assertTrue(plan['audio']['alinear_beats'])


class VozDeWanSobreLaCancion(unittest.TestCase):
    """La canción nunca baja cuando hablan (Emmanuel, 23/12/2026): volumen fijo y se sube la voz."""

    def test_con_voz_la_cancion_no_se_comprime(self):
        graph = ';'.join(mo.wan_mix_graph(3.2, [(1, 0.0, 2.0, 1.0, 0.0, True), (2, 0.0, 3.0, 1.0, 2.0, False)], 0.8, 0.95, 5.0))
        self.assertNotIn('sidechaincompress', graph)
        self.assertIn('[ms][c0][c1]amix=inputs=3', graph)

    @unittest.skipUnless(FFMPEG, "Falta FFmpeg")
    def test_la_cancion_suena_igual_con_voz_y_sin_voz(self):
        """Canción a 200 Hz y voz a 2000 Hz: el nivel de los 200 Hz es el mismo mientras hablan que después."""
        graph = ['[0:a]volume=18dB[m]'] + mo.wan_mix_graph(8.3, [(1, 0, 3, 1, 0, True)], .8, .95, 6)
        def nivel(desde):
            salida = subprocess.run(['ffmpeg', '-hide_banner', '-f', 'lavfi', '-i', 'sine=f=200:d=6', '-f', 'lavfi', '-i', 'sine=f=2000:d=3',
                                     '-filter_complex', ';'.join(graph) + f';[mix]atrim={desde}:{desde + 1},lowpass=f=300:p=2,lowpass=f=300:p=2,volumedetect[o]',
                                     '-map', '[o]', '-f', 'null', '-'], capture_output=True, text=True).stderr
            return float(re.search(r'mean_volume: (-?[\d.]+)', salida).group(1))
        self.assertAlmostEqual(nivel(1), nivel(4), delta=.4)

    @unittest.skipUnless(FFMPEG, "Falta FFmpeg")
    def test_cancion_despues_del_unico_dialogo(self):
        graph = ['[0:a]anull[m]'] + mo.wan_mix_graph(0, [(1, 0, 3.5, 1, 0, True)], 1, .95, 11.708)
        pcm = subprocess.check_output(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'sine=d=11.708',
                                       '-f', 'lavfi', '-i', 'sine=d=3.5', '-filter_complex', ';'.join(graph),
                                       '-map', '[mix]', '-ac', '1', '-ar', '8000', '-f', 's16le', '-'])
        self.assertAlmostEqual(len(pcm) / 16000, 11.708, delta=.03)
        self.assertTrue(any(pcm[-8000:]))

    def test_sin_voz_la_mezcla_aprobada_no_cambia(self):
        graph = ';'.join(mo.wan_mix_graph(3.2, [(1, 1.0, 4.3, 1.0, 3.5)], 0.8, 0.95, 10.0))
        self.assertNotIn('sidechaincompress', graph)
        self.assertIn('[ms][c0]amix=inputs=2:normalize=0', graph)

    def test_la_voz_de_la_toma_llega_al_plan(self):
        spec = dict(SPEC, kind='desde_cero', metodoWan=True, clips=[
            dict(role='hook', path='/h.mp4', speech=dict(text='Eins, zwei, drei!', gender='mujer')),
            dict(role='body', path='/b.mp4', trim=dict(fromS=0, toS=2)),
            dict(role='body', path='/c.mp4', trim=dict(fromS=0, toS=2), speech=dict(text='Wow!', gender='mujer'))])
        with patch.object(ma.m, 'video_frames', return_value=96):
            plan, _ = ma.construir_plan(spec, [('hook', '/h.mp4'), ('body', '/b.mp4'), ('body', '/c.mp4')], '/w', 'f.ttf', gancho=(0, 48))
        self.assertEqual([bool(c.get('voz')) for c in plan['clips']], [True, False, True])


class ReplicaConWan(unittest.TestCase):
    """Arreglo 5: la réplica con Wan se recorta a la duración y los cortes de la referencia, aunque no tenga rótulos."""

    def test_cada_corte_de_la_referencia_con_su_corte_del_clip(self):
        # Vídeo 304: el clip de Wan tiene un corte de más (a 4,9 s) entre los de la referencia.
        cortes = [round(t * FPS) for t in (3.7, 4.9, 5.6, 7.6, 9.9)]
        self.assertEqual(ma.emparejar_cortes(cortes, [3.833, 5.5, 7.5, 10.0]), [round(t * FPS) for t in (3.7, 5.6, 7.6, 9.9)])
        self.assertIsNone(ma.emparejar_cortes(cortes, [3.833, 6.5]))

    def test_sin_rotulos_se_recorta_como_la_referencia(self):
        spec = dict(SPEC, replicaExacta=dict(duracionS=10.0, cortesS=[4.0, 7.0]), clips=[dict(role='clip', path='/clip.mp4')])
        clip_frames = 12 * FPS
        with patch.object(ma.m, 'video_frames', return_value=clip_frames), \
             patch.object(ma.m, 'scene_cuts', return_value=[2.0, 4.1, 7.2]):
            plan, _ = ma.construir_plan(spec, [('clip', '/clip.mp4')], '/w', 'f.ttf')
        self.assertFalse(any(c.get('auto') for c in plan['clips']))
        total = sum(c['out_frame'] - c['in_frame'] for c in plan['clips'])
        self.assertLessEqual(total, 10 * FPS)
        self.assertGreaterEqual(total, 9 * FPS)
        # Los cortes del montaje en los de la referencia (4,0 y 7,0 s), no en los del clip (2,0 / 4,1 / 7,2 s).
        cortes = ma.cortes_del_montaje([(c['in_frame'], c['out_frame']) for c in plan['clips']])
        self.assertEqual(cortes, [4 * FPS, 7 * FPS])
        self.assertEqual([t['role'] for t in plan['texts']], ['main', 'cta'])

    def test_sin_replica_exacta_sigue_el_patron(self):
        with patch.object(ma.m, 'video_frames', return_value=12 * FPS):
            plan, _ = ma.construir_plan(dict(SPEC, clips=[dict(role='clip', path='/clip.mp4')]), [('clip', '/clip.mp4')], '/w', 'f.ttf')
        self.assertTrue(plan['clips'][0].get('auto'))


class GanchoGeneradoYRestoReplicado(unittest.TestCase):
    """Arreglo 2 (vídeos 286 y 287): el replicado entra detrás del gancho generado, desde su segundo hasta el final; si
    el clip dura unos fotogramas menos que la referencia, se corta en su último fotograma."""

    def test_el_tramo_que_se_pasa_un_poco_se_corta_en_el_ultimo_fotograma(self):
        spec = dict(SPEC, hookMs=2567, hookExact=True, clips=[dict(role='hook', path='/s.mp4'), dict(role='body', path='/g.mp4', trim=dict(fromS=2.567, toS=14.7))])
        with patch.object(ma.m, 'video_frames', return_value=350):   # 14,58 s: 3 fotogramas menos que 14,7 s
            plan, _ = ma.construir_plan(spec, [('hook', '/s.mp4'), ('body', '/g.mp4')], '/w', 'f.ttf', gancho=(0, 62))
        self.assertEqual((plan['clips'][1]['in_frame'], plan['clips'][1]['out_frame']), (62, 350))
        with patch.object(ma.m, 'video_frames', return_value=300), self.assertRaisesRegex(ma.Fallo, 'supera la duración'):
            ma.construir_plan(spec, [('hook', '/s.mp4'), ('body', '/g.mp4')], '/w', 'f.ttf', gancho=(0, 62))


class FranjasDelClip(unittest.TestCase):
    """Arreglo 7 (textos.md, arreglo 4): el texto que el clip copió de la referencia se difumina antes de nuestros rótulos."""

    def test_las_franjas_de_la_referencia_pasan_al_tiempo_del_montaje(self):
        edicion = dict(duracion_s=8.0, cortes_s=[4.0], franjas=[dict(desde_s=0.0, hasta_s=4.0, top=0.15, bottom=0.3),
                                                               dict(desde_s=4.0, hasta_s=8.0, top=0.8, bottom=0.9)])
        out = ma.franjas_replica(edicion, [(0, 8 * FPS)], 'entero')
        self.assertEqual([(f['desde_s'], f['hasta_s']) for f in out], [(0.0, 4.0), (4.0, 8.0)])
        self.assertEqual((out[1]['top'], out[1]['bottom']), (0.8, 0.9))
        self.assertEqual(ma.franjas_replica(dict(edicion, franjas=[]), [(0, 8 * FPS)], 'entero'), [])

    def test_el_difuminado_va_solo_en_su_ventana(self):
        graph = ';'.join(mo.blur_bands_graph('cat', 'limpio', mo.franjas_limpias([dict(top=0.15, bottom=0.3, desde_s=1, hasta_s=3)], 5)))
        self.assertIn("enable='between(t,1.0000,3.0000)'", graph)
        self.assertIn('boxblur', graph)
        self.assertTrue(graph.endswith('[limpio]'))
        self.assertEqual(mo.blur_bands_graph('cat', 'limpio', []), ['[cat]null[limpio]'])


def _deps_montaje():
    return FFMPEG and HAS_NUMPY and HAS_PIL and FONTS


@unittest.skipUnless(_deps_montaje(), 'faltan ffmpeg, numpy, Pillow o una fuente TTF')
class MontajeDeVerdad(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = Path(tempfile.mkdtemp(prefix='prueba-montaje-ritmo-'))
        os.environ['MONTADOR_CACHE'] = str(cls.tmp / 'cache')
        cls.hook = cls.tmp / 'gancho.mp4'
        cls.body = cls.tmp / 'cuerpo.mp4'
        ffmpeg('-f', 'lavfi', '-i', 'testsrc2=s=270x480:r=30:d=4.5', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', str(cls.hook))
        ffmpeg('-f', 'lavfi', '-i', 'mandelbrot=s=270x480:r=30', '-t', '8', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', str(cls.body))
        # Clics a 120 BPM desplazados 0,2 s: ningún corte fijo cae en beat si la canción no se mueve.
        cls.song = cls.tmp / 'clics.wav'
        ffmpeg('-f', 'lavfi', '-i', "aevalsrc='if(lt(mod(t+0.3\\,0.5)\\,0.03)\\,sin(2*PI*1500*t)\\,0)':s=22050:d=40", str(cls.song))

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.tmp, ignore_errors=True)
        os.environ.pop('MONTADOR_CACHE', None)

    def montar(self, name, spec):
        work = self.tmp / name
        spec_path = self.tmp / f'{name}.json'
        spec_path.write_text(json.dumps(spec, ensure_ascii=False))
        code = ma.main([str(spec_path), str(work), '--fuente', FONTS[0]])
        return code, json.loads((work / 'resultado.json').read_text()), work

    @unittest.skipUnless(HAS_LIBROSA, 'sin librosa no hay beats')
    def test_cortes_fijos_en_el_beat_de_la_cancion(self):
        spec = dict(SPEC, kind='solo_gancho', hookMs=3000, hookExact=True,
                    clips=[dict(role='hook', path=str(self.hook)), dict(role='body', path=str(self.body), trim=dict(fromS=1, toS=3.5)),
                           dict(role='body', path=str(self.body), trim=dict(fromS=4, toS=6.2))],
                    song=dict(path=str(self.song), dropMs=8000, startMs=0, durationMs=40000))
        code, result, work = self.montar('beat', spec)
        self.assertEqual(code, 0, result)
        applied = json.loads((work / 'revision' / 'salida - plan-aplicado.json').read_text())
        alineado = applied['cancion_alineada_a_cortes']
        self.assertEqual(alineado['cortes'], 2)
        self.assertEqual(alineado['cortes_en_beat_sin_mover'], 0)
        self.assertEqual(alineado['cortes_en_beat'], 2)
        self.assertLessEqual(abs(alineado['desplazamiento_s']), 0.25 + 1e-6)
        # Lo que se guarda lo mide la autocomprobación, no un 0 escrito a mano.
        self.assertEqual(result['autocomprobacion']['cortesEnBeat'], '2/2')
        # Los segundos de la referencia no se tocan: el gancho dura 3 s y el primer cuerpo 2,5 s.
        for plano, dur in zip(applied['planos'], [3.0, 2.5, 2.2]):
            self.assertAlmostEqual(plano['dur_s'], dur, delta=1 / FPS)
        # La canción suena donde dice el plan (los clics se repiten cada 0,5 s: la medida vale salvo un beat entero).
        medido = applied['comprobaciones']['song_offset_measured_s'] - applied['audio']['song_offset_s']
        self.assertLessEqual(abs((medido + 0.25) % 0.5 - 0.25), 0.03)

    def test_replica_sin_banda_difuminada(self):
        # Emmanuel, 09/12/2026: ninguna réplica sale con una banda difuminada donde la referencia tenía su texto.
        edicion = dict(duracion_s=8.0, cortes_s=[4.0],
                       rotulos=[dict(desde_s=0.0, texto='Setz das auf meine|Wunschliste 🍦🎄', cta=False),
                                dict(desde_s=4.0, texto='Kommentiere „EisWerk“', cta=True)],
                       franjas=[dict(desde_s=0.0, hasta_s=4.0, top=0.15, bottom=0.3), dict(desde_s=4.0, hasta_s=8.0, top=0.7, bottom=0.8)])
        textura = self.tmp / 'textura.mp4'
        ffmpeg('-f', 'lavfi', '-i', 'testsrc2=s=270x480:r=30:d=8', '-vf', 'noise=alls=60:allf=t', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', str(textura))
        spec = dict(SPEC, song=None, clips=[dict(role='clip', path=str(textura))], edicionReferencia=edicion)
        code, result, work = self.montar('franjas', spec)
        self.assertEqual(code, 0, result)
        plan = json.loads((work / 'plan.json').read_text())
        self.assertFalse(plan.get('franjas'))

    def test_cancion_corta_pregunta_cual(self):
        corta = self.tmp / 'corta.wav'
        ffmpeg('-f', 'lavfi', '-i', 'anoisesrc=d=5:c=pink:a=0.1', str(corta))
        spec = dict(SPEC, clips=[dict(role='clip', path=str(self.body))], song=dict(path=str(corta), dropMs=4000, startMs=0, durationMs=5000))
        code, result, _ = self.montar('corta', spec)
        self.assertEqual(code, 1)
        self.assertIn('se acaba antes', result['error'])
        self.assertIn('¿Qué canción?', result['error'])


class RotulosALaVez(unittest.TestCase):
    """Vídeo 379 de GrummelBall (11/12/2026): el dueño fijó la frase de la pareja y «Ich:» en el segundo 0. El primero
    acababa donde empezaba el segundo (duración 0) y desaparecía; ahora se ven los dos, uno debajo de otro."""

    def test_dos_rotulos_en_el_mismo_segundo_se_ven_los_dos(self):
        import montador as m
        texts = [dict(role='main', text='„Schatz, kauf dem Hund nicht so\'n Mist!“ 🙄', fijo=True, start=0.0, plano=1),
                 dict(role='extra', text='Ich:', fijo=True, start=0.0, plano=1),
                 dict(role='cta', text='Kommentiere „GrummelBall“!', fijo=True, start=4.04)]
        out = m.text_timing(texts, [2.88, 4.04, 5.54], 10.0, m.P if hasattr(m, 'P') else {'cta_min_s': 1.0}, escenas=[0.0, 2.88, 4.04, 5.54])
        por_texto = {c['text']: c for c in out}
        self.assertIn('„Schatz, kauf dem Hund nicht so\'n Mist!“ 🙄', por_texto)
        self.assertEqual((por_texto['„Schatz, kauf dem Hund nicht so\'n Mist!“ 🙄']['start'], por_texto['„Schatz, kauf dem Hund nicht so\'n Mist!“ 🙄']['end']), (0.0, 4.04))
        self.assertEqual((por_texto['Ich:']['start'], por_texto['Ich:']['end'], por_texto['Ich:']['pila']), (0.0, 4.04, 1))
        self.assertEqual(por_texto['Kommentiere „GrummelBall“!']['start'], 4.04)

    @unittest.skipUnless(HAS_PIL, 'falta Pillow')
    def test_el_segundo_va_debajo_del_primero(self):
        import montador as m
        from PIL import Image, ImageDraw
        with tempfile.TemporaryDirectory() as d:
            cues = []
            for i, pila in enumerate((0, 1)):
                im = Image.new('RGBA', (886, 318), (0, 0, 0, 0))
                ImageDraw.Draw(im).rectangle((100, 100, 700, 200), fill='white')
                path = str(Path(d) / f'c{i}.png')
                im.save(path)
                cues.append(dict(png=path, start=0.0, end=4.0, pila=pila))
            m.apilar_rotulos(cues)
            arriba = Image.open(cues[0]['png']).getbbox()
            abajo = Image.open(cues[1]['png']).getbbox()
            self.assertGreater(abajo[1], arriba[3])


if __name__ == '__main__':
    unittest.main(verbosity=1)
