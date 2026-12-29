// Plays through the built app in a phone-sized browser. Run: npm run build && npm run test:phone
// PART=lines, drill, session, quiz, games, review, bot or labels runs one part of it.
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
    if (!PART || PART === 'games') { await games(); await page.evaluate(() => localStorage.clear()); await page.reload() }
    if (!PART || PART === 'review') { await reviews(); await page.evaluate(() => localStorage.clear()); await page.reload() }
    if (!PART || PART === 'bot') { await bot(); await page.evaluate(() => localStorage.clear()); await page.reload() }
    if (!PART || PART === 'labels') { await labels(); await page.evaluate(() => localStorage.clear()); await page.reload() }
    if (!PART || PART === 'session') await session()
    if (!PART || PART === 'lines') await linesAndOffline()
    if (!PART || PART === 'drill') await drill()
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
    await page.getByText(/^\d\d new$/).first().waitFor()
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

    // Every part of a lesson says what it is for, and a variation says what makes it different.
    async function labels() {
    const bar = (label, line) => page.waitForFunction(([a, b]) => document.querySelector('.where h1')?.textContent === a && document.querySelector('.where small')?.textContent === b, [label, line])
    await page.getByRole('button', { name: '5 min' }).click(); await click('Start')
    await bar('New moves', 'Italian Game, Main line: 3…Bc5'); await shot('lab-new')
    for (let i = 0; i < 7; i++) await click('Next')
    await click('Now play it yourself')
    await bar('Your turn, with hints', 'Italian Game, Main line: 3…Bc5'); await shot('lab-hints')
    const four = [['e2', 'e4', 'Claim'], ['g1', 'f3', 'Develop'], ['f1', 'c4', 'weakest'], ['c2', 'c3', 'small pawn']]
    for (const [a, b, hint] of four) { await page.locator('.message p', { hasText: hint }).waitFor(); await tap(a, b) }
    await bar('Same moves, from memory', 'Italian Game')
    await page.getByText('Repetition for practice').waitFor(); await shot('lab-memory')
    await tap('e2', 'e4'); await page.locator('.message p', { hasText: '1… e5' }).waitFor(); await tap('g1', 'f3')
    await page.locator('.message p', { hasText: '2… Nc6' }).waitFor(); await tap('f1', 'c4')
    await bar('Same moves, from memory', 'Italian Game, Main line: 3…Bc5') // named once Black has shown it
    await click('Close'); await click('Back to home')

    await page.getByText('Choose what to practice').first().click(); await page.getByRole('button', { name: 'Two Knights' }).click()
    await bar('New variation', 'Italian Game, Two Knights: 3…Nf6')
    await page.getByText('until Black plays 3… Nf6 instead of 3… Bc5').waitFor(); await page.waitForTimeout(300); await shot('lab-variation')
    while (!(await page.getByRole('button', { name: 'Now play it yourself' }).count())) await click('Next')
    await click('Now play it yourself')
    for (const [a, b, hint] of four.slice(0, 3)) { await page.locator('.message p', { hasText: hint }).waitFor(); await tap(a, b) }
    await page.getByText('Black played 3… Nf6 instead of 3… Bc5. You’re now in “Two Knights: 3…Nf6”.').waitFor(); await page.waitForTimeout(300); await shot('lab-split')
    await click('Close')
    }

    // Learn a line, then play it out against the bot: offline, interrupted, continued, taken back and reviewed.
    async function bot() {
    const { Chess } = await import('chess.js')
    await page.evaluate(() => navigator.serviceWorker.ready); await page.reload()
    await page.waitForFunction(() => navigator.serviceWorker.controller)
    await context.setOffline(true)
    await page.getByText('Choose what to practice').first().click(); await click('Play it out against a bot')
    await heading('Now play it out'); await shot('bot-start')
    await click('Play')
    const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('opening-trainer-bot') || 'null'))
    // Read the position from the board and play the first safe-looking legal move.
    const fenOf = async () => page.evaluate(() => {
      const b = document.querySelector('cg-board'), w = b.getBoundingClientRect().width / 8, g = Array.from({ length: 8 }, () => Array(8).fill(''))
      const L = { pawn: 'p', knight: 'n', bishop: 'b', rook: 'r', queen: 'q', king: 'k' }
      for (const p of b.querySelectorAll('piece:not(.ghost):not(.fading)')) {
        const r = p.getBoundingClientRect(), q = b.getBoundingClientRect(), [color, kind] = p.className.split(' ')
        const c = color === 'white' ? L[kind].toUpperCase() : L[kind]
        g[Math.round((r.y - q.y) / w)][Math.round((r.x - q.x) / w)] = c
      }
      return g.map((r) => r.map((c) => c || '1').join('').replace(/1+/g, (x) => x.length)).join('/') + ' w - - 0 1'
    })
    const move = async () => {
      await heading('Your move'); await page.waitForTimeout(300)
      const m = new Chess(await fenOf()).moves({ verbose: true }).find((m) => !m.captured && m.piece === 'p') || new Chess(await fenOf()).moves({ verbose: true })[0]
      await tap(m.from, m.to)
      await page.getByText('The bot is thinking').waitFor()
    }
    await heading('Your move')
    assert.ok(await page.getByRole('button', { name: 'Take back' }).isDisabled(), 'nothing to take back yet')
    await move(); await move(); await heading('Your move'); await page.waitForTimeout(300); await shot('bot')
    const before = (await saved()).moves.length
    await click('Take back'); await heading('Your move')
    assert.equal((await saved())?.moves.length ?? before - 2, before - 2, 'a move and its reply were taken back')
    await move(); await heading('Your move')
    const kept = (await saved()).moves
    await click('Close')
    await page.reload(); await page.waitForTimeout(200); await shot('bot-home')
    await click('Continue your game against the bot'); await heading('Your move')
    assert.deepEqual((await saved()).moves, kept, 'the interrupted game is intact')
    await click('End game'); await heading('End the game here?'); await click('Keep playing'); await heading('Your move')
    await click('End game'); await click('End it'); await heading('Game ended'); await shot('bot-end')
    await click('Review the game')
    await page.getByText('Your practice game').waitFor({ timeout: 40000 })
    await page.getByText('Against').or(page.getByText('against the practice bot')).first().waitFor()
    await click('Back')
    await page.getByText('Opening Trainer').waitFor()
    assert.equal(await page.getByText('Continue your game').count(), 0, 'an ended game is not offered again')
    await context.setOffline(false)
    }

    // Paste a lost game, review it with the real engine, and fix a mistake, all offline.
    async function reviews() {
    await page.evaluate(() => navigator.serviceWorker?.ready)
    await page.reload()
    await page.waitForFunction(() => navigator.serviceWorker.controller)
    await context.setOffline(true)
    await click('Import my games')
    await page.getByText('Paste a game to review').click()
    await page.fill('#pgn', 'nonsense'); await click('I was White')
    await page.getByText('doesn’t look like a complete game').waitFor()
    await page.fill('#pgn', '[White "Me"]\n[Black "Rival"]\n[Result "0-1"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4 4. Nxe5 Qg5 5. Nxf7 Qxg2 6. Rf1 Qxe4+ 7. Be2 Nf3# 0-1')
    await click('I was White')
    const t = Date.now()
    await page.getByText('You lost').waitFor({ timeout: 40000 })
    console.log('review took', Date.now() - t, 'ms')
    await shot('review')
    await page.evaluate(() => scrollTo(0, 560)); await shot('review2')
    await page.evaluate(() => scrollTo(0, 1250)); await shot('review3')
    await click('Walk through the game')
    await heading('The start of the game')
    for (let i = 0; i < 7; i++) await click('Next')
    await heading('4. Nxe5'); await page.waitForTimeout(300); await shot('walk')
    const g = await page.locator('.chart').boundingBox()
    await page.touchscreen.tap(g.x + g.width - 3, g.y + 20)
    await heading('7… Nf3#'); await page.waitForTimeout(300)
    await click('Back'); await heading(/7. Be2: (blunder|mistake)/); await page.waitForTimeout(300); await shot('walk2')
    await click('Fix it')
    await heading('What would be better?')
    await tap('c4', 'e2')
    await heading('what you played in the game'); await page.getByText('Your opponent’s best reply').waitFor(); await page.waitForTimeout(300); await shot('try-bad')
    await click('Try again'); await tap('d1', 'e2')
    await heading('Qe2 is the best move'); await shot('try-good')
    await click('Play on'); await heading('Your move')
    await click('Show me'); await heading('The best move is'); await click('Next'); await page.waitForTimeout(300); await shot('better-line')
    await click('Try it'); await heading('Your move')
    await click('Start over'); await heading('What would be better?')
    await click('Close'); await heading(/7. Be2: (blunder|mistake)/)
    await click('Close'); await page.getByText('You lost').waitFor()
    await page.getByRole('button', { name: /^Fix your/ }).click(); await heading('What would be better?')
    await click('Next mistake'); await heading('What would be better?')
    await click('Close'); await click('Back'); await page.getByText('Paste a game to review').waitFor()
    await context.setOffline(false)
    }

    // Import from a pretend Chess.com: a failure first, then real-looking games.
    async function games() {
    const api = 'https://api.chess.com/pub/player/sampleplayer/games'
    const { Chess } = await import('chess.js')
    const one = (n, moves, me = 'resigned', rating = 640) => {
      const c = new Chess(); moves.split(' ').forEach((m) => c.move(m))
      return { url: 'https://www.chess.com/game/live/' + n, end_time: 1790000000 + n * 86400, rated: true, rules: 'chess', time_class: 'rapid', pgn: c.pgn() + '\n', white: { username: 'SamplePlayer', rating, result: me }, black: { username: 'Rival' + n, rating: 650, result: 'win' } }
    }
    let up = false
    let list = [one(1, 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5'), one(2, 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 h6', 'timeout'), one(3, 'e4 d5 exd5 Qxd5'), one(4, 'e4 d5 e5 Bf5'), one(5, 'e4 e5 Nf3 Nc6 Bc4 h6 Nxe5 Nxe5'), one(6, 'e4 e5 Nf3', 'abandoned')]
    await context.route('https://api.chess.com/**', (route) => {
      if (!up) return route.abort()
      const url = route.request().url()
      return route.fulfill({ json: url.endsWith('/archives') ? { archives: [api + '/2026/12'] } : { games: list }, headers: { 'access-control-allow-origin': '*' } })
    })
    await click('Import my games')
    await shot('import')
    await page.fill('#username', 'SamplePlayer'); await page.getByRole('button', { name: 'Import my games' }).click()
    await page.getByText('Couldn’t reach Chess.com').waitFor()
    await page.getByText('Everything else in the app still works').waitFor()
    errors.length = 0 // the browser reports the failed request, as it should
    up = true
    await page.getByRole('button', { name: 'Import my games' }).click()
    await page.getByText('5 new games imported.').waitFor() // not the abandoned one, but the timeout counts
    await page.getByText('4. Ng5 instead of d3', { exact: true }).waitFor()
    await page.getByText('Italian Game, twice').first().waitFor()
    await page.getByText('4. Nxe5 instead of d4', { exact: true }).waitFor()
    await shot('games')
    await page.evaluate(() => scrollTo(0, 900)); await shot('games2')
    await page.evaluate(() => scrollTo(0, 1800)); await shot('games3')
    await page.getByRole('button', { name: 'Review', exact: true }).first().click(); await page.getByText('5. Nxe5', { exact: false }).or(page.getByText('You lost')).first().waitFor({ timeout: 40000 }); await click('Back')
    await click('Show the position'); await heading('Your opponents play 1… d5'); await page.waitForTimeout(250); await shot('gap')
    await click('Back')
    await page.getByRole('button', { name: 'Practice this' }).first().click()
    await page.locator('.message p', { hasText: '3… Nf6' }).waitFor()
    await tap('d2', 'd3')
    await page.getByText('1 of 1 moves right').waitFor(); await click('Back to home')

    list = Array.from({ length: 10 }, (_, i) => one(20 + i, 'e4 e5 Nf3', 'win', 830))
    await click('Check for new games')
    await page.getByText('10 new games imported. Your training level went up to 800').waitFor()
    await page.getByRole('button', { name: '1000', exact: true }).click()
    await page.getByText('You set the level to 1000 yourself').waitFor()
    await click('Follow my rating again')
    await page.getByText('Level 800, based on your rapid rating (now 830)').waitFor()
    await page.getByRole('button', { name: 'Back', exact: true }).click()
    await page.getByText('15 games imported. Training level: 800.').waitFor()
    await shot('home-games')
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
    await page.getByRole('button', { name: 'Play it out', exact: true }).waitFor()
    await shot('summary')
    await click('Back to home')
    await page.getByText('8 learning').waitFor()

    // Everything still works, with progress kept, when the phone is offline.
    await page.evaluate(() => navigator.serviceWorker.ready)
    await page.waitForFunction(async () => (await caches.keys()).length > 0)
    await page.reload(); await context.setOffline(true); await page.reload()
    await page.getByText('8 learning').waitFor()
    await shot('home-after')
    await context.setOffline(false); await page.evaluate(() => localStorage.clear()); await page.reload()
    }

    // Drill every line without a connection or a server, playing by the app's own prompts ("Show me").
    async function drill() {
    await page.evaluate(() => navigator.serviceWorker.ready)
    await page.waitForFunction(async () => (await caches.keys()).length > 0)
    // Pieces jump instead of sliding, and the opponent replies faster, to keep the test short.
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.addInitScript(() => { const wait = window.setTimeout; window.setTimeout = (f, t, ...a) => wait(f, t === 550 || t === 1100 ? 50 : t, ...a) })
    await page.reload(); await context.setOffline(true); server.kill()
    await page.reload()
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
      await page.waitForTimeout(90) // let the pieces settle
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
      if (n > 220) throw new Error('the drill never ends')
    }
    assert.equal(replies.size, content.lines.length, 'every line came up')
    }
  } finally {
    await browser.close(); server.kill()
  }
})().catch((e) => { console.error(e); process.exit(1) })
