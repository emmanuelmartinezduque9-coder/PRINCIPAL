#!/usr/bin/env python3
"""Pruebas de montar_auto.py: el plan que sale de cada ficha, las pistas de una referencia de edición y un
montaje de verdad con clips y canción diminutos hechos con ffmpeg (se salta si faltan ffmpeg, numpy, Pillow o
una fuente TTF). Sin red. Se lanza con `python3 -I montador/test_montar_auto.py` (también desde vitest,
tests/montar-auto.test.ts)."""
import importlib.util
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

HAS_NUMPY = importlib.util.find_spec('numpy') is not None
HAS_PIL = importlib.util.find_spec('PIL') is not None
FFMPEG = shutil.which('ffmpeg') and shutil.which('ffprobe')
FONTS = [p for p in ('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', '/System/Library/Fonts/Supplemental/Arial.ttf',
                     '/Library/Fonts/Arial.ttf') if Path(p).is_file()]

import montar_auto as ma  # noqa: E402

FPS = ma.FPS


class Historia(unittest.TestCase):
    def test_montaje_por_planos(self):
        spec = dict(kind='desde_cero', nativeAudio=True, dialogueRequired=[],
                    historia=dict(golpeS=3, tramos=[dict(desdeS=i, hastaS=i+1, voz=False) for i in range(6)]),
                    texts=dict(main='Inicio', cta='Ahora'),
                    edicionReferencia=dict(duracion_s=12, rotulos=[
                        dict(texto='Uno', desde_s=0), dict(texto='Dos', desde_s=4),
                        dict(texto='Ya', desde_s=11, cta=True)]))
        for drop in [2000, 9000]:
            spec['song'] = dict(path='tema', dropMs=drop)
            plan, _ = ma.construir_plan(spec, [('clip', 'empalme')], '.', 'fuente')
            audio = plan['audio']
            self.assertEqual(audio['product_shown']['t'], 3)
            self.assertEqual(audio['drop'] - 3 + audio['song_shift_s'], max(0, drop / 1000 - 3))
            self.assertFalse(audio.get('alinear_beats'))
            self.assertEqual(audio['mezcla_clips'], dict(cancion=1, clips=.35, limite=.95))
            self.assertTrue(plan['planos_por_tramo'])
            self.assertEqual([t['out_frame'] for t in plan['clips']], [i * FPS for i in range(1, 7)])
            self.assertEqual([(r['text'], r['start'], r['end']) for r in plan['texts']],
                             [('Uno', 0, 2), ('Dos', 2, 4), ('Ya', 4, 6)])



def shot(start, end, texts=()):
    return dict(start=start, end=end, layers=[dict(kind='title', texts=list(texts))] if texts else [])


def breakdown(durations, texts_from=None, bpm=114.8):
    shots, t = [], 0.0
    for i, d in enumerate(durations):
        shots.append(shot(round(t, 3), round(t + d, 3), ['Kommentiere!'] if texts_from is not None and i >= texts_from else ['Hook']))
        t += d
    return dict(shots=shots, audio=dict(music=dict(tempo_bpm=bpm)))


SPEC = dict(version=1, videoId=12, title='Vídeo 12', kind='solo_gancho', product=dict(name='EisWerk', language='de'),
            hookMs=4000, texts=dict(main='EISWERK 😍', cta='Kommentiere „EisWerk“, wenn du auch eine willst! 🤩'),
            song=dict(path='/tmp/c.mp3', dropMs=9320, startMs=1500), editReferenceUrl=None)


class ComprobacionAdaptacion(unittest.TestCase):
    def test_sin_informe_no_fabrica_ok_para_replica(self):
        with tempfile.TemporaryDirectory() as work:
            self.assertFalse(ma.resumen(work, copia=True)['ok'])

    def test_informe_negativo_se_conserva(self):
        with tempfile.TemporaryDirectory() as work:
            folder = Path(work) / 'revision'
            folder.mkdir()
            (folder / 'salida - autocomprobacion.json').write_text(json.dumps(dict(ok=False, avisos=['Falta el revelado'])))
            self.assertFalse(ma.resumen(work, copia=True)['ok'])

    def test_replica_comprueba_fotogramas_y_duracion_del_render(self):
        segs = [dict(section='hook', out_first=0, out_end=24)]
        with patch.object(ma.m, 'probe', return_value=dict(streams=[dict(codec_type='video', nb_read_frames='23', duration='1.0')])):
            self.assertFalse(ma.m.self_check_replica('render.mp4', segs, [], 24)['ok'])
        with patch.object(ma.m, 'probe', return_value=dict(streams=[dict(codec_type='video', nb_read_frames='24', duration='1.0')])):
            check = ma.m.self_check_replica('render.mp4', segs, [], 24)
            self.assertTrue(check['ok'])
            self.assertEqual(len(check['planos']), 1)


class Pistas(unittest.TestCase):
    def test_cortes_ritmo_gancho_y_cta_en_el_ultimo_corte(self):
        p = ma.pistas_referencia(breakdown([3.2, 1.0, 0.8, 1.2, 1.0, 2.4], texts_from=5))
        self.assertEqual(p['planos'], 6)
        self.assertEqual(p['cortes_s'], [3.2, 4.2, 5.0, 6.2, 7.2])
        self.assertEqual(p['gancho_s'], 3.2)
        self.assertEqual(p['bpm'], 114.8)
        lo, tgt, hi = p['ritmo']['body']
        self.assertTrue(lo <= tgt <= hi)
        self.assertAlmostEqual(tgt, 1.0)
        self.assertEqual(p['ritmo']['final'][1], 2.4)
        self.assertEqual(p['cta'], 'ultimo')

    def test_cta_en_el_penultimo_y_pocos_planos(self):
        self.assertEqual(ma.pistas_referencia(breakdown([3.0, 1.0, 1.0, 1.0, 1.3, 1.2], texts_from=4))['cta'], 'penultimo')
        self.assertIsNone(ma.pistas_referencia(breakdown([3.0, 2.0])))
        self.assertIsNone(ma.pistas_referencia({}))
        # Planos rotos (sin tiempos o al revés) no cuentan.
        bad = dict(shots=[dict(start=0, end=1), dict(start='x', end=2), dict(start=3, end=2), dict(start=1, end=2), dict(start=2, end=3)])
        self.assertEqual(ma.pistas_referencia(bad)['planos'], 3)

    def test_valores_raros_se_acotan(self):
        p = ma.pistas_referencia(breakdown([0.5, 0.1, 0.1, 0.1, 9.0]))
        self.assertIsNone(p['gancho_s'])
        self.assertEqual(p['ritmo']['body'][0], 0.4)
        self.assertLessEqual(p['ritmo']['final'][2], 4.0)


class RotulosDelDueno(unittest.TestCase):
    """Vídeo 172: con gancho + cuerpo, los rótulos que fijó el dueño van todos y cada uno en su plano o su segundo."""
    FIJOS = [dict(desde_s=0, texto='EisWerk X Action|😱🖤', cta=False, plano=None),
             dict(desde_s=4, texto='War nur ein Scherz – wir verkaufen sie selbst! 😂', cta=False, plano=-4),
             dict(desde_s=7.5, texto='Kommentiere „EisWerk“, wenn du auch eine willst! 🍦', cta=True, plano=-3)]

    def test_gancho_y_cuerpo_lleva_todos_los_rotulos_fijados(self):
        spec = dict(SPEC, rotulosFijos=self.FIJOS)
        plan, _ = ma.construir_plan(spec, [('hook', '/w/0.mp4'), ('body', '/w/1.mp4')], '/w', '/f.ttf', gancho=(0, 120))
        self.assertEqual([(t['role'], t['fijo'], t['plano']) for t in plan['texts']],
                         [('main', True, None), ('extra', True, -4), ('cta', True, -3)])
        self.assertEqual(plan['texts'][1]['text'], 'War nur ein Scherz – wir verkaufen sie selbst! 😂')

    def test_un_rotulo_guardado_dos_veces_seguidas_se_pinta_una_sola_vez(self):
        # EisWerk vídeo 134: «Vs...» salía doble de 3,75 a 10,96 s.
        fijos = [dict(desde_s=0, texto='Eis im Jahr 1996 🤮', cta=False, plano=1), dict(desde_s=3.75, texto='Vs...', cta=False, plano=2),
                 dict(desde_s=3.75, texto='Vs… ', cta=False, plano=2), dict(desde_s=10.96, texto='Eis im Jahr 2026 🤩', cta=False, plano=7),
                 dict(desde_s=12.63, texto='Kommentiere', cta=True, plano=-1)]
        self.assertEqual([r['text'] for r in ma.rotulos_fijos(dict(SPEC, rotulosFijos=fijos))],
                         ['Eis im Jahr 1996 🤮', 'Vs...', 'Eis im Jahr 2026 🤩', 'Kommentiere'])
        # El mismo texto como rótulo y como llamada a la acción sí son dos (HaarZauber vídeo 85).
        dos = [dict(desde_s=0, texto='busy mom', cta=False), dict(desde_s=10, texto='busy mom', cta=True)]
        self.assertEqual(len(ma.rotulos_fijos(dict(SPEC, rotulosFijos=dos))), 2)

    def test_cada_rotulo_en_su_plano_real_y_el_cta_no_va_al_ultimo_corte(self):
        texts = [dict(role='main', text='a', fijo=True, start=0, plano=None), dict(role='extra', text='b', fijo=True, start=4, plano=-4),
                 dict(role='cta', text='c', fijo=True, start=7.5, plano=-3)]
        # Con otra canción los cortes se mueven: el plano −3 sigue siendo el antepenúltimo.
        cues = ma.m.text_timing(texts, [4.0, 7.9, 9.6, 11.3], 14.04, ma.m.PATRON, [0.0, 4.0, 7.9, 9.6, 11.3])
        self.assertEqual([(c['text'], c['start'], c['end']) for c in cues], [('a', 0.0, 4.0), ('b', 4.0, 7.9), ('c', 7.9, 14.04)])

    def test_un_plano_que_el_montaje_no_tiene_usa_su_segundo_y_no_se_pierde_ningun_rotulo(self):
        # Revisión de Codex: el montaje nuevo sale con 2 planos y los rótulos piden −4 y −3.
        texts = [dict(role='main', text='a', fijo=True, start=0, plano=None), dict(role='extra', text='b', fijo=True, start=7.2, plano=-4),
                 dict(role='cta', text='c', fijo=True, start=8.5, plano=-3)]
        cues = ma.m.text_timing(texts, [4.0], 14.0, ma.m.PATRON, [0.0, 4.0])
        self.assertEqual([(c['text'], c['start']) for c in cues], [('a', 0.0), ('b', 7.2), ('c', 8.5)])

    def test_por_segundo_si_no_hay_plano(self):
        texts = [dict(role='main', text='a', fijo=True, start=0, plano=None), dict(role='cta', text='c', fijo=True, start=10.2, plano=None)]
        cues = ma.m.text_timing(texts, [4.0], 14.0, ma.m.PATRON, [0.0, 4.0])
        self.assertEqual([(c['text'], c['start'], c['end']) for c in cues], [('a', 0.0, 10.2), ('c', 10.2, 14.0)])

    def test_sin_rotulos_fijados_todo_sigue_como_antes(self):
        plan, _ = ma.construir_plan(SPEC, [('hook', '/w/0.mp4'), ('body', '/w/1.mp4')], '/w', '/f.ttf', gancho=(0, 120))
        self.assertEqual([t['role'] for t in plan['texts']], ['main', 'cta'])
        self.assertNotIn('fijo', plan['texts'][0])


class Plan(unittest.TestCase):
    def test_cancion_elegida_manda_en_todos_los_tipos_aunque_la_referencia_tenga_audio(self):
        for kind in ('replicar', 'solo_gancho', 'adaptacion_concepto', 'desde_cero'):
            with self.subTest(kind=kind):
                spec = dict(SPEC, kind=kind, song=dict(path='/elegida.mp3', dropMs=2000, startMs=1000),
                            referenceAudio=dict(path='/referencia.m4a'))
                clips = [('hook', '/w/0.mp4'), ('body', '/w/1.mp4')] if kind == 'solo_gancho' else [('clip', '/w/0.mp4')]
                plan, _ = ma.construir_plan(spec, clips, '/w', '/f.ttf', gancho=(0, 96), con_audio=True)
                self.assertEqual(plan['audio']['mode'], 'cancion')
                self.assertEqual(plan['audio']['song'], '/elegida.mp3')


    def test_adaptacion_con_cuerpos_conserva_apertura_y_cta_final(self):
        clips = [('hook', '/w/0.mp4'), ('body', '/w/1.mp4'), ('body', '/w/2.mp4')]
        spec = dict(SPEC, kind='adaptacion_concepto', hookMs=12000)
        plan, _ = ma.construir_plan(spec, clips, '/w', '/f.ttf', gancho=(0, 288))
        original, _ = ma.construir_plan(SPEC, clips, '/w', '/f.ttf', gancho=(0, 288))
        self.assertEqual(plan['clips'], original['clips'])
        self.assertEqual(plan['texts'], original['texts'])
        self.assertEqual(plan['clips'][0]['out_frame'], 288)

    def test_gancho_y_cuerpos_en_orden_con_el_drop_al_empezar_el_cuerpo(self):
        clips = [('hook', '/w/0.mp4'), ('body', '/w/1.mp4'), ('body', '/w/2.mp4')]
        plan, avisos = ma.construir_plan(SPEC, clips, '/w', '/f.ttf', gancho=(3, 99))
        self.assertEqual(plan['tipo'], 'gancho+cuerpo')
        self.assertEqual(plan['clips'], [dict(role='hook', path='/w/0.mp4', in_frame=3, out_frame=99),
                                         dict(role='body', auto=True, path='/w/1.mp4'),
                                         dict(role='body', auto=True, path='/w/2.mp4')])
        self.assertEqual(plan['audio']['mode'], 'cancion')
        self.assertEqual(plan['audio']['drop'], 9.32)
        self.assertEqual(plan['audio']['product_shown'], {})
        self.assertEqual([t['role'] for t in plan['texts']], ['main', 'cta'])
        self.assertEqual(plan['texts'][1]['text'], SPEC['texts']['cta'])
        self.assertEqual(plan['output'], '/w/salida.mp4')
        self.assertFalse(plan['zoom']['enabled'])
        self.assertEqual(avisos, [])

    def test_replica_con_cancion_drop_en_el_segundo_plano_y_sin_drop_desde_el_inicio(self):
        spec = dict(SPEC, kind='replicar', hookMs=None)
        plan, _ = ma.construir_plan(spec, [('clip', '/w/0.mp4')], '/w', '/f.ttf')
        self.assertEqual(plan['tipo'], 'replica')
        self.assertEqual(plan['clips'], [dict(role='replica', auto=True, path='/w/0.mp4')])
        self.assertEqual(plan['audio']['product_shown'], {'plano': 1})
        nodrop = dict(spec, song=dict(path='/c.mp3', dropMs=None, startMs=1500))
        plan, avisos = ma.construir_plan(nodrop, [('clip', '/w/0.mp4')], '/w', '/f.ttf')
        self.assertEqual((plan['audio']['drop'], plan['audio']['product_shown']), (1.5, {'t': 0.0}))
        self.assertTrue(avisos)

    def test_sin_cancion_audio_del_clip_o_silencio(self):
        spec = dict(SPEC, kind='replicar', song=None)
        plan, avisos = ma.construir_plan(spec, [('clip', '/w/0.mp4')], '/w', '/f.ttf', con_audio=True)
        self.assertEqual((plan['audio'], avisos), (dict(mode='original'), []))
        plan, avisos = ma.construir_plan(spec, [('clip', '/w/0.mp4')], '/w', '/f.ttf', con_audio=False)
        self.assertEqual(plan['audio'], dict(mode='silencio'))
        self.assertEqual(avisos, [ma.SIN_AUDIO])
        # Gancho sin cuerpos: se monta como una réplica.
        plan, _ = ma.construir_plan(dict(SPEC), [('hook', '/w/0.mp4')], '/w', '/f.ttf')
        self.assertEqual(plan['clips'][0]['role'], 'replica')

    def test_audio_original_es_el_de_la_referencia_desde_0(self):
        # Sin canción y con el audio de la referencia: suena desde 0, en réplica y en gancho + cuerpos.
        spec = dict(SPEC, kind='replicar', song=None, referenceAudio=dict(path='/w/ref.m4a'))
        for clips in ([('clip', '/w/0.mp4')], [('hook', '/w/0.mp4'), ('body', '/w/1.mp4')]):
            plan, avisos = ma.construir_plan(spec, clips, '/w', '/f.ttf', gancho=(0, 48), con_audio=True)
            self.assertEqual(plan['audio'], dict(mode='externo', path='/w/ref.m4a', offset=0, nota=ma.NOTA_REFERENCIA))
            self.assertEqual(avisos, [])
        # Con canción, manda la canción.
        plan, _ = ma.construir_plan(dict(SPEC, referenceAudio=dict(path='/w/ref.m4a')), [('clip', '/w/0.mp4')], '/w', '/f.ttf')
        self.assertEqual(plan['audio']['mode'], 'cancion')

    def test_las_pistas_de_la_referencia_entran_en_el_ritmo(self):
        pistas = ma.pistas_referencia(breakdown([3.0, 1.0, 1.0, 1.0, 1.3, 1.2], texts_from=4))
        plan, _ = ma.construir_plan(SPEC, [('hook', '/0'), ('body', '/1')], '/w', '/f.ttf', gancho=(0, 96), pistas=pistas)
        self.assertEqual(plan['ritmo']['body'], pistas['ritmo']['body'])
        self.assertEqual(plan['ritmo']['final'], pistas['ritmo']['final'])
        self.assertGreater(plan['ritmo']['cta_min_s'], pistas['ritmo']['final'][2])
        self.assertIn('Referencia de edición', ' '.join(plan['notas']))

    def test_rango_del_gancho(self):
        an = dict(tramos=[dict(usable=[2, 50]), dict(usable=[60, 140])])
        self.assertEqual(ma.rango_gancho(an, 4.0, 150), (2, 98))
        # El objetivo cae entre dos tramos (un corte o una cola): sale al final del anterior.
        self.assertEqual(ma.rango_gancho(an, 2.2, 150), (2, 50))
        # Nunca más de 6 s.
        self.assertEqual(ma.rango_gancho(dict(tramos=[dict(usable=[0, 300])]), 9.0, 300), (0, 144))
        # Sin tramos usables: el clip desde el principio.
        self.assertEqual(ma.rango_gancho(dict(tramos=[]), 3.0, 100), (0, 72))

    def test_motivo_corto(self):
        self.assertEqual(ma.motivo('La canción se acaba antes que el vídeo con este desfase'), 'La canción se acaba antes que el vídeo con este desfase')
        self.assertEqual(ma.motivo('ERROR en ffmpeg:\n...\nInvalid data found'), 'ERROR en ffmpeg: Invalid data found')
        self.assertEqual(len(ma.motivo('x' * 1000)), 400)


@unittest.skipUnless(HAS_PIL, 'sin Pillow')
class RotulosFijos(unittest.TestCase):
    def test_ambos_motores_particionan_y_conservan_cta(self):
        font = ma.m.FONT
        if not Path(font).is_file():
            self.skipTest('sin fuente real')
        text = ('Mein Mann hat gesagt, ich soll nicht so viel für Weihnachten ausgeben. '
                'Also habe ich ihm das hier gekauft und jetzt will er es selbst behalten 😂🎄 ')*2
        for render in (ma.rotulos_06b, ma.rotulos_pillow, ma.m.render_texts):
            with self.subTest(render=render.__name__), tempfile.TemporaryDirectory() as tmp:
                try:
                    cues = render([dict(start=1., end=9., text=text, role='cta'),
                                   dict(start=9., end=11., text='Wow 😍')], 11., Path(tmp), font)
                except ImportError as error:
                    self.skipTest(str(error))
                self.assertGreater(len(cues), 2)
                self.assertEqual({c['font_size_px'] for c in cues}, {74})
                self.assertEqual(cues[0]['start'], 1.)
                self.assertEqual(cues[-1]['end'], 11.)
                self.assertTrue(all(c['role']=='cta' for c in cues[:-1]))
                for a, b in zip(cues, cues[1:]):
                    self.assertEqual(a['end'], b['start'])
                for c in cues:
                    self.assertLessEqual(len(c['lines']), 3)
                    self.assertTrue(Path(c['png']).is_file())


def ffmpeg(*args):
    subprocess.run(['ffmpeg', '-v', 'error', '-y', *args], check=True)


EDICION = dict(duracion_s=8.0, cortes_s=[0.5, 4.0],
               rotulos=[dict(desde_s=0.0, texto='Setz das auf meine|Wunschliste 🍦🎄', cta=False),
                        dict(desde_s=6.0, texto='Kommentiere „EisWerk“, wenn du|auch eins willst! 💕', cta=True)])


class EdicionDeLaReferencia(unittest.TestCase):
    """Sin referencia de edición, la réplica se edita como su referencia (Codex, `render-local.py`)."""

    def setUp(self):
        self._frames, self._cuts = ma.m.video_frames, ma.m.scene_cuts
        ma.m.video_frames = lambda path: 240  # el clip dura 10 s a 24 fps
        ma.m.scene_cuts = lambda path, threshold: [3.0, 6.0]  # y tiene 3 planos, como la referencia

    def tearDown(self):
        ma.m.video_frames, ma.m.scene_cuts = self._frames, self._cuts

    def test_motion_completo_con_edicion_mas_corta(self):
        ma.m.video_frames = lambda path: round(15.8 * ma.FPS)
        spec = dict(SPEC, kind='replicar', fullMotionMs=15800, hookMs=13200, song=None,
                    referenceAudio=dict(path='/original.m4a'), edicionReferencia=dict(EDICION, duracion_s=13.2))
        plan, _ = ma.construir_plan(spec, [('clip', '/w/0.mp4')], '/w', '/f.ttf')
        clip, = plan['clips']
        self.assertEqual((clip['in_frame'], clip['speed'], plan['audio']['offset']), (0, 1, 0))
        self.assertAlmostEqual(clip['out_frame'] / ma.FPS, 15.8, delta=1/ma.FPS)
        self.assertEqual(plan['texts'][-1]['start'], 6)
        self.assertEqual(plan['texts'][-1]['end'], round(clip['out_frame'] / ma.FPS, 4))

    def test_audio_nativo_con_y_sin_cancion(self):
        spec = dict(SPEC, kind='replicar', nativeAudio=True, preserveClipAudio=True)
        plan, _ = ma.construir_plan(spec, [('clip', '/w/0.mp4')], '/w', '/f.ttf')
        self.assertTrue(plan['clips'][0]['voz'])
        self.assertLess(plan['audio']['mezcla_clips']['cancion'], plan['audio']['mezcla_clips']['clips'])
        plan, _ = ma.construir_plan(dict(spec, song=None), [('clip', '/w/0.mp4')], '/w', '/f.ttf')
        self.assertEqual(plan['audio']['mode'], 'nativo')

    def test_cancion_sin_dialogo_pedido_no_mete_la_voz_de_wan(self):
        # Vídeos 22 y 8 de TaschenKniff (14/12/2026): Wan se inventó voces en un vídeo con canción.
        spec = dict(SPEC, kind='replicar', nativeAudio=True, preserveClipAudio=True, dialogueRequired=[])
        plan, _ = ma.construir_plan(spec, [('clip', '/w/0.mp4')], '/w', '/f.ttf')
        self.assertEqual(plan['audio']['mode'], 'cancion')
        self.assertNotIn('mezcla_clips', plan['audio'])
        self.assertFalse(plan['clips'][0].get('voz'))
        con_dialogo = dict(spec, dialogueRequired=[dict(text='Drei, zwei, eins')])
        plan, _ = ma.construir_plan(con_dialogo, [('clip', '/w/0.mp4')], '/w', '/f.ttf')
        self.assertTrue(plan['clips'][0]['voz'])

    def test_rotulos_en_el_punto_proporcional_del_clip(self):
        rot = ma.rotulos_replica(EDICION, 240)
        # 6 s de 8 en la referencia → 180 de 240 fotogramas = 7,5 s en el clip.
        self.assertEqual([(r['role'], r['start'], r['end']) for r in rot], [('main', 0.0, 7.5), ('cta', 7.5, 10.0)])
        self.assertIsNone(rot[0]['lines'])
        self.assertIn('|', rot[0]['text'])
        self.assertEqual(rot[1]['text'], EDICION['rotulos'][1]['texto'])
        self.assertEqual(ma.rotulos_replica(dict(EDICION, rotulos=[]), 240), [])

    def test_replica_con_los_planos_la_duracion_los_rotulos_y_el_drop_de_la_referencia(self):
        spec = dict(SPEC, kind='replicar', hookMs=None, edicionReferencia=EDICION)
        plan, _ = ma.construir_plan(spec, [('clip', '/w/0.mp4')], '/w', '/f.ttf')
        # Plano a plano: 0,5 / 3,5 / 4,0 s de la referencia, cada uno desde el principio de su plano del clip (el 2º
        # plano del clip dura 3 s, menos que los 3,5 de la referencia: entero, nunca ralentizado).
        self.assertEqual([(c['in_frame'], c['out_frame']) for c in plan['clips']], [(0, 12), (72, 144), (144, 240)])
        self.assertFalse(any(c.get('auto') for c in plan['clips']))
        # El CTA 2 s después de empezar el último plano, como en la referencia; el drop en su primer cambio de plano.
        self.assertEqual([(t['role'], t['start'], t['end']) for t in plan['texts']], [('main', 0.0, 5.5), ('cta', 5.5, 7.5)])
        self.assertEqual(plan['audio']['product_shown'], {'t': 0.5})

    def test_con_otros_planos_se_recorta_en_proporcion_y_los_cambios_van_al_corte(self):
        ma.m.scene_cuts = lambda path, threshold: [4.0]  # 2 planos frente a 3
        plan, _ = ma.construir_plan(dict(SPEC, kind='replicar', hookMs=None, edicionReferencia=EDICION), [('clip', '/w/0.mp4')], '/w', '/f.ttf')
        self.assertEqual([(c['in_frame'], c['out_frame']) for c in plan['clips']], [(0, 77), (96, 211)])  # 192 = 8 s
        self.assertEqual(plan['texts'][1]['start'], 6.0)  # 6 s de 8 → 144 de 192, sin corte a menos de 0,4 s
        self.assertEqual(plan['audio']['product_shown'], {'t': round(77 / 24, 4)})  # el primer corte del montaje

    def test_mismos_planos_pero_mucho_mas_cortos_se_recorta_en_proporcion_y_dura_como_la_referencia(self):
        # Vídeo 50 (lote 10): el 2º plano del clip dura mucho menos que el de la referencia; plano a plano daba 8,75 s de 14,5.
        ma.m.scene_cuts = lambda path, threshold: [1.0, 2.0]  # 3 planos: 1 s, 1 s y 8 s frente a 0,5 / 3,5 / 4 s
        plan, _ = ma.construir_plan(dict(SPEC, kind='replicar', hookMs=None, edicionReferencia=EDICION), [('clip', '/w/0.mp4')], '/w', '/f.ttf')
        total = sum(c['out_frame'] - c['in_frame'] for c in plan['clips'])
        self.assertGreaterEqual(total, 0.9 * 192)
        self.assertEqual([(c['in_frame'], c['out_frame']) for c in plan['clips']], [(0, 19), (24, 43), (48, 202)])

    def test_un_clip_que_no_es_mas_largo_va_entero_con_los_rotulos_proporcionales(self):
        ma.m.video_frames = lambda path: 180  # 7,5 s, menos que los 8 de la referencia
        plan, _ = ma.construir_plan(dict(SPEC, kind='replicar', hookMs=None, edicionReferencia=EDICION), [('clip', '/w/0.mp4')], '/w', '/f.ttf')
        self.assertEqual([(c['in_frame'], c['out_frame']) for c in plan['clips']], [(0, 180)])
        self.assertEqual(plan['texts'][1]['start'], round(135 / 24, 4))

    def test_sin_rotulos_en_la_referencia_el_patron_de_siempre(self):
        plan, _ = ma.construir_plan(dict(SPEC, kind='replicar', hookMs=None, edicionReferencia=dict(EDICION, rotulos=[])),
                                    [('clip', '/w/0.mp4')], '/w', '/f.ttf')
        self.assertTrue(plan['clips'][0]['auto'])
        self.assertEqual(plan['texts'][0]['text'], 'EISWERK 😍')

    def test_gancho_y_cuerpos_con_los_textos_de_la_referencia_y_el_cta_al_final(self):
        plan, _ = ma.construir_plan(dict(SPEC, edicionReferencia=EDICION), [('hook', '/0'), ('body', '/1')], '/w', '/f.ttf', gancho=(0, 96))
        self.assertTrue(all(c.get('auto') for c in plan['clips'][1:]))
        self.assertEqual([(t['role'], t['text']) for t in plan['texts']],
                         [('main', EDICION['rotulos'][0]['texto']), ('cta', EDICION['rotulos'][1]['texto'])])


@unittest.skipUnless(FFMPEG and HAS_NUMPY and HAS_PIL and FONTS, 'faltan ffmpeg, numpy, Pillow o una fuente TTF')
class MontajeDeVerdad(unittest.TestCase):
    """Clips y canción diminutos: el montador entero (análisis, plan, render, autocomprobación) y su resultado."""

    @classmethod
    def setUpClass(cls):
        cls.tmp = Path(tempfile.mkdtemp(prefix='prueba-montar-auto-'))
        os.environ['MONTADOR_CACHE'] = str(cls.tmp / 'cache')
        src = cls.tmp / 'fuente'
        src.mkdir()
        cls.hook = src / 'gancho.mp4'
        cls.body = src / 'cuerpo.mp4'
        cls.song = src / 'cancion.mp3'
        # 30 fps y 270×480: montar_auto los pasa a 24 fps y 1080×1920.
        ffmpeg('-f', 'lavfi', '-i', 'testsrc2=s=270x480:r=30:d=4.5', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', str(cls.hook))
        ffmpeg('-f', 'lavfi', '-i', 'mandelbrot=s=270x480:r=30', '-t', '4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', str(cls.body))
        ffmpeg('-f', 'lavfi', '-i', 'anoisesrc=d=30:c=pink:a=0.3', '-c:a', 'libmp3lame', '-b:a', '64k', str(cls.song))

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

    def probe(self, path):
        out = subprocess.run(['ffprobe', '-v', 'error', '-show_streams', '-show_format', '-of', 'json', str(path)],
                             capture_output=True, text=True, check=True).stdout
        return json.loads(out)

    def test_gancho_y_cuerpo_con_tramo_fijo_no_rompe_los_rotulos(self):
        # Ningún clip «auto» (gancho fijo + cuerpo con tramo): antes rompía con KeyError 'start' (KreuzKapuze 14 y 16).
        spec = dict(SPEC, hookMs=3000, clips=[dict(role='hook', path=str(self.hook)), dict(role='body', path=str(self.body), trim=dict(fromS=1, toS=3.5))],
                    song=dict(path=str(self.song), dropMs=8000, startMs=0, durationMs=30000))
        code, result, work = self.montar('tramo-fijo', spec)
        self.assertEqual(code, 0, result)
        self.assertTrue(result['ok'])

    def test_gancho_y_cuerpo_con_cancion(self):
        spec = dict(SPEC, hookMs=3000, clips=[dict(role='hook', path=str(self.hook)), dict(role='body', path=str(self.body))],
                    song=dict(path=str(self.song), dropMs=8000, startMs=0, durationMs=30000), avisos=['aviso del agente'])
        code, result, work = self.montar('gancho', spec)
        self.assertEqual(code, 0, result)
        self.assertTrue(result['ok'])
        self.assertEqual(result['salida'], 'salida.mp4')
        self.assertIn('aviso del agente', result['avisos'])
        info = self.probe(work / 'salida.mp4')
        video = next(s for s in info['streams'] if s['codec_type'] == 'video')
        self.assertEqual((video['width'], video['height']), (1080, 1920))
        self.assertTrue(any(s['codec_type'] == 'audio' for s in info['streams']))
        self.assertGreater(result['duracion_s'], 3.0)
        chk = result['autocomprobacion']
        self.assertGreaterEqual(chk['planos'], 2)
        self.assertRegex(chk['cortesEnBeat'], r'^\d+/\d+$')
        plan = json.loads((work / 'plan.json').read_text())
        self.assertLessEqual(plan['clips'][0]['out_frame'] - plan['clips'][0]['in_frame'], 3 * FPS)
        # La caché del análisis va a MONTADOR_CACHE, no junto al montador.
        self.assertTrue((self.tmp / 'cache' / 'analisis_clips').is_dir())

    def test_render_audio_nativo(self):
        clip = self.tmp / 'nativo.mp4'
        ffmpeg('-i', str(self.body), '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4',
               '-c:v', 'copy', '-c:a', 'aac', str(clip))
        spec = dict(SPEC, kind='replicar', hookMs=None, nativeAudio=True, preserveClipAudio=True,
                    song=None, clips=[dict(role='clip', path=str(clip))], edicionReferencia=EDICION)
        code, result, work = self.montar('nativo', spec)
        self.assertEqual(code, 0, result)
        self.assertTrue(any(s['codec_type'] == 'audio' for s in self.probe(work / 'salida.mp4')['streams']))
        spec['song'] = dict(path=str(self.song), dropMs=6000, startMs=0, durationMs=30000)
        code, result, work = self.montar('nativo-cancion', spec)
        self.assertEqual(code, 0, result)
        applied = json.loads((work / 'revision' / 'salida - plan-aplicado.json').read_text())
        self.assertFalse(applied['audio']['ducking'])
        self.assertEqual(applied['audio']['tramos_con_voz'], 1)

    def test_replica_sin_cancion_ni_audio_queda_en_silencio(self):
        spec = dict(SPEC, kind='replicar', hookMs=None, song=None, clips=[dict(role='clip', path=str(self.body))])
        code, result, work = self.montar('replica', spec)
        self.assertEqual(code, 0, result)
        self.assertIn(ma.SIN_AUDIO, result['avisos'])
        self.assertTrue(any(s['codec_type'] == 'audio' for s in self.probe(work / 'salida.mp4')['streams']))

    def test_replica_con_el_audio_de_la_referencia(self):
        ref_audio = self.tmp / 'referencia.m4a'
        ffmpeg('-f', 'lavfi', '-i', 'sine=frequency=330:duration=10', '-c:a', 'aac', str(ref_audio))
        spec = dict(SPEC, kind='replicar', hookMs=None, song=None, clips=[dict(role='clip', path=str(self.body))],
                    referenceAudio=dict(path=str(ref_audio)))
        code, result, work = self.montar('replica-audio-referencia', spec)
        self.assertEqual(code, 0, result)
        self.assertNotIn(ma.SIN_AUDIO, result['avisos'])
        info = self.probe(work / 'salida.mp4')
        audio = next(s for s in info['streams'] if s['codec_type'] == 'audio')
        # Recortado a lo que dura el montaje (la referencia dura más).
        self.assertLessEqual(float(audio['duration']), result['duracion_s'] + 0.1)
        applied = json.loads((work / 'revision' / 'salida - plan-aplicado.json').read_text())
        self.assertEqual((applied['audio']['mode'], applied['audio']['offset_s']), ('externo', 0.0))
        # Sin el archivo: el motivo.
        code, result, _ = self.montar('sin-audio', dict(spec, referenceAudio=dict(path=str(self.tmp / 'no.m4a'))))
        self.assertEqual((code, result), (1, dict(ok=False, error='Falta el audio de la referencia descargado')))

    def test_replica_con_cancion_y_referencia_el_drop_al_empezar_el_segundo_plano(self):
        ref = self.tmp / 'breakdown.json'
        ref.write_text(json.dumps(breakdown([2.0, 0.8, 0.8, 0.9, 1.0, 2.0], texts_from=5)))
        spec = dict(SPEC, kind='replicar', hookMs=None, clips=[dict(role='clip', path=str(self.hook))],
                    song=dict(path=str(self.song), dropMs=6000, startMs=0, durationMs=30000), referencia=dict(breakdown=str(ref)))
        code, result, work = self.montar('replica-cancion', spec)
        self.assertEqual(code, 0, result)
        self.assertEqual(result['pistas_referencia']['cta'], 'ultimo')
        plan = json.loads((work / 'plan.json').read_text())
        self.assertEqual(plan['audio']['product_shown'], {'plano': 1})
        self.assertEqual(plan['ritmo']['final'], result['pistas_referencia']['ritmo']['final'])
        applied = json.loads((work / 'revision' / 'salida - plan-aplicado.json').read_text())
        if len(applied['planos']) > 1:
            self.assertAlmostEqual(applied['audio']['product_shown_s'], applied['planos'][1]['start_s'], delta=0.001)
            self.assertAlmostEqual(applied['comprobaciones']['drop_time_in_output_s'], applied['planos'][1]['start_s'], delta=0.02)

    def test_replica_editada_como_su_referencia_va_entera(self):
        spec = dict(SPEC, kind='replicar', hookMs=None, song=None, clips=[dict(role='clip', path=str(self.body))],
                    edicionReferencia=EDICION)
        code, result, work = self.montar('replica-copia', spec)
        self.assertEqual(code, 0, result)
        self.assertAlmostEqual(result['duracion_s'], 4.0, delta=0.05)  # el clip entero (4 s)
        self.assertTrue(result['autocomprobacion']['ok'])
        applied = json.loads((work / 'revision' / 'salida - plan-aplicado.json').read_text())
        self.assertEqual([round(c['start'], 2) for c in applied['textos']['cues']], [0.0, 3.0])

    def test_cancion_personalizada_renderiza_letra_sin_mover_rotulos(self):
        spec = dict(SPEC, kind='replicar', hookMs=None,
                    product=dict(name='Suena', language='de', kind='cancion'),
                    song=dict(path=str(self.song), dropMs=9320, startMs=1500, durationMs=30000),
                    clips=[dict(role='clip', path=str(self.body))], edicionReferencia=EDICION,
                    lyrics=dict(sections=['[Verse]\nOma Hildegard'], words=[
                        dict(word='Oma', startMs=0, endMs=600), dict(word='Hildegard', startMs=600, endMs=1500)]))
        code, result, work = self.montar('cancion-personalizada', spec)
        self.assertEqual(code, 0, result)
        applied = json.loads((work / 'revision' / 'salida - plan-aplicado.json').read_text())
        self.assertEqual([round(c['start'], 2) for c in applied['textos']['cues']], [0, 3])
        self.assertEqual([c['start'] for c in applied['subtitulos']], [0, 0.6])
        self.assertAlmostEqual(applied['comprobaciones']['song_offset_measured_s'], 0, delta=0.02)

    def test_un_fallo_deja_el_motivo(self):
        spec = dict(SPEC, clips=[dict(role='hook', path=str(self.tmp / 'no-existe.mp4'))])
        code, result, _ = self.montar('roto', spec)
        self.assertEqual((code, result), (1, dict(ok=False, error='Falta un clip descargado')))
        short = dict(SPEC, kind='replicar', clips=[dict(role='clip', path=str(self.body))],
                     song=dict(path=str(self.song), dropMs=29900, startMs=0, durationMs=30000))
        code, result, _ = self.montar('corta', short)
        self.assertEqual(code, 1)
        self.assertIn('La canción se acaba antes que el vídeo', result['error'])



class CancionesPersonalizadas(unittest.TestCase):
    def letra(self):
        return dict(sections=['[Verse]\nOma Hildegard\nDu bist hier'], words=[
            dict(word='Oma', startMs=0, endMs=500), dict(word='Hildegard', startMs=500, endMs=1000),
            dict(word='Du', startMs=1200, endMs=1200), dict(word='bist', startMs=1400, endMs=1600),
            dict(word='hier', startMs=1600, endMs=2000)])

    def test_lineas_con_tiempos_palabras_y_duracion_cero(self):
        from rotulos_layout import lyric_lines
        lines = lyric_lines(self.letra(), 3)
        self.assertEqual([l['text'] for l in lines], ['Oma Hildegard', 'Du bist hier'])
        self.assertEqual([(l['start'], l['end']) for l in lines], [(0, 1), (1.2, 2)])
        self.assertEqual([l['whole_line'] for l in lines], [False, True])
        self.assertEqual(len(lyric_lines(self.letra(), 0.8)), 1)
        # Una letra que no casa con los tiempos no tumba el montaje: no se pinta.
        self.assertEqual(lyric_lines(dict(self.letra(), sections=['[Verse]\nOtra letra']), 3), [])

    def test_palabras_cambiadas_omitidas_o_cortadas_no_tumban_el_montaje(self):
        from rotulos_layout import lyric_lines
        letra = dict(sections=['[Verse]\nOma Hildegard bleib\nDu bist hier\n[Outro]\nDanke Oma'], words=[
            dict(word='Oma', startMs=0, endMs=500), dict(word='Hilde', startMs=500, endMs=700), dict(word='gard', startMs=700, endMs=900),
            dict(word='bleib', startMs=900, endMs=1100), dict(word='Du', startMs=1200, endMs=1300), dict(word='hier', startMs=1600, endMs=2000)])
        lines = lyric_lines(letra, 3)
        self.assertEqual([l['text'] for l in lines], ['Oma Hildegard bleib', 'Du bist hier'])
        self.assertEqual([(l['start'], l['end']) for l in lines], [(0, 1.1), (1.2, 2)])

    def test_estribillo_repetido_y_linea_entera_con_tiempos_cero(self):
        from rotulos_layout import lyric_lines
        result = lyric_lines(dict(sections=['[Chorus]\nOma, Hildegard!\n[Chorus]\nOma, Hildegard!'], words=[
            dict(word='Oma', startMs=0, endMs=0), dict(word='Hildegard', startMs=0, endMs=0),
            dict(word='Oma,', startMs=1000, endMs=1500), dict(word='Hildegard!', startMs=1500, endMs=2000)]), 3)
        self.assertEqual([(line['start'], line['end']) for line in result], [(0, 1), (1, 2)])
        self.assertTrue(result[0]['whole_line'])

    def test_cancion_desde_cero_aunque_biblioteca_tenga_drop_y_audio_original(self):
        spec = dict(SPEC, product=dict(name='Suena', language='de', kind='cancion'), lyrics=self.letra(),
                    referenceAudio=dict(path='/original.mp3'))
        plan, _ = ma.construir_plan(spec, [('clip', '/clip.mp4')], '/w', '/f.ttf')
        self.assertEqual(plan['audio']['product_shown'], {'t': 0.0})
        self.assertEqual(plan['audio']['drop'], 0)
        self.assertEqual(plan['subtitles'], self.letra())
        with self.assertRaisesRegex(ma.Fallo, 'Falta la canción personalizada'):
            ma.construir_plan(dict(spec, song=None), [('clip', '/clip.mp4')], '/w', '/f.ttf', con_audio=True)

    @unittest.skipUnless(HAS_PIL and FONTS, 'falta Pillow o fuente')
    def test_capa_amarilla_debajo_del_gancho_y_por_palabra(self):
        from rotulos_layout import render_lyrics
        from PIL import Image
        with tempfile.TemporaryDirectory() as work:
            cues = render_lyrics(self.letra(), 3, work, FONTS[0])
            self.assertEqual([(c['start'], c['end']) for c in cues], [(0, 0.5), (0.5, 1), (1.2, 2)])
            image = Image.open(cues[0]['png'])
            self.assertIsNone(image.crop((0, 0, 886, 318)).getbbox())
            self.assertGreater(image.getbbox()[1], 318)
            self.assertIn((255, 214, 0, 255), image.getdata())


class TramosCuerpo(unittest.TestCase):
    def test_tramo_fijo_y_otro_automatico(self):
        spec = dict(SPEC, clips=[dict(role='hook'), dict(role='body', trim=dict(fromS=7, toS=10)), dict(role='body')])
        with patch.object(ma.m, 'video_frames', return_value=240):
            plan, _ = ma.construir_plan(spec, [('hook', '/h'), ('body', '/a'), ('body', '/b')], '/w', '/f.ttf', gancho=(0, 96))
        self.assertEqual(plan['clips'][1], dict(role='body', path='/a', in_frame=168, out_frame=240))
        self.assertTrue(plan['clips'][2]['auto'])

    def test_sin_tramo_sigue_automatico(self):
        plan, _ = ma.construir_plan(SPEC, [('hook', '/h'), ('body', '/b')], '/w', '/f.ttf', gancho=(0, 96))
        self.assertEqual(plan['clips'][1], dict(role='body', path='/b', auto=True))

class AvisosCreativos(unittest.TestCase):
    def test_solo_bloquean_los_avisos_estructurales(self):
        self.assertTrue('corte no previsto a 1 s'.startswith(ma.AVISOS_BLOQUEANTES) is False)
        self.assertTrue('Fotogramas: esperados 24, salida 23'.startswith(ma.AVISOS_BLOQUEANTES))



class CtaDosUltimosClips(unittest.TestCase):
    """Orden de Emmanuel (07/12/2026, vídeo 74 de EisWerk): el CTA siempre en los 2 últimos clips del montaje."""
    def cues(self):
        return [dict(role='main', text='a', start=0.0, end=4.04), dict(role='cta', text='c', start=4.04, end=16.46)]

    def test_va_en_los_dos_ultimos_clips_tambien_con_cortes_dentro_del_cuerpo(self):
        escenas = [0.0, 4.04, 8.0, 9.46, 10.5, 11.75, 12.92, 14.25]
        out = ma.m.cta_dos_ultimos(self.cues(), escenas, 16.46, ma.m.PATRON)
        self.assertEqual([(c['text'], c['start'], c['end']) for c in out], [('a', 0.0, 12.92), ('c', 12.92, 16.46)])

    def test_mandan_los_rotulos_fijados_por_el_dueno(self):
        cues = [dict(c, fijo=True) for c in self.cues()]
        self.assertEqual(ma.m.cta_dos_ultimos(cues, [0.0, 4.0, 8.0, 12.0], 16.0, ma.m.PATRON), cues)

    def test_si_el_final_es_muy_corto_retrocede_un_clip(self):
        out = ma.m.cta_dos_ultimos(self.cues(), [0.0, 4.0, 8.0, 15.6, 16.0], 16.3, ma.m.PATRON)
        self.assertEqual(out[-1]['start'], 8.0)

    def test_gancho_y_un_solo_cuerpo_sin_cortes_sigue_igual(self):
        out = ma.m.cta_dos_ultimos(self.cues(), [0.0, 4.04], 16.46, ma.m.PATRON)
        self.assertEqual([(c['start'], c['end']) for c in out], [(0.0, 4.04), (4.04, 16.46)])

class MetodoWan(unittest.TestCase):
    """«Desde cero» con Wan 3.0 Prime como los vídeos 264 y 296 de MuffelGrün (aprobados el 07/12/2026): gancho
    corto hasta la revelación, cada cuerpo recortado a su acción y la canción ×2,6 con el sonido de los clips ×0,8."""

    @staticmethod
    def curva(*tramos):
        out = []
        for valor, segundos in tramos:
            out += [valor] * int(round(segundos * FPS))
        return out

    @unittest.skipUnless(HAS_NUMPY, 'sin numpy')
    def test_cuerpo_empieza_con_el_movimiento_y_acaba_tras_la_reaccion(self):
        # 1 s con la mano parada, 2 s de acción, 0,5 s de reacción y 2 s quieto (como el gesto 1 del 296: 1,0–4,3).
        act = self.curva((0.1, 1.0), (6.0, 2.0), (2.5, 0.5), (0.1, 2.0))
        a, b = ma.ventana_accion(act)
        self.assertAlmostEqual(a / FPS, 1.0, delta=0.15)       # nunca la mano parada al inicio
        self.assertGreaterEqual(b / FPS, 3.4)                  # incluye la reacción
        self.assertLessEqual(b / FPS, 4.0)                     # y no el final quieto
        self.assertTrue(ma.WAN_CUERPO_MIN_S <= (b - a) / FPS <= ma.WAN_CUERPO_MAX_S)

    @unittest.skipUnless(HAS_NUMPY, 'sin numpy')
    def test_cuerpo_largo_se_queda_en_3_6_s_y_corto_en_2_s(self):
        a, b = ma.ventana_accion(self.curva((0.1, 0.5), (6.0, 5.0)))
        self.assertAlmostEqual((b - a) / FPS, ma.WAN_CUERPO_MAX_S, delta=1 / FPS)
        a, b = ma.ventana_accion(self.curva((0.1, 1.0), (6.0, 0.4), (0.1, 3.0)))
        self.assertAlmostEqual((b - a) / FPS, ma.WAN_CUERPO_MIN_S, delta=1 / FPS)

    @unittest.skipUnless(HAS_NUMPY, 'sin numpy')
    def test_sin_movimiento_claro_desde_0(self):
        a, b = ma.ventana_accion([1.0] * (5 * FPS))
        self.assertEqual(a, 0)
        self.assertAlmostEqual(b / FPS, ma.WAN_CUERPO_MAX_S, delta=1 / FPS)

    @unittest.skipUnless(HAS_NUMPY, 'sin numpy')
    def test_gancho_de_3_5_s_que_corta_al_verse_la_revelacion(self):
        # Se destapan las cajas a los 4,5 s: el gancho acaba 0,3 s después y dura 3,5 s.
        cambio = self.curva((0.5, 4.5), (20.0, 1.5))
        act = self.curva((3.0, 6.0))
        a, b = ma.ventana_gancho(cambio, act)
        self.assertAlmostEqual(b / FPS, 4.5 + ma.WAN_REVELACION_HOLD_S, delta=3 / FPS)
        self.assertAlmostEqual((b - a) / FPS, ma.WAN_GANCHO_S, delta=1 / FPS)

    @unittest.skipUnless(HAS_NUMPY, 'sin numpy')
    def test_gancho_sin_revelacion_clara_dura_3_5_s(self):
        a, b = ma.ventana_gancho(self.curva((1.0, 6.0)), self.curva((0.1, 1.0), (5.0, 5.0)))
        self.assertAlmostEqual((b - a) / FPS, ma.WAN_GANCHO_S, delta=1 / FPS)

    def test_plan_gancho_y_cuerpos_con_la_mezcla_aprobada_y_el_drop_al_empezar_el_cuerpo(self):
        spec = dict(SPEC, kind='desde_cero', metodoWan=True, hookMs=3500, song=dict(path='/tmp/c.mp3', dropMs=8000, startMs=0),
                    clips=[dict(role='hook', path='/tmp/h.mp4'), dict(role='body', path='/tmp/b1.mp4', trim=dict(fromS=1.0, toS=4.3)),
                           dict(role='body', path='/tmp/b2.mp4', trim=dict(fromS=1.3, toS=4.8))], _notaWan='Método Wan: prueba')
        with patch.object(ma.m, 'video_frames', return_value=6 * FPS):
            plan, _ = ma.construir_plan(spec, [('hook', '/tmp/h.mp4'), ('body', '/tmp/b1.mp4'), ('body', '/tmp/b2.mp4')], '/tmp/w', 'f.ttf', gancho=(24, 108))
        self.assertEqual(plan['tipo'], 'gancho+cuerpo')
        self.assertFalse(any(c.get('auto') for c in plan['clips']))
        self.assertEqual((plan['clips'][0]['in_frame'], plan['clips'][0]['out_frame']), (24, 108))
        self.assertEqual([(c['in_frame'], c['out_frame']) for c in plan['clips'][1:]], [(24, round(4.3 * FPS)), (round(1.3 * FPS), round(4.8 * FPS))])
        self.assertEqual(plan['audio']['mezcla_clips'], dict(cancion=2.6, clips=0.8, limite=0.95))
        self.assertEqual(plan['audio']['product_shown'], {})      # el drop al empezar el cuerpo
        self.assertIn('Método Wan: prueba', plan['notas'])

    @unittest.skipUnless(HAS_NUMPY, 'sin numpy')
    def test_tomas_de_la_referencia_cada_clip_dura_su_toma_desde_la_accion(self):
        # Vídeo 80 de EisWerk: 13,075 s de referencia; antes salía de 21,5 s (gancho de 2 s y cuerpos de 2–3,6 s).
        durs = [3833, 1334, 1000, 833, 1333, 959, 1333, 2450]
        acts = [self.curva((0.1, 1.0), (5.0, 4.0), (0.1, 1.0))] + [self.curva((0.1, 0.5), (5.0, 2.0), (0.1, 1.5)) for _ in durs[1:]]
        ventanas = ma.ventanas_tomas_referencia(list(zip(durs, acts)))
        self.assertEqual(sum(b - a for a, b in ventanas), round(13075 * FPS / 1000))
        for (a, b), d in zip(ventanas, durs):
            self.assertLessEqual(abs((b - a) - d * FPS / 1000), 1)
        self.assertAlmostEqual(ventanas[0][0] / FPS, 1.0, delta=3 / FPS)   # empieza cuando arranca la acción
        self.assertAlmostEqual(ventanas[1][0] / FPS, 0.5, delta=3 / FPS)

    @unittest.skipUnless(HAS_NUMPY, 'sin numpy')
    def test_tomas_de_la_referencia_sin_pasar_del_final_del_clip(self):
        # La acción arranca tarde: el tramo se adelanta para caber entero en el clip; un clip corto entra entero.
        (a, b), = ma.ventanas_tomas_referencia([(2000, self.curva((0.1, 2.5), (5.0, 0.5)))])
        self.assertEqual(b - a, 2 * FPS)
        self.assertLessEqual(b, 3 * FPS - ma.WAN_COLA_F)
        (a, b), = ma.ventanas_tomas_referencia([(4000, self.curva((5.0, 2.0)))])
        self.assertEqual((a, b), (0, 2 * FPS))

    def test_tomas_de_la_referencia_planos_por_tramo_y_tomas_cortas(self):
        spec = dict(SPEC, kind='desde_cero', metodoWan=True, tomasReferencia=True, hookMs=3833,
                    song=dict(path='/tmp/c.mp3', dropMs=8000, startMs=0),
                    clips=[dict(role='hook', path='/tmp/h.mp4', durationMs=3833),
                           dict(role='body', path='/tmp/b1.mp4', durationMs=500, trim=dict(fromS=0.5, toS=1.0))])
        with patch.object(ma.m, 'video_frames', return_value=4 * FPS):
            plan, _ = ma.construir_plan(spec, [('hook', '/tmp/h.mp4'), ('body', '/tmp/b1.mp4')], '/tmp/w', 'f.ttf', gancho=(0, 92))
        self.assertTrue(plan['planos_por_tramo'])
        self.assertEqual((plan['clips'][1]['in_frame'], plan['clips'][1]['out_frame']), (12, 24))

    def test_adaptar_referencia_acelera_sin_alargar_ni_saltar_el_inicio(self):
        clips = [dict(role='hook', path='h', durationMs=2000),
                 dict(role='body', path='b', durationMs=1250, trim=dict(fromS=0, toS=1.25), fin_accion=60)]
        spec = dict(SPEC, kind='adaptar_referencia', metodoWan=True, tomasReferencia=True, hookMs=2000,
                    song=dict(path='/tmp/c.mp3', dropMs=8000, startMs=0), clips=clips)
        with patch.object(ma.m, 'video_frames', return_value=4 * FPS):
            plan, _ = ma.construir_plan(spec, [('hook', 'h'), ('body', 'b')], '/tmp/w', 'f.ttf', gancho=(4, 52))
            gancho, cuerpo = plan['clips']
            self.assertEqual((gancho['in_frame'], gancho['out_frame']), (0, 48))
            self.assertEqual((cuerpo['out_frame'], cuerpo['out_frames']), (48, 30))
            with patch.object(ma.m, 'sha256', return_value='prueba'):
                tramos, _ = ma.m.build_timeline(plan['clips'])
            self.assertEqual(tramos[1]['speed'], 1.6)

    def test_escenas_salida_por_tramo_no_cuenta_cortes_internos(self):
        segs = [dict(out_first=0, in_frame=0, out_frame=92, path='/tmp/h.mp4'), dict(out_first=92, in_frame=0, out_frame=60, path='/tmp/b.mp4')]
        with patch.object(ma.m, 'analyze_clip', return_value=dict(cortes_internos_f=[40])):
            self.assertEqual(ma.m.escenas_salida(segs), [0.0, ma.m.r4(40 / FPS), ma.m.r4(92 / FPS), ma.m.r4(132 / FPS)])
            self.assertEqual(ma.m.escenas_salida(segs, solo_tramos=True), [0.0, ma.m.r4(92 / FPS)])

    def test_sin_metodo_wan_no_cambia_la_mezcla(self):
        spec = dict(SPEC, clips=[dict(role='hook', path='/tmp/h.mp4'), dict(role='body', path='/tmp/b.mp4')])
        plan, _ = ma.construir_plan(spec, [('hook', '/tmp/h.mp4'), ('body', '/tmp/b.mp4')], '/tmp/w', 'f.ttf', gancho=(0, 72))
        self.assertNotIn('mezcla_clips', plan['audio'])

    def test_cuantas_veces_se_repite_la_cancion(self):
        import montador
        # Vídeo 297: canción 69 de 14,5 s, desfase 0,55 s y ~16 s de vídeo → 2 vueltas; nunca menos de 1.
        self.assertEqual(montador.song_loops_needed(14.5, 0.55 + 16.0), 2)
        self.assertEqual(montador.song_loops_needed(14.5, 30.0), 3)
        self.assertEqual(montador.song_loops_needed(30.0, 10.0), 1)

    def test_grafo_de_la_mezcla(self):
        import montador
        graph = ';'.join(montador.wan_mix_graph(3.2, [(1, 1.0, 4.3, 1.0, 3.5)], 0.8, 0.95, 10.0))
        self.assertIn('[m]volume=3.2000dB[ms]', graph)
        self.assertIn('atrim=start=1.000000:end=4.300000', graph)
        self.assertIn('volume=0.8000,adelay=3500:all=1', graph)
        self.assertIn('amix=inputs=2:normalize=0', graph)
        self.assertIn('alimiter=limit=0.95', graph)


@unittest.skipUnless(FFMPEG and HAS_NUMPY and HAS_PIL and FONTS, 'faltan ffmpeg, numpy, Pillow o una fuente TTF')
class MetodoWanDeVerdad(unittest.TestCase):
    """Un montaje entero con el método Wan: clips con sonido propio, canción y CTA."""

    @classmethod
    def setUpClass(cls):
        cls.tmp = Path(tempfile.mkdtemp(prefix='prueba-metodo-wan-'))
        os.environ['MONTADOR_CACHE'] = str(cls.tmp / 'cache')
        cls.clips = []
        for i, src in enumerate(('testsrc2=s=270x480:r=30:d=5', 'mandelbrot=s=270x480:r=30', 'life=s=270x480:r=30:mold=10:ratio=0.5')):
            out = cls.tmp / f'clip{i}.mp4'
            ffmpeg('-f', 'lavfi', '-i', src, '-f', 'lavfi', '-i', f'sine=frequency={300 + 100 * i}:duration=5',
                   '-t', '5', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', str(out))
            cls.clips.append(out)
        cls.song = cls.tmp / 'cancion.mp3'
        ffmpeg('-f', 'lavfi', '-i', 'anoisesrc=d=30:c=pink:a=0.1', '-c:a', 'libmp3lame', '-b:a', '64k', str(cls.song))

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.tmp, ignore_errors=True)
        os.environ.pop('MONTADOR_CACHE', None)

    def test_historia_empalmada_con_drop_temprano(self):
        work = self.tmp / 'historia'
        spec = dict(SPEC, kind='desde_cero', nativeAudio=True, dialogueRequired=[],
                    historia=dict(golpeS=2.5, tramos=[dict(desdeS=i, hastaS=i+1, voz=False) for i in range(5)]),
                    clips=[dict(role='clip', path=str(self.clips[0]))],
                    song=dict(path=str(self.song), dropMs=1000, startMs=0, durationMs=30000))
        ficha = self.tmp / 'historia.json'
        ficha.write_text(json.dumps(spec))
        code = ma.main([str(ficha), str(work), '--fuente', FONTS[0]])
        self.assertEqual(code, 0, (work / 'resultado.json').read_text())
        aplicado = json.loads((work / 'revision' / 'salida - plan-aplicado.json').read_text())
        self.assertEqual(aplicado['audio']['song_offset_s'], 0)
        self.assertEqual(len(aplicado['planos']), 5)
        self.assertEqual(aplicado['textos']['cues'][-1]['start'], 3)

    def test_cancion_corta_se_repite_en_bucle_y_no_falla(self):
        # Vídeo 297 (edit_run 537): la canción 69 dura 14,5 s y con el drop a 4,05 s no llegaba al final.
        corta = self.tmp / 'corta.mp3'
        ffmpeg('-f', 'lavfi', '-i', 'anoisesrc=d=6:c=pink:a=0.1', '-c:a', 'libmp3lame', '-b:a', '64k', str(corta))
        work = self.tmp / 'wan-bucle'
        spec = dict(SPEC, kind='desde_cero', metodoWan=True, hookMs=3500, musicOnly=True,
                    clips=[dict(role='hook', path=str(self.clips[0])), dict(role='body', path=str(self.clips[1])), dict(role='body', path=str(self.clips[2]))],
                    song=dict(path=str(corta), dropMs=4050, startMs=0, durationMs=6000))
        spec_path = self.tmp / 'wan-bucle.json'
        spec_path.write_text(json.dumps(spec))
        code = ma.main([str(spec_path), str(work), '--fuente', FONTS[0]])
        result = json.loads((work / 'resultado.json').read_text())
        self.assertEqual(code, 0, result)
        aplicado = json.loads((work / 'revision' / 'salida - plan-aplicado.json').read_text())
        self.assertIn('"cancion_en_bucle": true', json.dumps(aplicado))

    def test_sin_metodo_wan_una_cancion_corta_sigue_fallando(self):
        corta = self.tmp / 'corta2.mp3'
        ffmpeg('-f', 'lavfi', '-i', 'anoisesrc=d=6:c=pink:a=0.1', '-c:a', 'libmp3lame', '-b:a', '64k', str(corta))
        spec = dict(SPEC, hookMs=3000, clips=[dict(role='hook', path=str(self.clips[0])), dict(role='body', path=str(self.clips[1]), trim=dict(fromS=0, toS=4.5))],
                    song=dict(path=str(corta), dropMs=4050, startMs=0, durationMs=6000))
        spec_path = self.tmp / 'corta.json'
        spec_path.write_text(json.dumps(spec))
        code = ma.main([str(spec_path), str(self.tmp / 'corta'), '--fuente', FONTS[0]])
        result = json.loads((self.tmp / 'corta' / 'resultado.json').read_text())
        self.assertNotEqual(code, 0)
        self.assertIn('se acaba antes', result['error'])

    def test_monta_con_recortes_a_la_accion_mezcla_y_faststart(self):
        work = self.tmp / 'wan'
        spec = dict(SPEC, kind='desde_cero', metodoWan=True, hookMs=3500, musicOnly=True,
                    clips=[dict(role='hook', path=str(self.clips[0])), dict(role='body', path=str(self.clips[1])), dict(role='body', path=str(self.clips[2]))],
                    song=dict(path=str(self.song), dropMs=8000, startMs=0, durationMs=30000))
        spec_path = self.tmp / 'wan.json'
        spec_path.write_text(json.dumps(spec))
        code = ma.main([str(spec_path), str(work), '--fuente', FONTS[0]])
        result = json.loads((work / 'resultado.json').read_text())
        self.assertEqual(code, 0, result)
        plan = json.loads((work / 'plan.json').read_text())
        self.assertTrue(any(n.startswith('Método Wan') for n in plan['notas']))
        hook = plan['clips'][0]
        self.assertLessEqual((hook['out_frame'] - hook['in_frame']) / FPS, ma.WAN_GANCHO_S + 1e-6)
        for c in plan['clips'][1:]:
            self.assertTrue(ma.WAN_CUERPO_MIN_S - 0.05 <= (c['out_frame'] - c['in_frame']) / FPS <= ma.WAN_CUERPO_MAX_S + 0.05)
        aplicado = json.loads((work / 'revision' / 'salida - plan-aplicado.json').read_text())
        audio = json.dumps(aplicado, ensure_ascii=False)
        self.assertIn('"metodo_wan": true', audio)
        self.assertIn('"tramos_con_sonido": 3', audio)
        # -movflags +faststart: el índice (moov) va antes de los datos (mdat).
        data = (work / 'salida.mp4').read_bytes()[:4096]
        self.assertLess(data.find(b'moov') if b'moov' in data else 10 ** 9, 4096)


if __name__ == '__main__':
    unittest.main(verbosity=1)


class RotulosSinPartir(unittest.TestCase):
    """Orden de Emmanuel (28/11/2026): un texto de la referencia nunca se parte en varios rótulos."""

    def test_texto_largo_sale_entero_en_un_rotulo(self):
        from rotulos_layout import prepare_cues, PillowFont, FIXED_SIZE
        import glob
        fuentes = glob.glob('/System/Library/Fonts/Supplemental/Arial*.ttf') + glob.glob('/usr/share/fonts/**/*.ttf', recursive=True)
        if not fuentes:
            self.skipTest('sin fuente TTF')
        f = PillowFont(fuentes[0])
        texto = 'POV: mein Freund hat mir das geschenkt und ich kann nicht aufhören, es zu benutzen 🥹🍨💗'
        cues = prepare_cues(f, [dict(text=texto, start=0, end=3)])
        self.assertEqual(len(cues), 1)
        self.assertLessEqual(len(cues[0]['lines']), 3)
        corto = prepare_cues(f, [dict(text='Ich dachte, das wäre ein Lied aus dem Radio 😲', start=0, end=3)])
        self.assertEqual(len(corto[0]['lines']), 2)
        self.assertEqual(corto[0]['font_size_px'], FIXED_SIZE)
