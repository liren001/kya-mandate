#!/usr/bin/env python3
"""Landscape (1920x1080) narrated demo: English TTS + slides + real on-chain data panels.  usage: python3 demo_video.py demo.json out.mp4"""
import asyncio, hashlib, json, os, subprocess, sys, glob
W, H = 1920, 1080
HERE = os.path.dirname(os.path.abspath(__file__)); EP = json.load(open(os.path.join(HERE, sys.argv[1])))
OUT = os.path.join(HERE, sys.argv[2] if len(sys.argv) > 2 else 'demo.mp4'); CACHE = os.path.join(HERE, 'cache'); os.makedirs(CACHE, exist_ok=True)
from PIL import Image, ImageDraw, ImageFont, ImageFilter
def first(paths):
    r = subprocess.run(['fc-list', ':', 'file'], capture_output=True, text=True).stdout.split('\n')
    for p in paths:
        for line in r:
            if p in line: return line.split(':')[0].strip()
    return paths[0]
BOLD = first(['DejaVuSans-Bold.ttf', 'LiberationSans-Bold.ttf', 'DejaVuSans.ttf'])
MONO = first(['DejaVuSansMono-Bold.ttf', 'DejaVuSansMono.ttf', 'LiberationMono-Bold.ttf'])
def F(sz, mono=False): return ImageFont.truetype(MONO if mono else BOLD, sz)
BG0 = (9, 13, 28); BLUE = (92, 156, 255); GOLD = (255, 201, 84); GREEN = (72, 214, 140); RED = (255, 96, 96); GREY = (150, 160, 184); WHITE = (244, 247, 255)
def bg():
    img = Image.new('RGB', (W, H), BG0); px = img.load()
    for y in range(H):
        t = y / H
        for x in range(0, W): px[x, y] = (int(9 + 10 * t), int(13 + 16 * t), int(28 + 34 * t))
    glow = Image.new('RGB', (W, H), (0, 0, 0)); ImageDraw.Draw(glow).ellipse((W * 0.45, -200, W * 1.25, 700), fill=(22, 48, 104))
    return Image.blend(img, glow.filter(ImageFilter.GaussianBlur(260)), 0.6)
BG = bg()
def wrap(d, text, font, maxw):
    words = text.split(' '); lines, cur = [], ''
    for w in words:
        if d.textlength((cur + ' ' + w).strip(), font=font) > maxw and cur: lines.append(cur); cur = w
        else: cur = (cur + ' ' + w).strip()
    if cur: lines.append(cur)
    return lines
def panel(d, x, y, w, h, lines, size=30, color=(222, 230, 246), title=None):
    d.rounded_rectangle((x, y, x + w, y + h), radius=16, fill=(14, 20, 40), outline=(56, 72, 112), width=3)
    yy = y + 26
    if title: d.text((x + 26, yy), title, font=F(26), fill=BLUE); yy += 46
    for ln in lines:
        col = color
        s = str(ln)
        if 'BLOCKED' in s or 'FAIL' in s: col = RED
        elif 'ALLOWED' in s or 'PASS' in s or 'true' == s.strip().split(':')[-1].strip(): col = GREEN
        for sub in wrap(d, s, F(size, True), w - 52):
            if yy + size * 1.5 > y + h: break
            d.text((x + 26, yy), sub, font=F(size, True), fill=col); yy += int(size * 1.55)
def render(sc, idx, n):
    img = BG.copy(); d = ImageDraw.Draw(img)
    d.text((70, 46), EP['series'], font=F(28), fill=GREY)
    d.text((W - 70 - d.textlength(f"{idx}/{n}", font=F(28)), 46), f"{idx}/{n}", font=F(28), fill=GREY)
    k = sc['visual']; y = 120
    if k == 'title':
        d.text((70, 330), sc['title'], font=F(96), fill=WHITE)
        d.text((70, 460), sc['sub'], font=F(46), fill=BLUE)
        for i, ln in enumerate(sc.get('lines', [])): d.text((70, 600 + i * 60), ln, font=F(36), fill=(200, 210, 230))
    else:
        for ln in wrap(d, sc['title'], F(64), W - 140): d.text((70, y), ln, font=F(64), fill=WHITE); y += 80
        y += 24
        if k == 'split':
            bl = sc.get('bullets', []); yy = y
            for b in bl:
                d.ellipse((74, yy + 20, 92, yy + 38), fill=BLUE)
                for j, sub in enumerate(wrap(d, b, F(40), 760)): d.text((112, yy + j * 52), sub, font=F(40), fill=(228, 234, 246))
                yy += 52 * len(wrap(d, b, F(40), 760)) + 34
            panel(d, 960, y - 10, 890, H - y - 190, sc['panel'], size=sc.get('size', 28), title=sc.get('panel_title'))
        elif k == 'bullets':
            yy = y
            for b in sc['bullets']:
                d.ellipse((74, yy + 22, 94, yy + 42), fill=BLUE)
                for j, sub in enumerate(wrap(d, b, F(46), W - 260)): d.text((118, yy + j * 60), sub, font=F(46), fill=(228, 234, 246))
                yy += 60 * len(wrap(d, b, F(46), W - 260)) + 40
        elif k == 'boxes':
            bw = (W - 140 - 2 * 36) // 3
            for i, b in enumerate(sc['boxes']):
                x = 70 + i * (bw + 36); d.rounded_rectangle((x, y, x + bw, y + 470), radius=22, fill=(14, 20, 40), outline=(56, 72, 112), width=3)
                d.text((x + 30, y + 30), b['head'], font=F(48), fill=GOLD)
                yy = y + 110
                for ln in b['lines']:
                    for sub in wrap(d, ln, F(32), bw - 60): d.text((x + 30, yy), sub, font=F(32), fill=(220, 228, 244)); yy += 44
                    yy += 14
        elif k == 'steps':
            yy = y
            for i, s in enumerate(sc['steps']):
                d.rounded_rectangle((70, yy, 70 + 64, yy + 64), radius=14, fill=BLUE); d.text((88, yy + 10), str(i + 1), font=F(40), fill=(10, 14, 28))
                for sub in wrap(d, s, F(42), W - 300): d.text((160, yy + 8), sub, font=F(42), fill=(228, 234, 246)); yy += 54
                yy += 26
    # subtitle band
    sf = F(44); lines = wrap(d, sc['text'], sf, W - 140); bh = len(lines) * 62 + 40; by = H - bh
    d.rectangle((0, by, W, H), fill=(0, 0, 0))
    yy = by + 20
    for ln in lines: d.text((70, yy), ln, font=sf, fill=WHITE); yy += 62
    return img
def tts(text):
    key = hashlib.md5((text + EP['voice'] + EP['rate']).encode()).hexdigest()[:12]; mp3 = os.path.join(CACHE, key + '.mp3')
    if not os.path.exists(mp3): asyncio.run(__import__('edge_tts').Communicate(text, EP['voice'], rate=EP['rate']).save(mp3))
    return mp3, float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', mp3], capture_output=True, text=True).stdout)
def main():
    segs = []; n = len(EP['scenes'])
    for i, sc in enumerate(EP['scenes'], 1):
        mp3, dur = tts(sc['text']); png = os.path.join(CACHE, f'd{i:02d}.png'); render(sc, i, n).save(png)
        seg = os.path.join(CACHE, f'd{i:02d}.mp4'); T = dur + 0.7
        vf = f"scale=1980:1114,zoompan=z='1+0.02*on/{int(T*30)}':d={int(T*30)}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=1920x1080:fps=30,fade=t=in:st=0:d=0.2,fade=t=out:st={T - 0.25:.2f}:d=0.25"
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-loop', '1', '-i', png, '-i', mp3, '-vf', vf, '-af', 'apad', '-t', f'{T:.2f}', '-c:v', 'libx264', '-preset', 'medium', '-crf', '21', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k', '-ar', '44100', seg], check=True)
        segs.append(seg); print(f'  scene {i}/{n} {dur:.1f}s', flush=True)
    lst = os.path.join(CACHE, 'list.txt'); open(lst, 'w').write(''.join(f"file '{s}'\n" for s in segs))
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', lst, '-c', 'copy', OUT], check=True)
    print('DONE', OUT, subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration,size', '-of', 'csv=p=0', OUT], capture_output=True, text=True).stdout.strip(), flush=True)
if __name__ == '__main__': main()
