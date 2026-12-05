"""Render original, captioned reaction GIFs locally. Only fixed editorial text enters a frame."""
from functools import lru_cache
from io import BytesIO
import math
from pathlib import Path

CAPTIONS = (
    ("Group chat: just browsing.", "Me: already packed."),
    ("Packing light this time.", "The snacks need their own bag."),
    ("Calendar: one free weekend.", "Brain: expedition mode."),
)
ASSETS = Path(__file__).resolve().parent / "assets"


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
        canvas = Image.new("RGB", (288, 156), ("#f5ebcd", "#deeeed", "#ffe3d6")[index])
        draw = ImageDraw.Draw(canvas)
        draw.text((144, 16), top, fill=ink, anchor="mm", font=font)
        draw.text((144, 137), bottom, fill=ink, anchor="mm", font=font)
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
