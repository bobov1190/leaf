import re, os, glob

# index.html
path = r'C:\Users\bobov\OneDrive\Desktop\notesldsite\index.html'
with open(path, 'r', encoding='utf-8') as f:
    html = f.read()

html = html.replace('\u0432\u0402\u201d', '\u2014')
html = html.replace('\u0432\u0402\xa6', '\u2026')
html = html.replace('\u0432\u2020\u2018', '\u2192')
html = html.replace('\u0432\u2020\u0452', '\u2190')
html = html.replace('\u0440\u045f\u201c\u0403', '\U0001f4c1')
html = html.replace('\u0440\u045f\u201c\u2014', '\U0001f517')
html = html.replace('\u0432\u045a\u040c\u043f\u0451\u040f', '\u270d\ufe0f')
html = html.replace('\u0432\u0459\u040e', '\u26a1')
html = html.replace('\u0440\u045f\u2019\u040e', '\U0001f4a1')
html = html.replace('\u0440\u045f\u201d\u2018', '\U0001f512')
html = html.replace('\u0440\u045f\xa7\u0404', '\U0001f9ea')
html = html.replace('\u0432\u045a\u2026', '\u2705')
html = html.replace('\u0432\u045a\u201d', '\u2714')
html = html.replace('\u0432\u201c\u0402', '\u2500')
html = html.replace('\u0432\u2022\u0452', '\u2550')
html = html.replace('\u0412\xb7', '\xb7')
html = re.sub(r'<!--\s*5b\.[^>]{0,200}-->', '<!-- 5b. Auto-setup: creates leafrepo for new users + sandbox migration -->', html)

with open(path, 'w', encoding='utf-8') as f:
    f.write(html)
print("index.html done")

checks = [('\u2014','em-dash'), ('\u2192','arrow-right'), ('\U0001f4c1','folder'), ('\U0001f517','link'),
          ('\u26a1','lightning'), ('\U0001f4a1','bulb'), ('\U0001f512','lock'), ('\U0001f9ea','testube'), ('\u2705','checkmark')]
for ch, name in checks:
    print(f"  {name}: {'OK' if ch in html else 'MISSING'}")

# onboarding.js
path2 = r'C:\Users\bobov\OneDrive\Desktop\notesldsite\js\onboarding.js'
with open(path2, 'r', encoding='utf-8') as f:
    js = f.read()
js = js.replace('\u041d\u0430\u0447\u0430\u0442\u044c \u0440\u0430\u0431\u043e\u0442\u0443 \U0001f680', 'Get started \U0001f680')
js = js.replace('\u0414\u0430\u043b\u0435\u0435 \u2192', 'Next \u2192')
with open(path2, 'w', encoding='utf-8') as f:
    f.write(js)
print("onboarding.js done")

# tabs.js
path3 = r'C:\Users\bobov\OneDrive\Desktop\notesldsite\js\tabs.js'
with open(path3, 'r', encoding='utf-8') as f:
    js3 = f.read()
js3 = js3.replace("'\u041d\u043e\u0432\u0430\u044f \u0432\u043a\u043b\u0430\u0434\u043a\u0430'", "'New tab'")
js3 = js3.replace('title="\u0417\u0430\u043a\u0440\u044b\u0442\u044c (Ctrl+W)"', 'title="Close (Ctrl+W)"')
js3 = js3.replace('\u0412\u044b\u0431\u0435\u0440\u0438\u0442\u0435 \u0444\u0430\u0439\u043b', 'Select a file')
js3 = js3.replace('\u041d\u043e\u0432\u0430\u044f \u0432\u043a\u043b\u0430\u0434\u043a\u0430', 'New tab')
js3 = js3.replace('\u0412\u044b\u0431\u0435\u0440\u0438\u0442\u0435 \u0444\u0430\u0439\u043b \u0438\u0437 \u0431\u043e\u043a\u043e\u0432\u043e\u0439 \u043f\u0430\u043d\u0435\u043b\u0438 \u0438\u043b\u0438 \u043f\u0435\u0440\u0435\u0439\u0434\u0438\u0442\u0435 \u043f\u043e \u0432\u0438\u043a\u0438-\u0441\u0441\u044b\u043b\u043a\u0435',
    'Select a file from the sidebar or follow a wiki-link')
js3 = js3.replace('// \u0421\u043e\u0445\u0440\u0430\u043d\u044f\u0435\u043c \u043a\u043d\u043e\u043f\u043a\u0443 + \u043f\u0435\u0440\u0435\u0434 \u043e\u0447\u0438\u0441\u0442\u043a\u043e\u0439 innerHTML',
    '// Save the + button before clearing innerHTML')
js3 = js3.replace('// \u0412\u043e\u0437\u0432\u0440\u0430\u0449\u0430\u0435\u043c \u043a\u043d\u043e\u043f\u043a\u0443 + \u0432 \u043a\u043e\u043d\u0435\u0446 \u0441\u043f\u0438\u0441\u043a\u0430 \u0432\u043a\u043b\u0430\u0434\u043e\u043a',
    '// Restore the + button at the end of the tab list')
with open(path3, 'w', encoding='utf-8') as f:
    f.write(js3)
print("tabs.js done")

# Scan remaining Cyrillic
print("\n--- Remaining Cyrillic (non-comment lines) ---")
cyrillic_re = re.compile(r'[\u0400-\u04ff]+')
all_files = glob.glob(r'C:\Users\bobov\OneDrive\Desktop\notesldsite\js\*.js')
all_files.append(path)
found = False
for fpath in all_files:
    with open(fpath, 'r', encoding='utf-8') as f:
        content = f.read()
    fname = os.path.basename(fpath)
    for i, line in enumerate(content.splitlines(), 1):
        s = line.strip()
        if s.startswith('//') or s.startswith('*'):
            continue
        m = cyrillic_re.findall(s)
        if m:
            print(f"  {fname}:{i}: {m} | {s[:90]}")
            found = True
if not found:
    print("  All clean!")
