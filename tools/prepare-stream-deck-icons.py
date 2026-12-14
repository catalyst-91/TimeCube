from pathlib import Path
import struct
import zlib

root = Path(__file__).resolve().parents[1]
assets = root / 'integrations/stream-deck/com.boothproductions.timecube.sdPlugin/assets'
assets.mkdir(exist_ok=True)

def chunk(kind, payload):
    return struct.pack('>I', len(payload)) + kind + payload + struct.pack('>I', zlib.crc32(kind + payload))

def icon(name, size, solid):
    pixels = bytearray()
    for y in range(size):
        pixels.append(0)
        for x in range(size):
            distance = abs((x + 0.5) / size - 0.5) + abs((y + 0.5) / size - 0.5)
            if 0.27 < distance < 0.37:
                color = (105, 215, 239, 255) if solid else (255, 255, 255, 255)
            else:
                color = (16, 19, 24, 255) if solid else (0, 0, 0, 0)
            pixels.extend(color)
    header = struct.pack('>IIBBBBB', size, size, 8, 6, 0, 0, 0)
    png = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', header) + chunk(b'IDAT', zlib.compress(pixels)) + chunk(b'IEND', b'')
    (assets / f'{name}.png').write_bytes(png)

for file, side, solid in [('action', 20, False), ('category', 28, False), ('key', 72, True), ('plugin', 256, True)]:
    icon(file, side, solid)
    icon(f'{file}@2x', side * 2, solid)
