"""Builds the static site in ./site from ./templates.

Each page in templates/pages/ starts with three lines:
  title: ...
  desc: ...
  key: ...   (which menu item to highlight)
followed by a line with --- and then the page body.
Run:  python3 build.py
"""
from pathlib import Path

ROOT = Path(__file__).parent
T = ROOT / "templates"
OUT = ROOT / "site"

PAGES = {
    "home.html": "index.html",
    "events.html": "events/index.html",
    "jobs.html": "jobs/index.html",
    "guides.html": "guides/index.html",
    "moving.html": "moving-to-taipei/index.html",
    "about.html": "about/index.html",
    "contact.html": "contact/index.html",
}

layout = (T / "layout.html").read_text()
header = (T / "header.html").read_text()
footer = (T / "footer.html").read_text()

for src, dst in PAGES.items():
    raw = (T / "pages" / src).read_text()
    meta_part, body = raw.split("\n---\n", 1)
    meta = dict(line.split(": ", 1) for line in meta_part.strip().splitlines())
    html = (layout.replace("{{header}}", header)
                  .replace("{{footer}}", footer)
                  .replace("{{title}}", meta["title"])
                  .replace("{{desc}}", meta["desc"])
                  .replace("{{key}}", meta.get("key", ""))
                  .replace("{{body}}", body))
    out = OUT / dst
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(html)
    print("built", dst)
