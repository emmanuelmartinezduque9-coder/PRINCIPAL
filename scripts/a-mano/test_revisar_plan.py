"""Casos reales del 17/12/2026 (WimpernSchwung vídeo 5): lo que se hizo mal no pasa; lo corregido, sí."""
import importlib.util, pathlib, unittest
spec = importlib.util.spec_from_file_location("rp", pathlib.Path(__file__).with_name("revisar_plan.py"))
rp = importlib.util.module_from_spec(spec); spec.loader.exec_module(rp)
COMP = "https://www.instagram.com/reel/Dg7d2dghlGU/"

def plan(clips, audio=None, comp=(COMP,)):
    return {"producto": "WimpernSchwung", "cuerpo_competencia": list(comp),
            "videos": [{"nombre": "5-riesenbox", "clips": clips, "audio_montaje": audio or [{"tipo": "cancion"}]}]}

GANCHO_MAL = {"nombre": "E1", "papel": "gancho", "accion_referencia": "cuenta atrás y abren la caja gigante", "dice": [{"quien": "la gente", "texto": "Drei! Zwei! Eins!"}],
              "prompt": "the woman lifts the lid… No speech, no music.", "generate_audio": True}
GANCHO_BIEN = dict(GANCHO_MAL, prompt='0-1.5 s: the crowd counts down in German, "Drei! Zwei! Eins!"; 1.5-3 s: she lifts the lid',
                   dur=3, revision_fps=6, fotograma_inicio=0.1,
                   tramos_referencia=[{"desde": 0, "hasta": 1.5, "que_pasa": "cuenta atrás"}, {"desde": 1.5, "hasta": 3, "que_pasa": "abre la caja"}])
CUERPO = {"nombre": "E2", "papel": "cuerpo", "accion_referencia": "macro del ojo, el cepillo pasa y las pestañas crecen", "fuente_cuerpo": COMP,
          "dice": [{"quien": "ella", "texto": "Oh mein Gott! Was?"}], "prompt": 'she says "Oh mein Gott! Was?"', "generate_audio": True}

class T(unittest.TestCase):
    def test_lo_que_se_hizo_mal_no_pasa(self):
        f = rp.revisar(plan([GANCHO_MAL, dict(CUERPO, fuente_cuerpo=None)], audio=[{"tipo": "cancion"}, {"tipo": "elevenlabs"}], comp=()))
        texto = "\n".join(f)
        self.assertIn("cuerpo_competencia", texto)
        self.assertIn("pide silencio", texto)
        self.assertIn("Drei! Zwei! Eins!", texto)
        self.assertIn("fuente_cuerpo", texto)
        self.assertIn("pega una voz encima", texto)

    def test_sin_cuerpo_de_la_competencia_no_pasa(self):
        self.assertTrue(any("ningún clip de cuerpo" in x for x in rp.revisar(plan([GANCHO_BIEN]))))

    def test_voz_sin_audio_nativo_no_pasa(self):
        self.assertTrue(any("audio nativo" in x for x in rp.revisar(plan([GANCHO_BIEN, dict(CUERPO, generate_audio=False)]))))

    def test_plan_corregido_pasa(self):
        self.assertEqual(rp.revisar(plan([GANCHO_BIEN, CUERPO])), [])

    # Caso real del 18/12/2026, EisWerk niña regalo: el gancho empezó en las tijeras (1,7 s) y se saltó los rodillos.
    def test_gancho_que_se_salta_el_principio_no_pasa(self):
        mal = dict(GANCHO_BIEN, revision_fps=2, fotograma_inicio=0.5,
                   prompt="she cuts the gift with scissors and opens it",
                   tramos_referencia=[{"desde": 1.7, "hasta": 3, "que_pasa": "cortan con tijeras y abren"}])
        texto = "\n".join(rp.revisar(plan([mal, CUERPO])))
        self.assertIn("6 fotogramas", texto)
        self.assertIn("segundo 0", texto)
        self.assertIn("no empieza en el segundo 0", texto)
        self.assertIn("1.7 s", texto)

    def test_gancho_con_hueco_no_pasa(self):
        hueco = dict(GANCHO_BIEN, tramos_referencia=[{"desde": 0, "hasta": 1, "que_pasa": "a"}, {"desde": 1.5, "hasta": 3, "que_pasa": "b"}])
        self.assertTrue(any("entre 1 s y 1.5 s" in x for x in rp.revisar(plan([hueco, CUERPO]))))

    def test_gancho_sin_tramos_no_pasa(self):
        sin = {k: v for k, v in GANCHO_BIEN.items() if k != "tramos_referencia"}
        self.assertTrue(any("tramos_referencia" in x for x in rp.revisar(plan([sin, CUERPO]))))

if __name__ == "__main__":
    unittest.main()
