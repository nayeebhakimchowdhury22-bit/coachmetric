# Build step for the brochure site: wraps each page in src/ with the shared header and footer and writes it to public/ (the only folder served). Run: python3 site/_parts.py
CONTACT = "hello@coachmetric.app"  # PLACEHOLDER until the founder approves a published address
LOGO = '<svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="7" fill="#047857"/><path d="M7 21l5.5-5.5 4 4L25 11" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/><circle cx="25" cy="11" r="2.2" fill="#fff"/></svg>'
def head(title, desc, path):
    return f'''<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title>
<meta name="description" content="{desc}">
<link rel="canonical" href="https://coachmetric.app{path}">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/styles.css">
<meta name="theme-color" content="#047857">
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="top"><div class="wrap">
  <a class="logo" href="/">{LOGO} CoachMetric</a>
  <nav aria-label="Main">
    <a href="/#how">How it works</a>
    <a href="/#features">Features</a>
    <a href="/#pilot">Pricing</a>
    <a class="btn small" href="/#request">Request a pilot place</a>
  </nav>
</div></header>
'''
FOOT = f'''<footer><div class="wrap">
  <a class="logo" href="/">{LOGO} CoachMetric</a>
  <nav aria-label="Footer">
    <a href="/privacy">Privacy</a>
    <a href="/terms">Pilot terms</a>
    <a href="mailto:{CONTACT}">{CONTACT}</a>
  </nav>
  <p class="small fine">CoachMetric is in an invite-only pilot for UK coaches of adults. This site sets no cookies and uses no analytics.</p>
</div></footer>
</body>
</html>
'''
import pathlib, re
root = pathlib.Path(__file__).parent
for src in root.glob('src/*.html'):
    body = src.read_text()
    m = re.match(r'<!--\s*title:(.*?)\|desc:(.*?)\|path:(.*?)\s*-->\n', body)
    title, desc, path = (x.strip() for x in m.groups())
    out = head(title, desc, path) + body[m.end():].replace('{{CONTACT}}', CONTACT) + FOOT
    (root / 'public' / src.name).write_text(out)
    print('built', src.name)
