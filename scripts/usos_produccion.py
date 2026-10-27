#!/usr/bin/env python3
# Lista las animaciones del modelo que usa la produccion, en todas las secciones (Home, Sentiment, visor, demo, chat, voz, reportes...).
# Lee el codigo de un ref de git (por defecto origin/main, que es lo que esta desplegado) y escribe web/model/usos-produccion.json.
# El animador lo lee para marcar las tarjetas «En uso» de la galeria.
# Uso:  python scripts/usos_produccion.py [ref]
import datetime
import json
import os
import re
import struct
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REF = sys.argv[1] if len(sys.argv) > 1 else 'origin/main'


def git(*args):
    return subprocess.run(['git', '-C', ROOT, *args], capture_output=True, check=True).stdout


def clips_del_glb(data):
    clen = struct.unpack('<I', data[12:16])[0]
    doc = json.loads(data[20:20 + clen].decode('utf-8'))
    return [a['name'] for a in doc.get('animations', []) if a.get('name')]


def seccion(path):
    n = os.path.basename(path)
    if n.startswith('sentiment'):
        return 'Sentiment'
    if n.startswith('home'):
        return 'Home'
    if n == 'simi-lite.js':
        return 'Núcleo de Simi (simi-lite)'
    if n == 'demo-avatar.html':
        return 'Demo avatar'
    if n == 'index.html':
        return 'Visor completo'
    if n.startswith('chat') or n == 'voice.js':
        return 'Chat y voz'
    if n in ('kpi.js', 'report-panel.js', 'summary.js', 'strategies.js', 'settings.js'):
        return 'Reportes y ajustes'
    if n == 'serve.js':
        return 'Servidor (etiquetas que puede devolver el chat)'
    return n


def usos_de(path, txt, nombres):
    """Usos de clips en un archivo: lista de {clip, seccion, file, line, text, how}. nombres: minusculas."""
    out = []
    sec = seccion(path)

    def add(clip, i, ln, how):
        out.append({'clip': clip, 'seccion': sec, 'file': path, 'line': i, 'text': ln.strip()[:110], 'how': how})

    for i, ln in enumerate(txt.splitlines(), 1):
        t = ln.strip()
        if not t or t.startswith(('//', '*', '/*', '<!--')) or 'Etiquetas:' in ln:   # la leyenda «Etiquetas: [feliz]…» no es un uso
            continue
        for call in re.finditer(r'\bexpr\(([^)]*)\)', ln):
            for q in re.finditer(r"['\"]([a-zñ_]+)['\"]", call.group(1), re.I):
                nm = q.group(1).lower()
                if nm == 'neutro':
                    add('idle', i, ln, "expr('neutro'): vuelve al reposo")
                elif nm in nombres:
                    add(nm, i, ln, "expr('%s')" % nm)
        for m in re.finditer(r"\bexpr:\s*['\"]([a-zñ_]+)['\"]", ln):
            nm = m.group(1).lower()
            if nm in nombres:
                add(nm, i, ln, 'emoción que se muestra como expresión: expr: "%s"' % nm)
        if re.search(r"['\"`]", ln):
            for m in re.finditer(r'\[([a-zñ_]+)(?::[\d.,]+)?\]', ln, re.I):
                nm = m.group(1).lower()
                if nm == 'neutro':
                    add('idle', i, ln, 'etiqueta [neutro]: vuelve al reposo')
                elif nm in nombres:
                    add(nm, i, ln, 'etiqueta [%s] en un texto de Simi' % nm)
            for m in re.finditer(r"['\"](v_[a-z]+|boca_[a-z]+|sonrisa_cerrada)['\"]", ln):
                nm = m.group(1)
                if nm in nombres:
                    add(nm, i, ln, 'clip de labios: %s' % nm)
        if re.search(r'\.say\(', ln) and not re.search(r'function\s+say', ln):
            add('hablar', i, ln, 'say(): mueve la boca mientras habla')
        if re.search(r'actions\.hablar\b', ln) and re.search(r'const\s+talk', ln):
            add('hablar', i, ln, 'clip hablar')
        if re.search(r'actions\.idle\b', ln) and re.search(r'const\s+idle', ln):
            add('idle', i, ln, 'reposo permanente con parpadeo')
    return out


def main():
    commit = git('rev-parse', '--short', REF).decode().strip()
    nombres = clips_del_glb(git('show', REF + ':web/model/head_rigged.glb'))
    bajos = {n.lower() for n in nombres}
    # solo los archivos de la web (no el studio, que no es produccion)
    archivos = [p for p in git('ls-tree', '-r', '--name-only', REF, 'web/').decode().splitlines()
                if re.search(r'\.(js|html)$', p) and p.count('/') == 1 and not p.startswith('web/animador')]
    clips = {n: [] for n in nombres}
    for p in archivos:
        txt = git('show', REF + ':' + p).decode('utf-8', 'replace')
        for u in usos_de(p[len('web/'):], txt, bajos):
            clips[u.pop('clip')].append(u)
    doc = {'ref': REF, 'commit': commit, 'generado': datetime.date.today().isoformat(), 'clips': clips}
    salida = os.path.join(ROOT, 'web', 'model', 'usos-produccion.json')
    with open(salida, 'w', encoding='utf-8') as f:
        f.write(json.dumps(doc, ensure_ascii=False, indent=1) + '\n')
    print('Producción: %s (%s). Escrito %s' % (REF, commit, os.path.relpath(salida, ROOT)))
    for n in nombres:
        secs = sorted({u['seccion'] for u in clips[n]})
        print('%-16s %3d lugares  %s' % (n, len(clips[n]), ', '.join(secs) if secs else '(no se usa)'))


if __name__ == '__main__':
    main()
