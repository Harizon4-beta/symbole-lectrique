"""Encodeur DDS BC3 (DXT5) minimal, avec mipmaps."""
import struct
import numpy as np


def _bc3(img):
    h, w = img.shape[:2]
    b = img.reshape(h // 4, 4, w // 4, 4, 4).transpose(0, 2, 1, 3, 4).reshape(-1, 16, 4).astype(np.float32)
    n = len(b)
    out = np.zeros((n, 16), np.uint8)
    a = b[:, :, 3]
    a0, a1 = a.max(1), a.min(1)
    f = np.where((a0 > a1)[:, None], (a0[:, None] - a) / np.maximum(a0 - a1, 1e-6)[:, None], 0)
    q = np.rint(f * 7).astype(int)
    code = np.array([0, 2, 3, 4, 5, 6, 7, 1])[q].astype(np.uint64)
    bits = np.zeros(n, np.uint64)
    for i in range(16):
        bits |= code[:, i] << np.uint64(3 * i)
    out[:, 0], out[:, 1] = a0, a1
    for i in range(6):
        out[:, 2 + i] = (bits >> np.uint64(8 * i)) & np.uint64(255)
    c = b[:, :, :3]
    mean = c.mean(1, keepdims=True)
    d = c - mean
    cov = np.einsum("nij,nik->njk", d, d)
    axis = np.linalg.eigh(cov)[1][:, :, 2]
    t = np.einsum("nij,nj->ni", d, axis)
    e0 = np.clip(mean[:, 0] + axis * t.max(1)[:, None], 0, 255)
    e1 = np.clip(mean[:, 0] + axis * t.min(1)[:, None], 0, 255)

    def to565(e):
        r, g, bl = (np.rint(e[:, i] / 255 * m).astype(int) for i, m in enumerate((31, 63, 31)))
        return (r << 11) | (g << 5) | bl, np.stack([r * 255 / 31, g * 255 / 63, bl * 255 / 31], 1)
    p0, r0 = to565(e0)
    p1, r1 = to565(e1)
    sw = p0 < p1
    p0, p1 = np.where(sw, p1, p0), np.where(sw, p0, p1)
    r0, r1 = np.where(sw[:, None], r1, r0), np.where(sw[:, None], r0, r1)
    pal = np.stack([r0, r1, (2 * r0 + r1) / 3, (r0 + 2 * r1) / 3], 1)
    idx = ((c[:, :, None] - pal[:, None]) ** 2).sum(3).argmin(2).astype(np.uint32)
    idx[p0 == p1] = 0
    ib = np.zeros(n, np.uint32)
    for i in range(16):
        ib |= idx[:, i] << np.uint32(2 * i)
    for k, v in ((8, p0), (10, p1)):
        out[:, k], out[:, k + 1] = v & 255, v >> 8
    for i in range(4):
        out[:, 12 + i] = (ib >> np.uint32(8 * i)) & 255
    return out.tobytes()


def write(path, img):
    h, w = img.shape[:2]
    levels, cur = [], img.astype(np.float32)
    while True:
        ch, cw = cur.shape[:2]
        pad = np.pad(cur, ((0, -ch % 4), (0, -cw % 4), (0, 0)), "edge")
        levels.append(_bc3(pad))
        if ch == 1 and cw == 1:
            break
        if ch > 1:
            cur = (cur[0::2] + cur[1::2]) / 2
        if cw > 1:
            cur = (cur[:, 0::2] + cur[:, 1::2]) / 2
    hdr = struct.pack("<4s7I44x", b"DDS ", 124, 0xA1007, h, w, len(levels[0]), 0, len(levels))
    hdr += struct.pack("<2I4s5I", 32, 4, b"DXT5", 0, 0, 0, 0, 0) + struct.pack("<5I", 0x401008, 0, 0, 0, 0)
    assert len(hdr) == 128
    with open(path, "wb") as fh:
        fh.write(hdr + b"".join(levels))
