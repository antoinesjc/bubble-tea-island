"""Builds the static site in ./site from ./templates and ./content.

Pages: each file in templates/pages/ starts with three lines
  title: ...
  desc: ...
  key: ...   (which menu item to highlight)
followed by a line with --- and then the page body.

Guides: each file in content/guides/*.md starts with meta lines
  title / desc / cat (study, life, work, moving) / date / short (repeatable)
then --- and the article in a small markdown dialect:
  ## heading, ### subheading, paragraphs, "- " and "1. " lists,
  ![alt](src "caption"), [text](url), **bold**, *italic*,
  | table | rows  (first row is the header),
  !tip / !note / !warn text   (callouts),
  !list Title  followed by "- " lines   (checklist box).
A guide's URL is /guides/<file name without the trailing -NN>/.

Run:  python3 build.py
"""
import os, html, json, math, re
from urllib.parse import quote
from datetime import date
from pathlib import Path

ROOT = Path(__file__).parent
T = ROOT / "templates"
OUT = ROOT / "site"
SITE = "https://www.bubbleteaisland.com"

PAGES = {
    "home.html": "index.html",
    "events.html": "events/index.html",
    "jobs.html": "jobs/index.html",
    "guides.html": "guides/index.html",
    "moving.html": "moving-to-taipei/index.html",
    "about.html": "about/index.html",
    "contact.html": "contact/index.html",
    "privacy.html": "privacy/index.html",
    "terms.html": "event-terms/index.html",
    "directory.html": "taiwan-organisations-directory/index.html",
    "organisers.html": "taipei-event-organisers/index.html",
    "links.html": "links/index.html",
    "fireworks.html": "taipei-101-fireworks/index.html",
    "faq.html": "faq/index.html",
    "visa.html": "visa-finder/index.html",
    "404.html": "404.html",
}
CATS = {"moving": "Moving and visas", "work": "Work and career", "study": "Study and Mandarin", "life": "Daily life"}
START_HERE = ["taiwan-digital-nomad-visa-a-great-way-to-stay-longer-in-taiwan",
              "how-i-d-actually-go-about-finding-a-job-in-taiwan",
              "networking-in-taiwan-where-to-start-and-where-to-go"]
ODOO = "https://www.bubbleteaisland.com"

layout = (T / "layout.html").read_text()
header = (T / "header.html").read_text()
footer = (T / "footer.html").read_text()
esc = lambda s: html.escape(s, quote=True)


# ---------- markdown ----------
def inline(s):
    s = esc(s).replace("&#x27;", "'")
    s = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", s)
    s = re.sub(r"(?<![\w*])\*(?!\s)(.+?)(?<!\s)\*(?![\w*])", r"<em>\1</em>", s)
    s = re.sub(r"\[([^\]]+)\]\(([^)\s]+)\)", lambda m: f'<a href="{m.group(2)}">{m.group(1)}</a>', s)
    return s

def slugify(s):
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")[:60]

EVENT_CTA = {
    "chinese-new-years-eve-dinner-2027": dict(title="Not going home for New Year's Eve? Spend it with us",
        text="Food, drinks, cultural activities and a little red envelope, with people from all over. Come alone or bring a friend.",
        meta=["Fri 5 Feb, 19:00", "Datong District", "NT$688"], poster="/media/poster/pmy1b8f3y1w9qc0y",
        until="2027-02-05T19:00:00+08:00", button="Get your ticket"),
}

def cta(kind, arg=""):
    """In-article animated call-to-action: !cta event <slug> | visa | events | newsletter"""
    if kind == "event":
        e = EVENT_CTA[arg]
        meta = "".join(f"<span>{esc(m)}</span>" for m in e["meta"])
        return (f'<aside class="xcta ev" data-until="{e["until"]}"><i class="lan l1"></i><i class="lan l2"></i><i class="lan l3"></i>'
                f'<span class="pst" style="background-image:url(\'{e["poster"]}\')" role="img" aria-label="Event poster"></span>'
                f'<div><h3>{esc(e["title"])}</h3><div class="meta">{meta}</div><p>{esc(e["text"])}</p>'
                f'<a class="pill" href="/our-events/{arg}/">{esc(e["button"])}</a></div></aside>')
    if kind == "visa":
        return ('<aside class="xcta vi"><div class="pp" aria-hidden="true"><div class="shadow"></div><div class="book"><div class="page"><div class="stamp">TAIWAN<small>APPROVED</small></div></div>'
                '<div class="cover"><div class="f"><b>PASSPORT</b><i></i><span></span></div><div class="bk"></div></div></div><em class="spark s1"></em><em class="spark s2"></em><em class="spark s3"></em></div>'
                '<div><h3>Which visa fits you?</h3><p>Pick why you\'re coming, answer two or three questions, and see the routes that fit, with the guide for each.</p>'
                '<a class="pill" href="/visa-finder/">Find your visa</a></div></aside>')
    if kind == "events":
        return ('<aside class="xcta ca"><div class="cal" aria-hidden="true"><span class="rings"></span><i><b>12</b></i><i class="flip"><b>11</b></i></div>'
                '<div><h3>What\'s on in Taipei this week</h3><p>Meetups, language exchanges, talks, parties and festivals, in one calendar that\'s updated every week.</p>'
                '<a class="pill" href="/events/">See this week\'s events</a></div></aside>')
    if kind == "newsletter":
        return ('<aside class="xcta nl"><div class="env" aria-hidden="true"><i></i><b></b></div>'
                '<div><h3>Get guides like this by email</h3><p>New guides, the best events in Taipei and who\'s hiring. Free, and you can leave any time.</p>'
                '<form data-subscribe><label class="sr" for="nl-in">Your email</label><input id="nl-in" name="email" type="email" placeholder="you@example.com" required autocomplete="email">'
                '<input type="text" name="website" tabindex="-1" autocomplete="off" class="hp" aria-hidden="true"><button class="pill" type="submit">Subscribe</button><div class="nlmsg" role="status"></div></form></div></aside>')
    raise ValueError("unknown cta " + kind)

def md(text):
    out, toc = [], []
    blocks = re.split(r"\n\s*\n", text.strip())
    for b in blocks:
        lines = b.strip().split("\n")
        first = lines[0]
        if first.startswith("## "):
            t = first[3:].strip(); i = slugify(t); toc.append((i, t))
            out.append(f'<h2 id="{i}">{inline(t)}</h2>')
        elif first.startswith("### "):
            t = first[4:].strip(); out.append(f'<h3 id="{slugify(t)}">{inline(t)}</h3>')
        elif re.match(r"!\[", first):
            m = re.match(r'!\[([^\]]*)\]\((\S+)(?:\s+"([^"]*)")?\)', first)
            alt, src, cap = m.group(1), m.group(2), m.group(3)
            fig = f'<img src="{esc(src)}" alt="{esc(alt)}" loading="lazy">'
            out.append(f"<figure>{fig}" + (f"<figcaption>{inline(cap)}</figcaption>" if cap else "") + "</figure>")
        elif re.match(r"!(tip|note|warn) ", first):
            kind, rest = first[1:].split(" ", 1)
            body = " ".join([rest] + lines[1:])
            out.append(f'<div class="call {kind}">{inline(body)}</div>')
        elif first.startswith("!cta "):
            parts = first.split()
            out.append(cta(parts[1], parts[2] if len(parts) > 2 else ""))
        elif first.startswith("!html "):
            name = first[6:].strip()
            out.append((T / "embeds" / f"{name}.html").read_text().replace("{{TAIPEI_MAP}}", (T / "embeds" / "taipei-map.json").read_text() if (T / "embeds" / "taipei-map.json").exists() else "{}"))
        elif first.startswith("!svg "):
            name, cap = (first[5:].split(" ", 1) + [""])[:2]
            svg = (T / "svg" / f"{name}.svg").read_text().strip()
            out.append(f'<figure class="dia">{svg}' + (f"<figcaption>{inline(cap)}</figcaption>" if cap else "") + "</figure>")
        elif first.startswith("!list"):
            title = first[5:].strip()
            items = "".join(f"<li>{inline(l[2:])}</li>" for l in lines[1:] if l.startswith("- "))
            out.append(f'<div class="box">' + (f'<b class="t">{inline(title)}</b>' if title else "") + f"<ul>{items}</ul></div>")
        elif first.startswith("|"):
            rows = [[c.strip() for c in l.strip().strip("|").split("|")] for l in lines]
            th = "".join(f"<th>{inline(c)}</th>" for c in rows[0])
            trs = "".join("<tr>" + "".join(f"<td>{inline(c)}</td>" for c in r) + "</tr>" for r in rows[1:])
            out.append(f'<div class="tablewrap"><table><thead><tr>{th}</tr></thead><tbody>{trs}</tbody></table></div>')
        elif all(re.match(r"- ", l) for l in lines):
            out.append("<ul>" + "".join(f"<li>{inline(l[2:])}</li>" for l in lines) + "</ul>")
        elif all(re.match(r"\d+\. ", l) for l in lines):
            out.append("<ol>" + "".join(f"<li>{inline(l.split('. ', 1)[1])}</li>" for l in lines) + "</ol>")
        else:
            out.append(f"<p>{inline(' '.join(l.strip() for l in lines))}</p>")
    return "\n".join(out), toc


# ---------- guides ----------
posts = {p[0]: p for p in json.loads((ROOT / "content/posts.json").read_text())}
guides = []
DRAFTS = os.environ.get("BTI_DRAFTS") == "1"
for f in sorted((ROOT / "content/guides").glob("*.md")) + (sorted((ROOT / "content/drafts").glob("*.md")) if DRAFTS else []):
    raw = f.read_text()
    meta_part, body = raw.split("\n---\n", 1)
    meta, short = {}, []
    for line in meta_part.strip().splitlines():
        k, v = line.split(": ", 1)
        if k == "short": short.append(v)
        else: meta[k] = v
    odoo_slug = f.stem
    slug = re.sub(r"-\d+$", "", odoo_slug)
    cover = meta.get("cover") or ("/web/image/" + posts[odoo_slug][3] if odoo_slug in posts else "")
    html_body, toc = md(body)
    words = len(re.sub(r"<[^>]+>", " ", html_body).split())
    guides.append(dict(meta, slug=slug, odoo=odoo_slug, short=short, body=html_body, toc=toc,
                       cover=cover, minutes=max(1, math.ceil(words / 220)), url=f"/guides/{slug}/"))
guides.sort(key=lambda g: g["date"], reverse=True)
by_slug = {g["slug"]: g for g in guides}

def card(g, extra=""):
    return (f'<a class="gc{extra}" data-c="{g["cat"]}" href="{g["url"]}"><span class="cov" style="background-image:url(\'{g["cover"]}\')"></span>'
            f'<span class="tx"><span class="cat">{CATS[g["cat"]]} · {g["minutes"]} min read</span><b>{esc(g["title"])}</b><span class="more">Read the guide</span></span></a>')

def nice_date(d):
    y, m, dd = map(int, d.split("-")); return date(y, m, dd).strftime("%-d %B %Y")

art_tpl = (T / "article.html").read_text()
for g in guides:
    related = [x for x in guides if x["cat"] == g["cat"] and x is not g] + [x for x in guides if x["cat"] != g["cat"]]
    tocl = "".join(f'<li><a href="#{i}">{inline(t)}</a></li>' for i, t in g["toc"])
    short = "".join(f"<li>{inline(s)}</li>" for s in g["short"])
    body = (art_tpl.replace("{{COVER}}", g["cover"]).replace("{{CAT}}", CATS[g["cat"]]).replace("{{CATKEY}}", g["cat"])
            .replace("{{TITLE}}", esc(g["title"])).replace("{{DATE}}", nice_date(g["date"])).replace("{{MIN}}", str(g["minutes"]))
            .replace("{{TOC}}", tocl).replace("{{SHORT}}", short).replace("{{BODY}}", g["body"])
            .replace("{{RELATED}}", "".join(card(x) for x in related[:3])))
    page = (layout.replace("{{header}}", header).replace("{{footer}}", footer)
            .replace("{{title}}", esc(g["title"]) + " · Bubble Tea Island").replace("{{desc}}", esc(g["desc"]))
            .replace("{{key}}", "guides").replace("{{body}}", body))
    out = OUT / "guides" / g["slug"] / "index.html"
    out.parent.mkdir(parents=True, exist_ok=True); out.write_text(page)
print("built", len(guides), "guides")

counts = {k: sum(1 for g in guides if g["cat"] == k) for k in CATS}
FILL = {
    "{{GUIDE_START}}": "".join(card(by_slug[s], " big") for s in START_HERE),
    "{{GUIDE_CARDS}}": "".join(card(g) for g in guides),
    "{{GUIDE_TABS}}": f'<button type="button" class="tab" data-c="" aria-pressed="true">All <span>{len(guides)}</span></button>'
                      + "".join(f'<button type="button" class="tab" data-c="{k}" aria-pressed="false">{v} <span>{counts[k]}</span></button>' for k, v in CATS.items()),
    "{{CALENDAR}}": (T / "partials/calendar.html").read_text(),
    "{{LATEST_GUIDES}}": "".join(
        f'<a class="post" href="{g["url"]}"><span class="cov" style="background-image:url(\'{g["cover"]}\')"></span><div><b>{esc(g["title"])}</b><span>{esc(g["desc"])}</span></div></a>'
        for g in guides[:4]),
}


# ---------- organisations directory (content/directory.json) ----------
DIR = json.loads((ROOT / "content/directory.json").read_text())
def org_card(o):
    q = esc((o["name"] + " " + o["desc"] + " " + o.get("tags", "")).lower())
    logo = o.get("logo") or "/media/org/" + o["slug"]
    li = f'<a class="li" href="{esc(o["linkedin"])}">LinkedIn</a>' if o.get("linkedin") else ""
    return (f'<article class="org" data-q="{q}"><div class="ohd"><span class="olg{" dark" if o.get("dark") else ""}"><img src="{esc(logo)}" alt="" loading="lazy" '
            f'onerror="this.parentNode.classList.add(\'none\');this.remove()"><i aria-hidden="true">{esc(o["name"][:1])}</i></span><h3>{esc(o["name"])}</h3></div>'
            f'<p>{esc(o["desc"])}</p><div class="lk"><a class="pill line" href="{esc(o["url"])}">Visit website</a>{li}</div></article>')
FILL["{{DIR_COUNT}}"] = str(sum(len(s["orgs"]) for s in DIR["sections"]))
FILL["{{DIR_JUMP}}"] = "".join(f'<a href="#{s["id"]}">{esc(s["title"])} <span>{len(s["orgs"])}</span></a>' for s in DIR["sections"])
FILL["{{DIR_SECTIONS}}"] = "".join(
    f'<section class="dsec" id="{s["id"]}"><div class="dh"><h2>{esc(s["title"])}</h2><p>{s["intro"]}</p></div><div class="ogrid">'
    + "".join(org_card(o) for o in s["orgs"]) + "</div></section>" for s in DIR["sections"])


# ---------- FAQ page (content/faq.json) ----------
FAQ = json.loads((ROOT / "content/faq.json").read_text())
def qslug(q): return re.sub(r"-+", "-", re.sub(r"[^a-z0-9]+", "-", q.lower())).strip("-")[:70].rstrip("-")
untag = lambda h: html.unescape(re.sub(r"<[^>]+>", "", h))
FILL["{{FAQ_COUNT}}"] = str(sum(len(t["items"]) for t in FAQ))
FILL["{{FAQ_NAV}}"] = "".join(f'<a href="#{t["id"]}">{esc(t["title"])}<span>{len(t["items"])}</span></a>' for t in FAQ)
FILL["{{FAQ_BODY}}"] = "".join(
    f'<section class="fqt" id="{t["id"]}"><h2>{esc(t["title"])}</h2>'
    + "".join(f'<details id="{qslug(i["q"])}"><summary>{esc(i["q"])}</summary><p>{i["a"]}</p></details>' for i in t["items"])
    + "</section>" for t in FAQ)
FILL["{{FAQ_LD}}"] = json.dumps({"@context": "https://schema.org", "@type": "FAQPage", "mainEntity": [
    {"@type": "Question", "name": i["q"], "acceptedAnswer": {"@type": "Answer", "text": i["a"].replace('href="/', f'href="{SITE}/')}}
    for t in FAQ for i in t["items"]]}, ensure_ascii=False).replace("</", "<\\/")


# ---------- pages ----------
for src, dst in PAGES.items():
    raw = (T / "pages" / src).read_text()
    meta_part, body = raw.split("\n---\n", 1)
    meta = dict(line.split(": ", 1) for line in meta_part.strip().splitlines())
    for k, v in FILL.items(): body = body.replace(k, v)
    bare = meta.get("bare")  # link-in-bio style pages: no menu or footer
    page = (layout.replace("{{header}}", "" if bare else header).replace("{{footer}}", "" if bare else footer)
                  .replace("{{title}}", meta["title"]).replace("{{desc}}", meta["desc"])
                  .replace("{{key}}", meta.get("key", "")).replace("{{body}}", body))
    if meta.get("robots"):  # unlisted pages: keep them out of search engines
        page = page.replace('<meta name="description"', '<meta name="robots" content="%s">\n<meta name="description"' % meta["robots"], 1)
    out = OUT / dst
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(page)
    print("built", dst)


# ---------- links to other websites open in a new tab ----------
def new_tab(m):
    tag = m.group(0)
    if "target=" in tag: return tag
    return tag[:-1] + ' target="_blank" rel="noopener">'
for f in OUT.rglob("*.html"):
    s = f.read_text()
    s2 = re.sub(r'<a\b[^>]*\bhref="https?://(?!(?:new|www)\.bubbleteaisland\.com)[^"]*"[^>]*>', new_tab, s)
    if s2 != s: f.write_text(s2)


# ---------- template for old Odoo posts served by the worker (unlisted, kept for search engines) ----------
leg = (T / "legacy_article.html").read_text().replace("{{RELATED}}", "".join(card(g) for g in guides[:3]))
leg_page = (layout.replace("{{header}}", header).replace("{{footer}}", footer)
            .replace("{{title}}", "{{TITLE}} · Bubble Tea Island").replace("{{desc}}", "{{DESC}}")
            .replace("{{key}}", "guides").replace("{{body}}", leg))
leg_page = re.sub(r'<a\b[^>]*\bhref="https?://(?!(?:new|www)\.bubbleteaisland\.com)[^"]*"[^>]*>', new_tab, leg_page)
(ROOT / "worker" / "legacy_template.js").write_text("// Generated by build.py\nexport const LEGACY_PAGE = " + json.dumps(leg_page) + ";\n")
print("built worker/legacy_template.js")

# ---------- template for "Our events" pages rendered by the worker ----------
hp = (layout.replace("{{header}}", header).replace("{{footer}}", footer)
      .replace("{{title}}", "{{TITLE}}").replace('<meta name="description" content="{{desc}}">', '<meta name="description" content="{{DESC}}">\n{{OG}}')
      .replace("{{key}}", "ours").replace("{{body}}", (T / "hosted.html").read_text()))
hp = re.sub(r'<a\b[^>]*\bhref="https?://(?!(?:new|www)\.bubbleteaisland\.com)[^"]*"[^>]*>', new_tab, hp)
(ROOT / "worker" / "hosted_template.js").write_text("// Generated by build.py\nexport const HOSTED_PAGE = " + json.dumps(hp) + ";\n")
print("built worker/hosted_template.js")

# ---------- generic page template for pages rendered by the worker (newsletter archive, confirm, unsubscribe) ----------
pg = (layout.replace("{{header}}", header).replace("{{footer}}", footer)
      .replace("{{title}}", "{{TITLE}}").replace('<meta name="description" content="{{desc}}">', '<meta name="description" content="{{DESC}}">\n{{OG}}')
      .replace("{{key}}", "brief").replace("{{body}}", "{{BODY}}"))
pg = re.sub(r'<a\b[^>]*\bhref="https?://(?!(?:new|www)\.bubbleteaisland\.com)[^"]*"[^>]*>', new_tab, pg)
(ROOT / "worker" / "page_template.js").write_text("// Generated by build.py\nexport const PAGE = " + json.dumps(pg) + ";\n")

# ---------- sitemap (guides hidden from menus stay findable by search engines on the old blog for now) ----------
urls = ["/", "/events/", "/jobs/", "/guides/", "/moving-to-taipei/", "/about/", "/contact/", "/privacy/", "/event-terms/", "/taiwan-organisations-directory/", "/taipei-101-fireworks/", "/brief/", "/faq/", "/visa-finder/"] + [g["url"] for g in guides] + ["/guides/" + quote(s) + "/" for s in json.loads((ROOT / "content/legacy_slugs.json").read_text())]
(OUT / "sitemap.xml").write_text('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
    + "".join(f"  <url><loc>{SITE}{u}</loc></url>\n" for u in urls) + "</urlset>\n")
print("done")
