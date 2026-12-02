"""Browser tests of the real app bundle (WebGL2 fallback backend; `three` is stubbed in the sandbox).
Usage: python3 tests/e2e/run_e2e.py <bundleDir> <outDir>"""
import http.server, socketserver, threading, sys, os, json, functools
from playwright.sync_api import sync_playwright

bundle, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
here = os.path.dirname(os.path.abspath(__file__))
fixture = os.path.join(here, '..', 'fixtures', 'pulse_220hz.wav')
handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=bundle)
handler.log_message = lambda *a, **k: None
srv = socketserver.TCPServer(('127.0.0.1', 0), handler); threading.Thread(target=srv.serve_forever, daemon=True).start()

results = []
def check(name, ok, detail=''):
    results.append(ok); print(('PASS' if ok else 'FAIL'), name, f'[{detail}]' if detail else '')

with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    ctx = b.new_context(viewport={'width': 1280, 'height': 800}, permissions=['microphone'])
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' and 'favicon' not in (m.location.get('url') or '') and 'Failed to load resource' not in m.text else None)
    page.goto('http://127.0.0.1:%d/index.html' % srv.server_address[1]); page.wait_for_selector('.sg-hero')
    page.wait_for_timeout(1500)
    check('hero renders with a canvas behind it', page.locator('.sg-stage canvas').count() == 1)
    page.screenshot(path=f'{out}/01-hero.png')

    page.get_by_text('Open playground').click(); page.wait_for_selector('.sg-panel')
    check('playground panel opens, demo source selected automatically', page.locator('.sg-source[aria-checked="true"][data-source="demo"]').count() == 1)
    page.wait_for_timeout(9000)
    st = page.locator('.sg-status').inner_text(); check('demo reports a live status', 'emo' in st or 'lay' in st or 'isten' in st, st)
    centroid = page.locator('.sg-stat:has-text("Brightness") b').inner_text(); check('feature readout updates from real audio analysis', centroid not in ('—', '0 Hz'), centroid)
    page.screenshot(path=f'{out}/02-line-playground.png')
    check('line scene is the default picture', page.locator('.sg-seg-btn[aria-checked="true"]:has-text("The line")').count() == 1)
    beat = page.locator('.sg-formulas li:has-text("Travel speed") b').inner_text(); check('formula readouts are live', beat != '0.00 Hz' and page.locator('.sg-formulas li').count() == 13, beat)
    hue1 = page.locator('.sg-formulas li:has-text("Space hue") b').inner_text(); page.wait_for_timeout(6000)
    page.screenshot(path=f'{out}/02b-line-later.png')
    px = page.evaluate("""() => { const c = document.querySelector('.sg-stage canvas'); const x = c.getContext('2d').getImageData(4, 4, 1, 1).data; return [x[0], x[1], x[2]]; }""")
    check('corners of the space are black', sum(px) < 40, str(px))
    page.get_by_role('radio', name='Gardens').click(); page.wait_for_timeout(1500)

    for i, name in enumerate(['Ribbon Bloom', 'Particle Garden', 'Generative Waves']):
        page.get_by_role('radio', name=name).click(); page.wait_for_timeout(2500)
        page.screenshot(path=f'{out}/03-env-{i+1}-{name.split()[0].lower()}.png')
    check('environment override reflected in the inspector', page.locator('.sg-stat:has-text("Environment") b').inner_text() == 'waves')
    page.get_by_role('radio', name='Auto').click()
    page.get_by_role('radio', name='The line').click(); page.wait_for_timeout(800)

    page.get_by_role('radio', name='Gardens').click(); page.wait_for_timeout(800)
    page.locator('.sg-meter', has_text='Fragmentation').click(); page.wait_for_selector('.sg-why li')
    check('explanation lists contributions for a parameter (gardens)', page.locator('.sg-why li').count() > 0)
    page.get_by_text('Back to autonomous').click(); page.get_by_role('radio', name='The line').click(); page.wait_for_timeout(500)

    # file input
    page.get_by_role('radio', name='Audio file').click()
    page.set_input_files('input[type=file]', fixture); page.wait_for_selector('.sg-filename', timeout=8000)
    page.wait_for_timeout(3500)
    check('audio file plays and shows transport', page.locator('.sg-transport').count() == 1 and 'pulse_220hz' in page.locator('.sg-filename').inner_text())
    t = page.locator('.sg-time').inner_text(); check('file position advances', not t.startswith('0:00 / 0:00'), t)
    tempo = page.locator('.sg-stat:has-text("Tempo") b').inner_text(); check('file tempo is measured (fixture is 120 BPM)', tempo.endswith('BPM') and 105 <= int(tempo.split()[0]) <= 135, tempo)
    en = float(page.locator('.sg-stat:has-text("Energy E") b').inner_text()); check('file energy is measured', en > 0.05, str(en))
    page.screenshot(path=f'{out}/06-file.png')

    # mic (Chrome's fake device)
    page.get_by_role('radio', name='Microphone').click(); page.get_by_role('button', name='Enable microphone').click(); page.wait_for_timeout(2500)
    check('microphone starts (fake device)', 'icrophone' in page.locator('.sg-status').inner_text() or 'isten' in page.locator('.sg-status').inner_text(), page.locator('.sg-status').inner_text())
    page.get_by_role('button', name='Stop microphone').click(); page.wait_for_timeout(500)
    check('stopping the mic returns to idle', page.locator('.sg-source-card button:has-text("Enable microphone")').count() == 1)

    # immersive
    page.keyboard.press('i'); page.wait_for_timeout(1200)
    check('immersive hides the panel', page.locator('.sg-panel').count() == 0 and page.locator('.sg-shell[data-mode="immersive"]').count() == 1)
    page.mouse.move(400, 400); page.wait_for_timeout(900); page.screenshot(path=f'{out}/07-immersive.png')
    page.keyboard.press('Escape'); page.wait_for_timeout(500)
    check('Escape leaves immersive', page.locator('.sg-panel').count() == 1)

    # resize
    page.set_viewport_size({'width': 390, 'height': 800}); page.wait_for_timeout(800); page.screenshot(path=f'{out}/08-mobile.png')
    w = page.evaluate("document.querySelector('.sg-stage canvas').clientWidth"); check('canvas follows viewport resize', w == 390, str(w))
    check('no horizontal scroll at phone width', page.evaluate('document.documentElement.scrollWidth <= window.innerWidth'))
    check('no console/page errors', not errors, '; '.join(errors)[:300])
    b.close()
print(f'{sum(results)}/{len(results)} passed'); sys.exit(0 if all(results) else 1)
