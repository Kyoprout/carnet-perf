#!/usr/bin/env python3
"""Génère les icônes PNG de la PWA sans dépendance externe (zlib + struct).

Dessine un ballon de basket orange sur fond parquet sombre, avec anticrénelage
par suréchantillonnage 2x. Sorties dans ../icons/.
"""
import math
import os
import struct
import zlib

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, "..", "icons"))

BG = (0x0A, 0x0F, 0x0C)      # #0A0F0C fond "dark forest"
BALL = (0x4A, 0xDE, 0x80)    # #4ADE80 vert menthe (accent de l'app)
SEAM = (0x0A, 0x0F, 0x0C)    # coutures = couleur du fond


def color_at(px, py, S, frac):
    """Couleur (r,g,b) du point (px,py) dans une image SxS suréchantillonnée."""
    cx = cy = S / 2.0
    R = frac * S
    dx, dy = px - cx, py - cy
    d = math.hypot(dx, dy)
    if d > R:
        return BG
    tt = 0.05 * R  # demi-épaisseur des coutures
    # couture verticale et horizontale (la croix)
    if abs(dx) < tt or abs(dy) < tt:
        return SEAM
    # deux coutures courbes latérales bombées vers l'extérieur : "( )"
    off = 1.30 * R
    ar = 1.70 * R
    # couture gauche "(" : arc d'un cercle centré à droite
    if abs(math.hypot(px - (cx + off), dy) - ar) < tt:
        return SEAM
    # couture droite ")" : arc d'un cercle centré à gauche
    if abs(math.hypot(px - (cx - off), dy) - ar) < tt:
        return SEAM
    return BALL


def build(N, frac):
    """Construit les lignes RGB (bytes) d'une icône NxN, suréchantillonnée 2x."""
    S = N * 2
    rows = []
    for y in range(N):
        row = bytearray()
        for x in range(N):
            r = g = b = 0
            for sy in (0, 1):
                for sx in (0, 1):
                    c = color_at(x * 2 + sx + 0.5, y * 2 + sy + 0.5, S, frac)
                    r += c[0]; g += c[1]; b += c[2]
            row += bytes((r // 4, g // 4, b // 4))
        rows.append(bytes(row))
    return rows


def write_png(path, N, rows):
    def chunk(typ, data):
        return (struct.pack(">I", len(data)) + typ + data
                + struct.pack(">I", zlib.crc32(typ + data) & 0xFFFFFFFF))
    raw = bytearray()
    for row in rows:
        raw.append(0)          # filtre "none"
        raw.extend(row)
    ihdr = struct.pack(">IIBBBBB", N, N, 8, 2, 0, 0, 0)  # 8 bits, RGB
    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n")
        f.write(chunk(b"IHDR", ihdr))
        f.write(chunk(b"IDAT", zlib.compress(bytes(raw), 9)))
        f.write(chunk(b"IEND", b""))


def main():
    os.makedirs(OUT, exist_ok=True)
    # "any" : ballon large ; "maskable" : plus de marge (zone de sécurité).
    targets = [
        ("icon-192.png", 192, 0.38),
        ("icon-512.png", 512, 0.38),
        ("icon-180.png", 180, 0.38),
        ("icon-maskable-192.png", 192, 0.30),
        ("icon-maskable-512.png", 512, 0.30),
    ]
    for name, N, frac in targets:
        write_png(os.path.join(OUT, name), N, build(N, frac))
        print("écrit", name)


if __name__ == "__main__":
    main()
