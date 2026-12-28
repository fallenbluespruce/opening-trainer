// Plays through the built app in a phone-sized browser. Run: npm run build && npm run test:phone
// PART=lines, session or quiz runs one part of it.
const { chromium, devices } = require('playwright')
const assert = require('node:assert')
const { spawn } = require('node:child_process')
const path = require('node:path')
const root = path.join(__dirname, '..')
const PORT = process.env.PORT || '4199'
const PART = process.env.PART
const shots = process.env.SHOTS
const content = require('../src/content/italian.json')

const lines = {}
for (const l of content.lines) lines[l.id] = [...(l.branch ? lines[l.branch.from].slice(0, l.branch.afterPly) : []), ...l.moves.map((m) => m.san)]

;(async () => {
  const server = spawn(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), 'preview', '--port', PORT, '--strictPort', '--bypass-lock'], { cwd: root })
  await new Promise((ready, fail) => {
    server.stdout.on('data', (d) => String(d).includes(PORT) && ready())
    let why = ''
    server.stderr.on('data', (d) => (why += d))
    server.on('exit', () => fail(new Error(`The test server could not start. ${why}`)))
  })
  process.on('SIGTERM', () => { server.kill(); process.exit(1) })
  const url = 'http://localhost:' + PORT + '/'
  const browser = await chromium.launch()
  try {
    const context = await browser.newContext({ ...devices['iPhone 13'], defaultBrowserType: undefined, colorScheme: process.env.SCHEME || 'light' })
    const page = await context.newPage()
    page.setDefaultTimeout(8000)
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
    if (!PART || PART === 'quiz') { await quizzes(); await page.evaluate(() => localStorage.clear()); await page.reload() }
    if (!PART || PART === 'session') await session()
    if (!PART || PART === 'lines') await linesAndOffline()
    assert.deepEqual(errors.filter((e) => !/ERR_INTERNET|Failed to load/.test(e)), [])
    console.log('Phone test passed:', PART || 'all')

    // Day 1: a session. Day 2: reviews are due. Then a backup is restored onto an empty phone.
    async function session() {
    await shot('home')
    await page.getByRole('button', { name: '10 min' }).click()
    await click('Start')
    await heading('Main line')
    for (let i = 0; i < 7; i++) await click('Next')
    await click('Now play it yourself')
    const four = [['e2', 'e4', 'Claim'], ['g1', 'f3', 'Develop'], ['f1', 'c4', 'weakest'], ['c2', 'c3', 'small pawn']]
    for (const [a, b, hint] of four) { await page.locator('.message p', { hasText: hint }).waitFor(); await tap(a, b) }
    await page.locator('.message p', { hasText: 'Start the Italian Game' }).waitFor() // now from memory
    await shot('memory')
    await tap('e2', 'e4')
    await page.locator('.message p', { hasText: '1… e5' }).waitFor()
    await tap('d1', 'h5'); await click('Show the right move'); await tap('g1', 'f3')
    await page.locator('.message p', { hasText: '2… Nc6' }).waitFor()
    await page.getByRole('button', { name: 'Close' }).click()
    await page.getByRole('heading', { name: 'What you learned' }).waitFor()
    assert.match(await page.locator('.summary').innerText(), /What you missed[^]*2\. Nf3[^]*due next[^]*3 positions still to review today[^]*1 position tomorrow/)
    await shot('session-summary')

    await page.clock.setSystemTime(new Date(Date.now() + 86400000))
    await page.reload()
    await page.getByText('1-day streak. 4 positions to review.').waitFor()
    assert.equal(await page.getByRole('button', { name: '10 min' }).getAttribute('aria-pressed'), 'true')
    await shot('day-two')
    await click('Start')
    await heading('Your move')
    await page.getByRole('button', { name: 'Close' }).click()

    await page.getByRole('button', { name: 'Back up or restore' }).click()
    await shot('backup')
    const saved = await page.evaluate(() => localStorage.getItem('opening-trainer'))
    await page.evaluate(() => localStorage.clear())
    await page.reload()
    await page.getByText('33 new').waitFor()
    await page.getByRole('button', { name: 'Back up or restore' }).click()
    await page.evaluate(() => { navigator.canShare = undefined })
    const [download] = await Promise.all([page.waitForEvent('download'), click('Save a backup file')])
    assert.match(download.suggestedFilename(), /^opening-trainer-.*\.json$/)
    await page.fill('#backup-text', 'not a backup'); await click('Restore from text')
    await page.getByText('Nothing was changed').waitFor()
    await page.setInputFiles('#backup-file', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(saved) })
    await page.getByText('This backup has 4 positions').waitFor()
    await click('Replace my progress'); await click('Back')
    await page.getByText('4 learning').waitFor()
    }

    // Unlock the Caro-Kann, play it as Black, then the Punish and Why exercises.
    async function quizzes() {
    await page.getByRole('button', { name: 'Unlock Caro-Kann now' }).click()
    await page.getByText('Opens when you know the Caro-Kann').waitFor()
    await shot('unlocked')
    const caro = page.locator('#caro-kann')
    const menu = async (name) => { await caro.getByText('Choose what to practice').click(); await caro.getByRole('button', { name }).click() }

    await click('Start') // the newly unlocked opening is taught first
    await heading('Advance')
    await click('Next'); await click('Next')
    await heading('You play 1… c6')
    await page.locator('.orientation-black').waitFor()
    await shot('black')
    await page.getByRole('button', { name: 'Close' }).click()

    const flip = (sq) => String.fromCharCode(201 - sq.charCodeAt(0)) + (9 - sq[1]) // the board is turned around
    await menu('Punish mistakes')
    const setups = require('../src/content/caro-kann.json').punish
    const { Chess } = await import('chess.js')
    let first = true
    for (let i = 0; i < setups.length; i++) {
      await heading('Punish the mistake')
      await page.waitForTimeout(300) // let the pieces settle, then read the squares off the board
      const size = (await page.locator('cg-board').boundingBox()).width / 8
      const seen = (await page.locator('cg-board piece').evaluateAll((all) => all.map((e) => e.style.transform.match(/[\d.]+/g).map(Number)))).map(([x, y = 0]) => flip(String.fromCharCode(97 + Math.round(x / size)) + (8 - Math.round(y / size)))).sort().join()
      const p = setups.find((x) => { const c = new Chess(); x.setup.split(' ').forEach((m) => c.move(m)); return c.board().flat().filter(Boolean).map((q) => q.square).sort().join() === seen })
      assert(p, 'the position on the board is one of the Punish positions')
      const c = new Chess(); p.setup.split(' ').forEach((m) => c.move(m))
      const m = c.move(p.answer)
      if (first) await shot('punish')
      await tap(flip(m.from), flip(m.to))
      await heading(p.name)
      if (first) { await page.waitForTimeout(250); await shot('punished') }
      first = false
      await click('Continue')
    }
    await page.getByText('7 of 7 moves right').waitFor()
    await click('Back to home')
    await caro.getByText('7 of 7 mistakes punished').waitFor()

    await menu('Why questions')
    await heading('Why does Black play')
    await page.waitForTimeout(250); await shot('why')
    // The answers and the whole board have to fit on the screen without scrolling.
    const box = await page.locator('.actions button').last().boundingBox()
    assert(box.y + box.height <= page.viewportSize().height, 'all answers are visible')
    const quiz = require('../src/content/caro-kann.json').lines.flatMap((l) => l.moves).filter((m) => m.quiz)
    const answers = await page.locator('.actions button').allInnerTexts()
    await click(answers.find((a) => quiz.some((m) => m.quiz.wrong.includes(a)) && !quiz.some((m) => m.quiz.right === a)))
    await heading('Not quite')
    await shot('why-wrong')
    await click('Continue')
    await heading('Why does Black play')
    await click((await page.locator('.actions button').allInnerTexts()).find((a) => quiz.some((m) => m.quiz.right === a)))
    await heading('Exactly')
    await page.getByRole('button', { name: 'Close' }).click()
    await page.getByText('Why question.').first().waitFor()
    await page.getByRole('button', { name: 'Back to home' }).click()
    }

    // Learn a line, go offline, then drill all six.
    async function linesAndOffline() {
    const openLine = async (name) => { await page.getByText('Choose what to practice').first().click(); await page.getByRole('button', { name }).click() }
    await openLine('Main line')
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
    await page.getByText('8 of 9 moves right').waitFor()
    await shot('summary')
    await click('Back to home')
    await page.getByText('8 learning').waitFor()

    // Everything still works, with progress kept, when the phone is offline.
    await page.evaluate(() => navigator.serviceWorker.ready)
    await page.waitForFunction(async () => (await caches.keys()).length > 0)
    // From here on the opponent replies faster, to keep the test short.
    await page.addInitScript(() => { const wait = window.setTimeout; window.setTimeout = (f, t, ...a) => wait(f, t === 550 || t === 1100 ? 50 : t, ...a) })
    await page.reload(); await context.setOffline(true); server.kill()
    await page.reload()
    await page.getByText('8 learning').waitFor()
    await shot('home-after')

    // Drill all six lines, playing by reading the board from the app's own prompts ("Show me").
    await page.getByText('Choose what to practice').first().click(); await click('Drill all lines from memory')
    let n = 0
    const replies = new Set(), known = new Map()
    for (;;) {
      const show = page.getByRole('button', { name: 'Show me', exact: true })
      const go = page.getByRole('button', { name: 'Continue', exact: true })
      await show.or(go).or(page.getByText('What you missed')).first().waitFor()
      if (await page.getByText('What you missed').count()) break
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
    }
  } finally {
    await browser.close(); server.kill()
  }
})().catch((e) => { console.error(e); process.exit(1) })
