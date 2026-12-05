"""Genera los iconos de Visor Universal a partir del mismo diseño que assets/logo.svg.

Squircle índigo → azul eléctrico con destello cian y un emblema de dos planos
translúcidos de documento en forma de «V»/prisma.

Se renderiza una vez a 2048×2048 (supersampling 4×) con Pillow + numpy y se
reduce con Lanczos en espacio premultiplicado a cada tamaño.

Uso:  python gen_icons.py      (escribe en la carpeta de este script)
Requisitos: pip install pillow numpy
"""
import io
import os
import struct

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
S = 2048            # resolución de trabajo
K = S / 512.0       # escala respecto al viewBox del SVG

# --- Geometría (idéntica a assets/logo.svg, viewBox 0 0 512 512) ---
SQUIRCLE = (8, 8, 504, 504, 116)
SHEET_L = [(128, 130), (204, 130), (242, 162), (286, 378), (226, 378)]
SHEET_L_FULL = [(128, 130), (236, 130), (286, 378), (226, 378)]
SHEET_R = [(276, 130), (384, 130), (286, 378), (226, 378)]
FOLD = [(204, 130), (242, 162), (210, 166)]


def hex_rgb(h):
    h = h.lstrip("#")
    return np.array([int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)], dtype=np.float32)


YY, XX = np.mgrid[0:S, 0:S].astype(np.float32)
XX = (XX + 0.5) / K
YY = (YY + 0.5) / K


def poly_mask(pts):
    im = Image.new("L", (S, S), 0)
    ImageDraw.Draw(im).polygon([(x * K, y * K) for x, y in pts], fill=255)
    return np.asarray(im, dtype=np.float32) / 255.0


def rrect_mask(x0, y0, x1, y1, r, width=0):
    im = Image.new("L", (S, S), 0)
    d = ImageDraw.Draw(im)
    box = [x0 * K, y0 * K, x1 * K - 1, y1 * K - 1]
    if width:
        d.rounded_rectangle(box, radius=r * K, outline=255, width=max(1, int(width * K)))
    else:
        d.rounded_rectangle(box, radius=r * K, fill=255)
    return np.asarray(im, dtype=np.float32) / 255.0


def gradient(t, stops):
    """stops: [(offset, rgb, alpha)] -> (rgb HxWx3, alpha HxW)."""
    t = np.clip(t, 0.0, 1.0)
    offs = np.array([s[0] for s in stops], dtype=np.float32)
    rgb = np.stack([np.interp(t, offs, [s[1][c] for s in stops]) for c in range(3)], axis=-1)
    a = np.interp(t, offs, [s[2] for s in stops])
    return rgb.astype(np.float32), a.astype(np.float32)


def linear_t(x0, y0, x1, y1):
    dx, dy = x1 - x0, y1 - y0
    return ((XX - x0) * dx + (YY - y0) * dy) / (dx * dx + dy * dy)


class Canvas:
    def __init__(self):
        self.rgb = np.zeros((S, S, 3), np.float32)  # premultiplicado
        self.a = np.zeros((S, S), np.float32)

    def over(self, rgb, alpha):
        rgb = np.broadcast_to(np.asarray(rgb, np.float32), (S, S, 3))
        alpha = np.clip(alpha, 0, 1)
        inv = 1.0 - alpha
        self.rgb = rgb * alpha[..., None] + self.rgb * inv[..., None]
        self.a = alpha + self.a * inv

    def image(self):
        a = np.clip(self.a, 0, 1)
        prem = np.clip(self.rgb, 0, 1)
        arr = np.dstack([prem, a[..., None]])
        return Image.fromarray((arr * 255 + 0.5).astype(np.uint8), "RGBa")


def render():
    c = Canvas()
    x0, y0, x1, y1, r = SQUIRCLE
    sq = rrect_mask(x0, y0, x1, y1, r)

    # Fondo: #0B1221 → #172554 → #1D4ED8 en diagonal.
    bg, _ = gradient(linear_t(96, 16, 416, 496),
                     [(0, hex_rgb("0B1221"), 1), (0.5, hex_rgb("172554"), 1), (1, hex_rgb("1D4ED8"), 1)])
    c.over(bg, sq)

    # Destello radial cian arriba a la derecha.
    dist = np.hypot(XX - 408, YY - 88) / 300.0
    cyan = hex_rgb("22D3EE")
    _, ga = gradient(dist, [(0, cyan, 0.42), (0.55, cyan, 0.10), (1, cyan, 0.0)])
    c.over(cyan, ga * sq)

    # Filo interior sutil.
    c.over(hex_rgb("FFFFFF"), rrect_mask(9.5 - 1.5, 9.5 - 1.5, 502.5 + 1.5, 502.5 + 1.5, 116, width=3) * 0.10 * sq)

    # Halo difuso bajo el emblema.
    halo = np.maximum(poly_mask(SHEET_L_FULL), poly_mask(SHEET_R))
    halo_im = Image.fromarray((halo * 255).astype(np.uint8), "L").filter(ImageFilter.GaussianBlur(18 * K))
    c.over(cyan, np.asarray(halo_im, np.float32) / 255.0 * 0.35 * sq)

    ml, mr = poly_mask(SHEET_L), poly_mask(SHEET_R)
    tv = (YY - 130) / (378 - 130)

    # Plano derecho: cian luminoso.
    rgb, a = gradient(tv, [(0, hex_rgb("67E8F9"), 0.95), (1, hex_rgb("22D3EE"), 0.50)])
    c.over(rgb, a * mr)
    # Plano izquierdo: hoja vítrea.
    rgb, a = gradient(tv, [(0, hex_rgb("FFFFFF"), 0.95), (1, hex_rgb("BFDBFE"), 0.55)])
    c.over(rgb, a * ml)
    # Núcleo del prisma (intersección).
    c.over(hex_rgb("ECFEFF"), ml * mr * 0.85)
    # Pliegue de la hoja.
    c.over(hex_rgb("A5F3FC"), poly_mask(FOLD))
    # Brillo del borde superior.
    top = ((YY >= 130) & (YY <= 133)).astype(np.float32)
    c.over(hex_rgb("FFFFFF"), top * ((XX >= 276) & (XX <= 384)) * 0.9)
    c.over(hex_rgb("FFFFFF"), top * ((XX >= 128) & (XX <= 204)))
    return c.image()


def resized(master, n):
    im = master.resize((n, n), Image.LANCZOS).convert("RGBA")
    if n <= 48:  # recuperar nitidez en tamaños de barra de tareas / explorador
        im = im.filter(ImageFilter.UnsharpMask(radius=0.6, percent=60, threshold=0))
    return im


def png_bytes(im):
    buf = io.BytesIO()
    im.save(buf, "PNG", optimize=True)
    return buf.getvalue()


def ico_bytes(master, sizes):
    """ICO con cada tamaño como PNG RGBA embebido (válido desde Windows Vista)."""
    imgs = [png_bytes(resized(master, s)) for s in sizes]
    out = struct.pack("<HHH", 0, 1, len(sizes))
    off = 6 + 16 * len(sizes)
    for s, d in zip(sizes, imgs):
        out += struct.pack("<BBBBHHII", s % 256, s % 256, 0, 0, 1, 32, len(d), off)
        off += len(d)
    return out + b"".join(imgs)


def main():
    master = render()
    for name, n in [("32x32.png", 32), ("128x128.png", 128), ("128x128@2x.png", 256), ("icon.png", 512)]:
        with open(os.path.join(HERE, name), "wb") as f:
            f.write(png_bytes(resized(master, n)))
    with open(os.path.join(HERE, "icon.ico"), "wb") as f:
        f.write(ico_bytes(master, [16, 24, 32, 48, 64, 128, 256]))
    print("iconos generados en", HERE)


if __name__ == "__main__":
    main()
