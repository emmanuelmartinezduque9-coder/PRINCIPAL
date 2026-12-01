import os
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
    return sorted({round(float(m), 3) for m in re.findall(r'pts_time:([\d.]+)', r.stderr or '')})

if __name__ == '__main__':
    v, destino = sys.argv[1:3]
    total = duracion(v)
    if total <= 0:
        raise ValueError('Vídeo sin duración')
    marcas = [0.0] + [c for c in cortes(v) if 0.15 < c < total - 0.15] + [total]
    os.makedirs(destino, exist_ok=True)
    escenas = []
    for i, (ini, fin) in enumerate(zip(marcas, marcas[1:])):
        frames = []
        for label, t in [('inicio', min(ini + 0.04, (ini + fin) / 2)), ('mitad', (ini + fin) / 2)]:
            p = os.path.join(destino, f'{i}-{label}.jpg')
            subprocess.run(['ffmpeg', '-v', 'error', '-y', '-ss', str(t), '-i', v, '-frames:v', '1', '-vf', 'scale=512:-2', p], check=True, env=ENV)
            frames.append(p)
        escenas.append({'inicio': ini, 'duracion': fin - ini, 'frames': frames})
    print(json.dumps(escenas))
