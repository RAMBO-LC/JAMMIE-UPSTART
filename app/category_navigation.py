from html import escape
from urllib.parse import urlencode


def category_navigation(catalog):
    products = {item["id"]: item for item in catalog}
    images = {
        "Bungee": products["bungy"]["image"],
        "Rafting": products["raft"]["image"],
        "Paragliding": products["glide"]["image"],
        "Hot Air Balloon": "nav-balloon-photo",
        "Zipline": "nav-zipline-photo",
    }
    for item in catalog:
        images.setdefault(item["category"], item["image"])
    links = []
    for category, image in images.items():
        query = urlencode({"category": category})
        links.append(f'<a href="/#explore?{query}"><img src="/assets/{escape(image)}.webp" width="34" height="34" alt="">{escape(category)}</a>')
    return ('<nav id="shortcuts" aria-label="Adventure experiences">' + "".join(links) + '</nav>').encode()
