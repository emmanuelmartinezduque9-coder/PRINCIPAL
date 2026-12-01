import os
from export_config import export_accounts, export_mapping, export_root, export_path
import argparse, json, os, re, subprocess, sys
HOME = os.path.expanduser('~')
ENV = dict(os.environ)
ENV['PATH'] = f'{HOME}/.local/bin:' + ENV.get('PATH', '')
TOPE_KLING = 5.0
MOV_ALTO = 0.12
UMBRAL = 0.2

def duracion(v):
    r = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', v], capture_output=True, text=True, env=ENV)
    try:
        return float(r.stdout.strip())
    except ValueError:
        return 0.0

def cortes(v, umbral=None):
    umbral = UMBRAL if umbral is None else umbral
    r = subprocess.run(['ffmpeg', '-hide_banner', '-i', v, '-filter:v', f"select='gt(scene,{umbral})',showinfo", '-f', 'null', '-'], capture_output=True, text=True, env=ENV)
    return sorted({round(float(m), 3) for m in re.findall('pts_time:([\\d.]+)', r.stderr or '')})

def movimiento(v, ini, fin):
    dur = max(fin - ini, 0.1)
    r = subprocess.run(['ffmpeg', '-hide_banner', '-ss', str(ini), '-t', str(dur), '-i', v, '-filter:v', "select='gt(scene,0.02)',metadata=print", '-f', 'null', '-'], capture_output=True, text=True, env=ENV)
    vals = [float(x) for x in re.findall('scene_score=([\\d.]+)', r.stderr or '')]
    return round(sum(vals) / len(vals), 4) if vals else 0.0

def es_paneo(v, t, ventana=0.6):
    antes = movimiento(v, max(0.0, t - ventana), t)
    return (antes > 0.09, round(antes, 4))

def proponer(esc):
    (d, mov) = (esc['segundos'], esc['movimiento'])
    if d > TOPE_KLING:
        return ('seedance', min(round(d), 15), f'dura {d:.1f}s, por encima del tope practico de kling ({TOPE_KLING:.0f}s)')
    if mov >= MOV_ALTO:
        return ('seedance', min(max(round(d), 3), 15), f'dentro de la escena pasan cosas (movimiento {mov}): kling no encadena sub-acciones')
    return ('kling', max(round(d), 3), f'una sola accion corta y estable ({d:.1f}s, movimiento {mov}): kling la hace bien SI todo lo que se ve ya esta en el frame')

def analizar(v, umbral=None):
    umbral = UMBRAL if umbral is None else umbral
    total = duracion(v)
    marcas = [0.0] + [c for c in cortes(v, umbral) if 0.15 < c < total - 0.15] + [round(total, 3)]
    escenas = []
    for i in range(len(marcas) - 1):
        (ini, fin) = (marcas[i], marcas[i + 1])
        if fin - ini < 0.25:
            continue
        (paneo, mov_antes) = (False, 0.0) if i == 0 else es_paneo(v, ini)
        e = {'clip': len(escenas) + 1, 'inicio': ini, 'fin': fin, 'segundos': round(fin - ini, 2), 'movimiento': movimiento(v, ini, fin), 'posible_paneo': paneo, 'movimiento_antes': mov_antes}
        (e['motor'], e['motor_segundos'], e['motivo']) = proponer(e)
        escenas.append(e)
    return {'video': os.path.basename(v), 'duracion': round(total, 2), 'cortes_detectados': len(escenas) - 1, 'escenas': escenas}

def fotogramas(v, escenas, destino):
    os.makedirs(destino, exist_ok=True)
    salidas = []
    for e in escenas:
        p = os.path.join(destino, f"clip{e['clip']}_inicio.png")
        subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-ss', str(e['inicio'] + 0.04), '-i', v, '-frames:v', '1', p], check=False, env=ENV)
        if os.path.exists(p):
            salidas.append(p)
    return salidas
if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('video')
    ap.add_argument('--umbral', type=float, default=UMBRAL)
    ap.add_argument('--json', action='store_true')
    ap.add_argument('--fotogramas')
    a = ap.parse_args()
    if not os.path.exists(a.video):
        print(f'⛔ no existe {a.video}')
        sys.exit(1)
    d = analizar(a.video, a.umbral)
    if a.fotogramas:
        fs = fotogramas(a.video, d['escenas'], a.fotogramas)
        d['fotogramas'] = fs
    if a.json:
        print(json.dumps(d, ensure_ascii=False, indent=1))
        sys.exit(0)
    print(f"\n{'=' * 94}\n{d['video']} — {d['duracion']}s, {d['cortes_detectados']} corte(s) → {len(d['escenas'])} clip(s)\n{'=' * 94}")
    print(f"\n{'CLIP':5} {'DESDE':>7} {'DURA':>7} {'MOV':>7}  {'MOTOR':9} {'SEG':>4}  MOTIVO")
    for e in d['escenas']:
        marca = ' ⚠️ ¿PANEO?' if e.get('posible_paneo') else ''
        print(f"{e['clip']:>4}  {e['inicio']:>7.2f} {e['segundos']:>7.2f} {e['movimiento']:>7.3f}  {e['motor']:9} {e['motor_segundos']:>4}  {e['motivo'][:48]}{marca}")
    paneos = [e for e in d['escenas'] if e.get('posible_paneo')]
    if paneos:
        print(f'\n⚠️  {len(paneos)} de estos «cortes» pueden ser un BARRIDO DE CÁMARA dentro de la')
        print('   misma toma, no un clip nuevo: la imagen ya venía moviéndose mucho justo antes.')
        print('   Clips ' + ', '.join((str(e['clip']) for e in paneos)) + ' — MIRAR el fotograma antes de')
        print('   darlos por clips separados; si es un barrido, se funden con el clip anterior.')
    if d.get('fotogramas'):
        print(f"\n🖼️  {len(d['fotogramas'])} fotograma(s) de inicio en {a.fotogramas}")
    print(f"\n{'=' * 94}")
    print('Esto es una PROPUESTA con lo medible. Falta el juicio narrativo por clip:')
    print('  · ¿aparece algo que NO está en el frame de partida? → seedance (kling no admite referencia)')
    print('  · ¿hay alguien hablando? → seedance, y el prompt declara el idioma de la cuenta')
    print('  · ¿es el arranque de un reveal? → el frame NO puede enseñar el producto todavía')
    print('Enseñarle la tabla a Operador antes de generar. Decide él.\n')
