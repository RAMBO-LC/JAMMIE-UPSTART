"""Render original, captioned reaction GIFs locally. Only fixed editorial text enters a frame."""
from functools import lru_cache
from io import BytesIO
import math
from pathlib import Path

CAPTIONS = (
    ("Group chat: just browsing.", "Me: already packed."),
    ("Packing light this time.", "The snacks need their own bag."),
    ("Calendar: one free weekend.", "Brain: expedition mode."),
    ("DDLJ train scene loading...", "Hero abhi chai ki line mein hai."),
    ("Trip ka budget: indie film.", "Meri entry: full K3G."),
    ("ZNMD road trip ready!", "Teen dost. Ek driving licence."),
)
ASSETS = Path(__file__).resolve().parent / "assets"


def filmy_scene(draw, index, frame):
    phase = frame * math.tau / 12
    if index == 3:
        # A train rolls past the hero's very stationary cup of chai.
        shift = frame * 4
        draw.rectangle((0, 44, 287, 86), fill="#1a5856")
        draw.rectangle((0, 79, 287, 83), fill="#e6b15b")
        for x in range(-48, 336, 48):
            left = x - shift
            draw.rounded_rectangle((left, 49, left+31, 70), 4, fill="#acd4c8", outline="#163c40")
            draw.line((left+15, 50, left+15, 69), fill="#365e60", width=2)
        draw.ellipse((104, 109, 182, 116), fill="#bf906e")
        draw.arc((156, 83, 177, 104), 245, 105, fill="#993e2c", width=4)
        draw.polygon([(117, 82), (163, 82), (156, 111), (123, 111)], fill="#b55439")
        draw.ellipse((117, 78, 163, 87), fill="#63372e", outline="#dc9064", width=2)
        for x in (132, 146):
            bend = round(3 * math.sin(phase))
            draw.line([(x, 77), (x+bend, 72), (x-bend, 66)], fill="#fff6db", width=2)
    elif index == 4:
        # A tiny traveller gets a red-carpet entrance and a wind machine.
        draw.polygon([(84, 119), (127, 75), (161, 75), (204, 119)], fill="#bc364c")
        for x in (42, 246):
            swing = round(8 * math.sin(phase))
            draw.polygon([(x, 39), (124+swing, 114), (164+swing, 114)], fill="#e8c5a8")
        draw.rounded_rectangle((131, 77, 157, 101), 7, fill="#21344a")
        draw.ellipse((134, 57, 155, 79), fill="#ac694b")
        draw.pieslice((132, 53, 156, 75), 160, 350, fill="#352839")
        draw.line((136, 99, 133, 111), fill="#21344a", width=5)
        draw.line((152, 99, 156, 111), fill="#21344a", width=5)
        wave = round(6 * math.sin(phase))
        draw.polygon([(151, 79), (172, 74+wave), (195, 68-wave), (177, 83+wave),
                      (154, 86)], fill="#d94150")
    else:
        # Three friends in one little convertible, with the hills going by.
        draw.polygon([(0, 91), (59, 47), (91, 71), (134, 39), (206, 88),
                      (245, 54), (287, 83), (287, 101), (0, 101)], fill="#80aa97")
        draw.rectangle((0, 101, 287, 120), fill="#42545b")
        for x in range(-36, 324, 36):
            left = x - frame * 3
            draw.line((left, 115, left+14, 115), fill="#eec689", width=2)
        for x, skin in zip((119, 140, 160), ("#b86e49", "#d79869", "#88543e")):
            draw.ellipse((x-6, 72, x+6, 85), fill=skin)
            draw.arc((x-7, 70, x+7, 82), 160, 355, fill="#332e39", width=4)
        draw.polygon([(96, 85), (164, 85), (174, 76), (180, 86), (194, 90),
                      (192, 101), (100, 101)], fill="#cd5340")
        for x in (114, 174):
            draw.ellipse((x-7, 94, x+7, 108), fill="#26343e")
            draw.ellipse((x-3, 98, x+3, 104), fill="#e7c597")


@lru_cache(maxsize=len(CAPTIONS))
def render(index):
    if not 0 <= index < len(CAPTIONS):
        raise ValueError("Unknown reaction")
    try:
        from PIL import Image, ImageDraw, ImageFont
        font = ImageFont.load_default(size=16)
    except (ImportError, TypeError):
        return (ASSETS / f"meme-{index}.gif").read_bytes()
    top, bottom = CAPTIONS[index]
    frames = []
    ink = "#233345"
    for frame in range(12):
        phase = frame * math.tau / 12
        canvas = Image.new("RGB", (288, 156), ("#f5ebcd", "#deeeed", "#ffe3d6", "#f4dab8", "#f8e3d0", "#f6e0b0")[index])
        draw = ImageDraw.Draw(canvas)
        draw.text((144, 16), top, fill=ink, anchor="mm", font=font)
        draw.text((144, 137), bottom, fill=ink, anchor="mm", font=font)
        if index >= 3:
            filmy_scene(draw, index, frame)
            frames.append(canvas)
            continue
        draw.line((35, 111, 253, 111), fill="#a4ada8", width=2)
        x = 152 + round(7 * math.sin(phase))
        y = round(3 * abs(math.cos(phase)))
        # A duck hauls a wheeled suitcase across the frame.
        draw.line((x-39, 88-y, x-13, 75-y), fill=ink, width=3)
        draw.rounded_rectangle((x-82, 77, x-35, 104), radius=5, fill="#187d78", outline=ink, width=2)
        for wheel in (x-73, x-44):
            draw.ellipse((wheel-4, 101, wheel+4, 109), fill=ink)
        for leg, stride in ((x-9, 1), (x+8, -1)):
            foot = leg + round(stride * 5 * math.cos(phase))
            draw.line((leg, 94-y, foot, 107, foot+7, 107), fill="#be6029", width=3)
        draw.ellipse((x-26, 66-y, x+21, 97-y), fill="#f6bc45", outline=ink, width=2)
        draw.ellipse((x+1, 46-y, x+30, 76-y), fill="#ffd15a", outline=ink, width=2)
        draw.polygon([(x+28,59-y),(x+42,64-y),(x+28,68-y)], fill="#e87537", outline=ink)
        draw.ellipse((x+20,55-y,x+23,58-y),fill=ink)
        draw.arc((x-21,66-y,x+8,88-y),20,160,fill=ink,width=2)
        frames.append(canvas)
    output = BytesIO()
    frames[0].save(output, format="GIF", save_all=True, append_images=frames[1:],
                   duration=90, loop=1, disposal=2)
    return output.getvalue()
