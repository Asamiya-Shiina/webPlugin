#!/usr/bin/env python3
"""生成浏览器扩展图标（16/48/128 PNG），仅使用 Python 标准库"""
import zlib
import struct
import math
import os


def chunk(tag, data):
    """生成 PNG chunk"""
    return struct.pack('>I', len(data)) + tag + data + struct.pack('>I', zlib.crc32(tag + data) & 0xffffffff)


def write_png(path, size, pixel_fn):
    """写入 PNG 文件，4x 超采样抗锯齿"""
    S = size * 4  # 超采样
    raw = bytearray()

    for y in range(S):
        raw.append(0)  # PNG filter: None
        for x in range(S):
            # 超采样坐标映射回原图标坐标
            r, g, b, a = pixel_fn(x / 4.0 + 0.125, y / 4.0 + 0.125)
            raw += bytes((r, g, b, a))

    # 下采样到目标尺寸
    down = bytearray()
    for y in range(size):
        down.append(0)
        for x in range(size):
            sr, sg, sb, sa = 0, 0, 0, 0
            for dy in range(4):
                for dx in range(4):
                    idx = (y * 4 + dy) * (S * 4 + 1) + (x * 4 + dx) * 4 + 1
                    sr += raw[idx]
                    sg += raw[idx + 1]
                    sb += raw[idx + 2]
                    sa += raw[idx + 3]
            down += bytes((sr // 16, sg // 16, sb // 16, sa // 16))

    ihdr = struct.pack('>IIBBBBB', size, size, 8, 6, 0, 0, 0)
    png_data = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', ihdr) + chunk(b'IDAT', zlib.compress(bytes(down), 9)) + chunk(b'IEND', b'')

    with open(path, 'wb') as f:
        f.write(png_data)


def sd_round_box(px, py, bx, by, r):
    """圆角矩形 SDF"""
    qx = abs(px) - bx + r
    qy = abs(py) - by + r
    return min(max(qx, qy), 0.0) + math.hypot(max(qx, 0.0), max(qy, 0.0)) - r


def make_pixel(size):
    """生成像素函数：蓝紫渐变背景 + 白色气泡 + 三点"""
    def pixel(x, y):
        # 背景：圆角方块，蓝紫渐变
        d = sd_round_box(x - size / 2, y - size / 2, size * 0.46, size * 0.46, size * 0.22)
        alpha = max(0.0, min(1.0, 0.5 - d))
        t = y / size
        br = int(58 + (150 - 58) * t)
        bg = int(110 + (72 - 110) * t)
        bb = 255

        # 白色对话气泡
        db = sd_round_box(x - size * 0.5, y - size * 0.42, size * 0.30, size * 0.20, size * 0.10)
        bubble = max(0.0, min(1.0, 0.5 - db))

        # 气泡尾巴（简化为三角区域）
        tail = 1.0 if (size * 0.32 < x < size * 0.44 and size * 0.60 < y < size * 0.72) else 0.0
        white = max(bubble, tail)

        # 三个圆点（使用背景色）
        dot = 0.0
        for cx in (0.36, 0.50, 0.64):
            dd = math.hypot(x - size * cx, y - size * 0.42)
            dot = max(dot, max(0.0, min(1.0, (size * 0.045 - dd) * 2)))

        # 合成
        r = br * (1 - white) + 255 * white
        g = bg * (1 - white) + 255 * white
        b = bb * (1 - white) + 255 * white

        r = r * (1 - dot) + br * dot
        g = g * (1 - dot) + bg * dot
        b = b * (1 - dot) + bb * dot

        return int(r), int(g), int(b), int(255 * alpha)

    return pixel


if __name__ == '__main__':
    os.makedirs('icons', exist_ok=True)

    for size in (16, 48, 128):
        path = f'icons/{size}.png'
        print(f'生成 {path}...')
        write_png(path, size, make_pixel(size))

    print('✓ 图标生成完成')
