"""Draws the power-up icons (48x48, from 24x24 pixel grids) into assets/resources/textures/pickups."""
import sys
from PIL import Image

C = dict(K=(46, 34, 36), Y=(255, 212, 64), y=(226, 160, 30), W=(255, 255, 255), R=(232, 60, 72), r=(170, 34, 54),
         P=(255, 150, 160), S=(196, 204, 214), s=(130, 140, 156), B=(72, 150, 240), b=(40, 96, 190),
         G=(120, 214, 96), g=(60, 150, 70))

GRIDS = {
    'power_star': [
        "........................",
        "...........KK...........",
        "..........KYYK..........",
        "..........KYYK..........",
        ".........KYYYYK.........",
        ".........KYWYYK.........",
        "..KKKKKKKKYWYYKKKKKKKK..",
        ".KYYYYYYYYYWYYYYYYYYYYK.",
        ".KYYYYWWWWWYYYYYYYYYyyK.",
        "..KYYYYYYYYYYYYYYYYyyK..",
        "...KKYYYYYYYYYYYYYyKK...",
        ".....KYYYYYYYYYYYyK.....",
        "......KYYYYYYYYYyK......",
        "......KYYYYYYYYYyK......",
        ".....KYYYYYYYYYYyyK.....",
        ".....KYYYYYyyYYYYyK.....",
        "....KYYYYyyKKyyYYyyK....",
        "....KYYYyKK..KKyYyyK....",
        "...KYYyKK......KKyyyK...",
        "...KyyK..........KyyK...",
        "...KKK............KKK...",
        "........................",
        "........................",
        "........................",
    ],
    'power_magnet': [
        "........................",
        "........................",
        "..KKKKKK........KKKKKK..",
        "..KWWSSK........KWWSSK..",
        "..KSSSsK........KSSSsK..",
        "..KKKKKK........KKKKKK..",
        "..KRRRrK........KRRRrK..",
        "..KRPRrK........KRPRrK..",
        "..KRPRrK........KRPRrK..",
        "..KRPRrK........KRPRrK..",
        "..KRPRrK........KRPRrK..",
        "..KRPRrK........KRPRrK..",
        "..KRPRrKK......KKRRRrK..",
        "..KRPRRrKK....KKRRRRrK..",
        "..KRRPRRrKKKKKKRRRRrrK..",
        "...KRRPRRRrrrrRRRRrrK...",
        "...KRRRPPRRRRRRRRrrrK...",
        "....KRRRRRRRRRRRrrrK....",
        ".....KKRRRRRRRRrrKK.....",
        ".......KKrrrrrrKK.......",
        ".........KKKKKK.........",
        "........................",
        "........................",
        "........................",
    ],
    'power_double': [
        "........................",
        "......KKKKKKKKKKKK......",
        "....KKBBBBBBBBBBBBKK....",
        "...KBBBBBBBBBBBBBBBBK...",
        "..KBBBBBBBBBBBBBBBBBbK..",
        "..KBBBBBBBBBBBBBBBBBbK..",
        ".KBBBBBBBBBBBWWWWBBBBbK.",
        ".KBBBBBBBBBBWWBBWWBBBbK.",
        ".KBBWWBBWWBBBBBBWWBBBbK.",
        ".KBBWWBBWWBBBBBBWWBBBbK.",
        ".KBBBWWWWBBBBBBWWBBBBbK.",
        ".KBBBBWWBBBBBBWWBBBBBbK.",
        ".KBBBWWWWBBBBWWBBBBBBbK.",
        ".KBBWWBBWWBBWWBBBBBBBbK.",
        ".KBBWWBBWWBBWWWWWWBBBbK.",
        ".KBBBBBBBBBBWWWWWWBBBbK.",
        ".KBBBBBBBBBBBBBBBBBBbbK.",
        "..KBBBBBBBBBBBBBBBBbbK..",
        "..KBBBBBBBBBBBBBBBbbbK..",
        "...KbbBBBBBBBBBBbbbbK...",
        "....KKbbbbbbbbbbbbKK....",
        "......KKKKKKKKKKKK......",
        "........................",
        "........................",
    ],
    'power_heart': [
        "........................",
        "........................",
        "....KKKKK......KKKKK....",
        "...KRRRRRK....KRRRRRK...",
        "..KRRPPRRRK..KRRRRRRRK..",
        ".KRRPPRRRRRKKRRRRRRRRrK.",
        ".KRPPRRRRRRRRRRRRRRRRrK.",
        ".KRPRRRRRRRRRRRRRRRRRrK.",
        ".KRRRRRRRRRRRRRRRRRRRrK.",
        ".KRRRRRRRRRRRRRRRRRRrrK.",
        ".KRRRRRRRRRRRRRRRRRRrrK.",
        "..KRRRRRRRRRRRRRRRRrrK..",
        "...KRRRRRRRRRRRRRRrrK...",
        "....KRRRRRRRRRRRRrrK....",
        ".....KRRRRRRRRRRrrK.....",
        "......KRRRRRRRRrrK......",
        ".......KRRRRRRrrK.......",
        "........KRRRRrrK........",
        ".........KRRrrK.........",
        "..........KrrK..........",
        "...........KK...........",
        "........................",
        "........................",
        "........................",
    ],
}

out = sys.argv[1]
sheet = Image.new('RGBA', (48 * len(GRIDS) * 4, 48 * 4), (90, 110, 90, 255))
for i, (name, rows) in enumerate(GRIDS.items()):
    assert len(rows) == 24 and all(len(r) == 24 for r in rows), name
    im = Image.new('RGBA', (48, 48), (0, 0, 0, 0))
    for y, row in enumerate(rows):
        for x, ch in enumerate(row):
            if ch == '.':
                continue
            for a in range(2):
                for b in range(2):
                    im.putpixel((x * 2 + a, y * 2 + b), C[ch] + (255,))
    im.save(f'{out}/{name}.png')
    sheet.alpha_composite(im.resize((192, 192), Image.NEAREST), (i * 192, 0))
if len(sys.argv) > 2:
    sheet.save(sys.argv[2])
