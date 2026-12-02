"""Browser tests of the real app bundle (the WebGL2 fallback draws the world; `three` is stubbed in the sandbox).
Usage: python3 tests/e2e/run_e2e.py <bundleDir> <outDir>"""
import http.server, socketserver, threading, sys, os, functools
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
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' and 'Failed to load resource' not in m.text else None)
    page.goto('http://127.0.0.1:%d/index.html' % srv.server_address[1]); page.wait_for_selector('.sg-brand')
    page.wait_for_timeout(2500)
    check('opens in silence: brand, line canvas, panels', page.locator('.sg-brand:has-text("Music. Transformed.")').count() == 1 and page.locator('.sg-stage canvas').count() >= 1 and page.locator('.sg-intel').count() == 1 and page.locator('.sg-exp').count() == 1)
    check('silence is described as such', 'Waiting for sound' in page.locator('.sg-intel').inner_text() and 'The Line' in page.locator('.sg-exp').inner_text())
    px = page.evaluate("""() => { const c = document.querySelector('.sg-stage canvas'); const d = c.getContext('2d').getImageData(4, 4, 1, 1).data; return [d[0], d[1], d[2]]; }""")
    check('the space is black at the corners', sum(px) < 30, str(px))
    world_op = page.evaluate("document.querySelectorAll('.sg-stage > div')[1].style.opacity")
    check('no world is drawn in silence', world_op in ('0', ''), world_op)
    page.screenshot(path=f'{out}/01-silence.png')

    # silence -> sound
    page.get_by_role('button', name='Play demo').click()
    page.wait_for_timeout(2000); page.screenshot(path=f'{out}/02-early.png')
    em_early = float(page.evaluate("document.querySelectorAll('.sg-stage > div')[1].style.opacity || 0"))
    page.wait_for_timeout(16000); page.screenshot(path=f'{out}/03-developed.png')
    em_late = float(page.evaluate("document.querySelectorAll('.sg-stage > div')[1].style.opacity || 0"))
    check('sound makes the world emerge gradually', em_late > 0.3 and em_late > em_early, f'{em_early:.2f} -> {em_late:.2f}')
    check('panels show live analysis', 'Interpreting your music' in page.locator('.sg-intel').inner_text() and page.locator('.sg-levels b').nth(3).inner_text() != '0%', page.locator('.sg-levels b').nth(3).inner_text())
    name = page.locator('.sg-exp strong').inner_text(); check('experience panel names the generated experience', name in ('Ribbon Bloom', 'Particle Garden', 'Generative Waves'), name)
    grown = page.locator('.sg-exp-head span').nth(1).inner_text(); print('   ', grown)

    # return to silence
    page.get_by_role('button', name='Pause', exact=True).click()
    page.wait_for_timeout(1500); mid = float(page.evaluate("document.querySelectorAll('.sg-stage > div')[1].style.opacity || 0"))
    page.wait_for_timeout(22000); page.screenshot(path=f'{out}/04-returning.png')
    end = float(page.evaluate("document.querySelectorAll('.sg-stage > div')[1].style.opacity || 0"))
    check('after pausing the world fades gradually back toward the line', end < em_late * 0.5 and mid > end - 1e-6, f'{em_late:.2f} -> {mid:.2f} -> {end:.2f}')
    page.get_by_role('button', name='Play', exact=True).click(); page.wait_for_timeout(2500)

    # playground
    page.get_by_role('button', name='Playground', exact=True).click(); page.wait_for_selector('.sg-drawer')
    check('playground drawer opens with formulas', page.locator('.sg-formulas li').count() == 14, str(page.locator('.sg-formulas li').count()))
    for i, nm in enumerate(['Ribbon Bloom', 'Particle Garden', 'Generative Waves']):
        page.get_by_role('radio', name=nm).click(); page.wait_for_timeout(3000)
        page.screenshot(path=f'{out}/05-env-{i+1}.png')
    check('environment override is reflected in the experience panel', page.locator('.sg-exp strong').inner_text() == 'Generative Waves', page.locator('.sg-exp strong').inner_text())
    page.get_by_role('radio', name='Auto').click()
    page.get_by_role('button', name='Playground', exact=True).click()

    # file
    page.get_by_role('button', name='Demo mode').click(); page.get_by_role('radio', name='Audio file').click()
    page.set_input_files('input[type=file]', fixture); page.wait_for_selector('.sg-filename', timeout=8000)
    page.keyboard.press('Escape'); page.wait_for_timeout(3500)
    check('audio file plays: now playing + advancing position', 'pulse_220hz' in page.locator('.sg-now').inner_text() and not page.locator('.sg-time').inner_text().startswith('0:00 / 0:00'), page.locator('.sg-time').inner_text())
    page.screenshot(path=f'{out}/06-file.png')

    # mic (Chrome's fake device)
    page.get_by_role('button', name='Audio file').click(); page.get_by_role('radio', name='Microphone').click(); page.get_by_role('button', name='Enable microphone').click(); page.wait_for_timeout(2500)
    check('microphone starts (fake device) and shows the input-level meter (the fake mic beeps intermittently)', 'Input level' in page.locator('.sg-mic-meter').inner_text(), page.locator('.sg-mic-meter').inner_text()[:40])
    page.get_by_role('button', name='Stop microphone').click(); page.wait_for_timeout(500)
    check('stopping the mic returns to idle', page.locator('.sg-source-card button:has-text("Enable microphone")').count() == 1)
    page.keyboard.press('Escape')

    # immersive
    page.keyboard.press('i'); page.wait_for_timeout(1200)
    check('immersive hides the panels', page.locator('.sg-intel').count() == 0 and page.locator('.sg-shell[data-mode="immersive"]').count() == 1)
    page.mouse.move(400, 400); page.wait_for_timeout(900); page.screenshot(path=f'{out}/07-immersive.png')
    page.keyboard.press('Escape'); page.wait_for_timeout(500)
    check('Escape leaves immersive', page.locator('.sg-intel').count() == 1)

    page.set_viewport_size({'width': 390, 'height': 800}); page.wait_for_timeout(800); page.screenshot(path=f'{out}/08-mobile.png')
    w = page.evaluate("document.querySelector('.sg-stage canvas').clientWidth"); check('canvas follows viewport resize', w == 390, str(w))
    check('no horizontal scroll at phone width', page.evaluate('document.documentElement.scrollWidth <= window.innerWidth'))
    check('no console/page errors', not errors, '; '.join(errors)[:300])
    b.close()
print(f'{sum(results)}/{len(results)} passed'); sys.exit(0 if all(results) else 1)
