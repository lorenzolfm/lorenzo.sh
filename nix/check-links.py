"""Every link, script, style, font and image on the site that points inside it exists."""

import re
import sys
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urljoin, urlsplit


class Page(HTMLParser):
    def __init__(self, text):
        super().__init__()
        self.base, self.ids, self.links = "", set(), []
        self.feed(text)

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if attrs.get("id"):
            self.ids.add(attrs["id"])
        if tag == "a" and attrs.get("name"):
            self.ids.add(attrs["name"])
        if tag == "base":
            self.base = attrs.get("href") or ""
            return
        self.links += [attrs[name] for name in ("href", "src") if attrs.get(name)]


root = Path(sys.argv[1])
pages = {path: Page(path.read_text()) for path in sorted(root.rglob("*.html"))}
broken, checked = [], 0
for path, page in pages.items():
    here = "http://site/" + path.relative_to(root).as_posix()
    for link in page.links:
        url = urlsplit(urljoin(urljoin(here, page.base), link))
        if url.scheme != "http" or url.netloc != "site":
            continue
        checked += 1
        target = root / unquote(url.path).lstrip("/")
        if target.is_dir():
            target /= "index.html"
        fragment = unquote(url.fragment)
        if not target.is_file():
            broken.append(f"{path.relative_to(root)}: {link} does not exist")
        elif fragment and target in pages and fragment not in pages[target].ids:
            broken.append(f"{path.relative_to(root)}: {link} names no heading")
for path in sorted(root.rglob("*.css")):
    for link in re.findall(r"""url\(["']?([^"')]+)""", path.read_text()):
        if link.startswith("data:"):
            continue
        checked += 1
        if not (path.parent / unquote(link)).is_file():
            broken.append(f"{path.relative_to(root)}: {link} does not exist")
print("\n".join(broken) or f"{checked} links in {len(pages)} pages and the styles")
sys.exit(bool(broken) or not checked)
