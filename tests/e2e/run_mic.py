"""Quiet microphone test: Chrome's fake mic plays tests/fixtures/quiet_voice.wav (about -50 dBFS RMS, like a weak laptop mic).
Usage: python3 tests/e2e/run_mic.py <bundleDir>"""
import http.server, socketserver, threading, sys, os, functools
from playwright.sync_api import sync_playwright
bundle = sys.argv[1]
wav = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'fixtures', 'quiet_voice.wav'))
handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=bundle); handler.log_message = lambda *a, **k: None
srv = socketserver.TCPServer(('127.0.0.1', 0), handler); threading.Thread(target=srv.serve_forever, daemon=True).start()
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', f'--use-file-for-fake-audio-capture={wav}'])
    page = b.new_context(viewport={'width': 1280, 'height': 800}, permissions=['microphone']).new_page()
    page.goto('http://127.0.0.1:%d/index.html' % srv.server_address[1]); page.get_by_role('button', name='Playground', exact=True).click()
    page.get_by_role('button', name='Choose source').click()
    page.get_by_role('radio', name='Microphone').click(); page.get_by_role('button', name='Enable microphone').click()
    amps = []
    for _ in range(14):
        page.wait_for_timeout(500)
        amps.append((page.locator('.sg-mic-meter .sg-stat span').nth(1).inner_text(), page.locator('.sg-formulas li:has(span:text-is("Height")) b').inner_text()))
    print(amps)
    page.screenshot(path=sys.argv[2] if len(sys.argv) > 2 else '/dev/null')
    h = [float(a[1]) for a in amps]
    ok = max(h) > 0.2
    print('PASS' if ok else 'FAIL', 'quiet mic moves the line: height min %.2f max %.2f' % (min(h), max(h)))
    b.close(); sys.exit(0 if ok else 1)
