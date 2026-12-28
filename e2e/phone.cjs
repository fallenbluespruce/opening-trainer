// Plays through the built app in a phone-sized browser. Run: npm run build && npm run test:phone
const { chromium, devices } = require('playwright')
const assert = require('node:assert')
const { spawn } = require('node:child_process')
const path = require('node:path')
const root = path.join(__dirname, '..')
const PORT = process.env.PORT || '4199'
const shots = process.env.SHOTS
const content = require('../src/content/italian.json')

const lines = {}
for (const l of content.lines) lines[l.id] = [...(l.branch ? lines[l.branch.from].slice(0, l.branch.afterPly) : []), ...l.moves.map((m) => m.san)]

;(async () => {
  const server = spawn(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), 'preview', '--port', PORT, '--strictPort'], { cwd: root })
  await new Promise((ready, fail) => {
    server.stdout.on('data', (d) => String(d).includes(PORT) && ready())
    server.on('exit', () => fail(new Error(`The test server could not start. Is port ${PORT} already in use?`)))
  })
  process.on('SIGTERM', () => { server.kill(); process.exit(1) })
  const url = 'http://localhost:' + PORT + '/'
  const browser = await chromium.launch()
  try {
    const context = await browser.newContext({ ...devices['iPhone 13'], defaultBrowserType: undefined, colorScheme: process.env.SCHEME || 'light' })
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
    const shot = (n) => shots && page.screenshot({ path: `${shots}/${n}.png` })
    const heading = (t) => page.locator('.message h2', { hasText: t }).waitFor({ timeout: 5000 })
    const xy = async (sq) => {
      const b = await page.locator('cg-board').boundingBox()
      return [b.x + ((sq.charCodeAt(0) - 97 + 0.5) * b.width) / 8, b.y + ((8 - sq[1] + 0.5) * b.height) / 8]
    }
    const tap = async (from, to) => { for (const s of [from, to]) await page.touchscreen.tap(...(await xy(s))) }
    const drag = async (from, to) => {
      const cdp = await context.newCDPSession(page)
      const [a, b] = [await xy(from), await xy(to)]
      const send = (type, p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p[0], y: p[1] }] : [] })
      await send('touchStart', a)
      for (const t of [0.2, 0.5, 1]) { await send('touchMove', [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); await page.waitForTimeout(40) }
      await send('touchEnd')
    }
    const click = (name) => page.getByRole('button', { name, exact: true }).click()

    await page.goto(url)
    await shot('home')
    await page.getByRole('button', { name: 'Learn: Main line' }).click()
    await click('Next'); await click('Next'); await click('Next')
    await heading('You play 2. Nf3')
    await shot('learn')
    for (let i = 3; i < lines.main.length; i++) await click('Next')
    await click('Next')
    await heading('Your plan from here')
    await shot('plan')
    await click('Now play it yourself')

    // Replay with hints: tap, drag, a sound alternative, and a mistake.
    await heading('Your move')
    await tap('d2', 'd4')
    await heading('d4 is a sound move too')
    await shot('sound')
    await drag('e2', 'e4')
    await page.locator('.message p', { hasText: 'Develop a piece' }).waitFor()
    await tap('d1', 'h5')
    await heading('Not Qh5')
    await page.waitForTimeout(300); await shot('mistake')
    await click('Show the right move')
    await heading('Play 2. Nf3')
    await tap('b1', 'c3') // insisting on another move doesn't get past it
    await heading('Play 2. Nf3')
    await tap('g1', 'f3')
    await page.waitForTimeout(900); await shot('replay')
    const rest = [['f1', 'c4'], ['c2', 'c3'], ['d2', 'd3'], ['e1', 'g1'], ['h2', 'h3'], ['f1', 'e1']]
    const hints = ['weakest square', 'small pawn move', 'Something of yours', 'still in the middle', 'g4 square', 'isn’t doing anything']
    for (const [i, m] of rest.entries()) { await page.locator('.message p', { hasText: hints[i] }).waitFor(); await tap(...m) }
    await heading('Line complete')
    await click('Continue')
    await heading('Try this one again')
    await tap('g1', 'f3')
    await heading('That’s it')
    await click('Continue')
    await page.getByText('8 of 9 moves right').waitFor()
    await shot('summary')
    await click('Back to home')
    await page.getByText('1 of 6 lines learned').first().waitFor()

    // Everything still works, with progress kept, when the phone is offline.
    await page.evaluate(() => navigator.serviceWorker.ready)
    await page.waitForFunction(async () => (await caches.keys()).length > 0)
    // From here on the opponent replies faster, to keep the test short.
    await page.addInitScript(() => { const wait = window.setTimeout; window.setTimeout = (f, t, ...a) => wait(f, t === 550 ? 50 : t, ...a) })
    await page.reload(); await context.setOffline(true); server.kill()
    await page.reload()
    await page.getByText('1 of 6 lines learned').first().waitFor()
    await shot('home-after')

    // Drill all six lines, playing by reading the board from the app's own prompts ("Show me").
    await click('Drill all six lines anyway')
    let n = 0
    const replies = new Set(), known = new Map()
    for (;;) {
      const show = page.getByRole('button', { name: 'Show me', exact: true })
      const go = page.getByRole('button', { name: 'Continue', exact: true })
      await show.or(go).or(page.getByText('What to remember')).first().waitFor()
      if (await page.getByText('What to remember').count()) break
      if (await go.count()) {
        const t = await page.locator('.message h2').innerText()
        if (t.startsWith('Line complete')) replies.add(t)
        await go.click(); continue
      }
      n++
      await page.waitForTimeout(240) // let the pieces settle
      const position = await page.locator('cg-board piece').evaluateAll((p) => p.map((e) => e.className + e.style.transform).sort().join())
      if (known.has(position)) { for (const p of known.get(position)) await page.touchscreen.tap(...p); await page.waitForTimeout(60); continue }
      await show.click()
      const label = (await page.locator('.message h2').innerText()).replace(/^Play \d+. /, '')
      await page.locator('.cg-shapes line').first().waitFor({ state: 'attached', timeout: 3000 }).catch(() => assert.fail('no arrow for ' + label))
      const box = await page.locator('.cg-shapes line').first().evaluate((l) => {
        const m = l.getScreenCTM(), p = (x, y) => [m.a * x + m.e, m.d * y + m.f]
        return [p(+l.getAttribute('x1'), +l.getAttribute('y1')), p(+l.getAttribute('x2'), +l.getAttribute('y2'))]
      })
      known.set(position, box)
      for (const p of box) await page.touchscreen.tap(...p)
      await page.waitForTimeout(60)
      if (n > 120) throw new Error('the drill never ends')
    }
    assert.equal(replies.size, 6, 'every line came up')
    assert.deepEqual(errors.filter((e) => !/ERR_INTERNET|Failed to load/.test(e)), [])

    console.log('Phone test passed.', n, 'moves drilled offline.')
  } finally {
    await browser.close(); server.kill()
  }
})().catch((e) => { console.error(e); process.exit(1) })
