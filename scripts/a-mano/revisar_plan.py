#!/usr/bin/env python3
"""Control obligatorio antes de lanzar clips de vídeos hechos a mano (adaptaciones y «desde cero»).

Órdenes de Emmanuel del 17/12/2026 (WimpernSchwung, 5 vídeos adaptados que salieron mal):
  1. El cuerpo se copia de los vídeos más virales de la competencia del producto; nunca se inventa.
  2. Cada toma copia la ACCIÓN y el ritmo de la referencia (si tiran la bolsa a la mesa, se tira).
  3. Lo que dice una persona en pantalla va DENTRO del clip con audio nativo; nunca ElevenLabs pegado encima.

Uso:  python3 scripts/a-mano/revisar_plan.py plan.json      (sale con código 1 y la lista de fallos si algo no cumple)

plan.json:
{
  "producto": "WimpernSchwung",
  "idioma": "de",
  "cuerpo_competencia": ["https://www.instagram.com/reel/…", …],   # de competitor_style_cache del producto
  "videos": [{
    "nombre": "5-riesenbox",
    "referencia": "https://…",
    "clips": [{
      "nombre": "E1",
      "papel": "gancho" | "cuerpo" | "cta",
      "accion_referencia": "qué pasa en esa toma de la referencia y en cuántos segundos",
      "fuente_cuerpo": "https://…"          # obligatoria si papel == cuerpo; tiene que estar en cuerpo_competencia
      "dice": [{"quien": "la gente", "texto": "Drei! Zwei! Eins!"}],   # [] si nadie habla
      "prompt": "…", "generate_audio": true
    }],
    "audio_montaje": [{"tipo": "cancion" | "clip"}]   # «elevenlabs», «tts» o «voz_encima» no se admiten
  }]
}
"""
import json
import re
import sys

PROHIBIDO_AUDIO = {"elevenlabs", "tts", "voz_encima", "voz_en_off"}
SIN_HABLA = re.compile(r"\bno (speech|talking|dialogue|voices?)\b|\bnobody (speaks|talks)\b|\bsilent\b", re.I)


def revisar(plan: dict) -> list[str]:
    fallos: list[str] = []
    cuerpos = set(plan.get("cuerpo_competencia") or [])
    if not cuerpos:
        fallos.append("Falta «cuerpo_competencia»: antes de nada, analizar los vídeos más virales de la competencia del producto (competitor_style_cache) y copiar su cuerpo.")
    for video in plan.get("videos") or []:
        v = video.get("nombre", "?")
        clips = video.get("clips") or []
        if not any(c.get("papel") == "cuerpo" for c in clips):
            fallos.append(f"{v}: no tiene ningún clip de cuerpo copiado de la competencia.")
        for clip in clips:
            c = f"{v}/{clip.get('nombre', '?')}"
            prompt = clip.get("prompt") or ""
            if not (clip.get("accion_referencia") or "").strip():
                fallos.append(f"{c}: falta «accion_referencia» (qué se mueve en esa toma de la referencia y cómo).")
            if clip.get("papel") == "cuerpo":
                fuente = clip.get("fuente_cuerpo")
                if not fuente:
                    fallos.append(f"{c}: es cuerpo y no dice de qué vídeo de la competencia sale («fuente_cuerpo»).")
                elif fuente not in cuerpos:
                    fallos.append(f"{c}: «fuente_cuerpo» no está entre los vídeos de la competencia analizados.")
            dice = clip.get("dice")
            if dice is None:
                fallos.append(f"{c}: falta «dice» (lista de lo que dice cada persona; [] si nadie habla).")
                continue
            if dice:
                if clip.get("generate_audio") is not True:
                    fallos.append(f"{c}: alguien habla y el clip no lleva audio nativo (generate_audio: true).")
                if SIN_HABLA.search(prompt):
                    fallos.append(f"{c}: alguien habla pero el prompt pide silencio («No speech»…).")
                for frase in dice:
                    texto = (frase.get("texto") or "").strip()
                    if texto and texto not in prompt:
                        fallos.append(f"{c}: el prompt no incluye literal lo que dice {frase.get('quien', 'la persona')}: «{texto}».")
        for pista in video.get("audio_montaje") or []:
            if str(pista.get("tipo", "")).lower() in PROHIBIDO_AUDIO:
                fallos.append(f"{v}: el montaje pega una voz encima ({pista.get('tipo')}); la voz va dentro del clip con audio nativo.")
    return fallos


def main(argv: list[str]) -> int:
    if len(argv) != 2:
        print(__doc__)
        return 2
    plan = json.loads(open(argv[1], encoding="utf-8").read())
    fallos = revisar(plan)
    if fallos:
        print("NO SE LANZA. Corrige el plan:")
        for f in fallos:
            print(" -", f)
        return 1
    print("Plan correcto: se pueden lanzar los clips.")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
