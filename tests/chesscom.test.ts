import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { Chess } from 'chess.js'
import { buildOpening } from '../src/lib/book.ts'
import { fetchGames, readGame, type Game } from '../src/lib/chesscom.ts'
import { findDeparture, report } from '../src/lib/deviations.ts'
import { mergeGames, readLibrary } from '../src/lib/games.ts'
import { mainRatings, settledLevel } from '../src/lib/level.ts'

const load = (id: string) => buildOpening(JSON.parse(readFileSync(new URL(`../src/content/${id}.json`, import.meta.url), 'utf8')))
const [italian, caro, slav, london] = ['italian', 'caro-kann', 'slav', 'london'].map(load)

/** A game the way Chess.com's API sends it, clock comments included. */
function raw(moves: string, { as = 'white', me = 'win', them = 'resigned', n = 1, ...rest }: Record<string, any> = {}) {
  const c = new Chess()
  const body = moves.split(' ').map((m, i) => `${Math.floor(i / 2) + 1}${i % 2 ? '...' : '.'} ${c.move(m).san} {[%clk 0:09:5${i % 10}.1]}`).join(' ')
  const mine = { username: 'TestPlayer', rating: 640, result: me, '@id': 'x' }
  const other = { username: 'Somebody', rating: 655, result: them, '@id': 'y' }
  return {
    url: `https://www.chess.com/game/live/${n}`, end_time: 1_790_000_000 + n, rated: true, time_class: 'rapid', time_control: '600', rules: 'chess',
    pgn: `[Event "Live Chess"]\n[Site "Chess.com"]\n[White "a"]\n[Black "b"]\n[Result "1-0"]\n\n${body} 1-0\n`,
    white: as === 'white' ? mine : other, black: as === 'white' ? other : mine, ...rest,
  }
}
const game = (moves: string, o = {}) => readGame(raw(moves, o), 'testplayer') as Game

describe('reading games', () => {
  test('moves, side and result, whatever the capitals in the username', () => {
    expect(game('e4 e5 Nf3', { as: 'black', me: 'checkmated', them: 'win' })).toMatchObject({ side: 'black', outcome: 'loss', result: 'checkmated', rating: 640, moves: ['e4', 'e5', 'Nf3'], opponent: { name: 'Somebody', rating: 655 } })
    expect(game('e4 e5', { me: 'agreed', them: 'agreed' }).outcome).toBe('draw')
  })
  test('games I abandoned are skipped, as either color', () => {
    expect(readGame(raw('e4 e5 Nf3', { me: 'abandoned', them: 'win' }), 'TestPlayer')).toBeUndefined()
    expect(readGame(raw('e4 e5 Nf3', { as: 'black', me: 'abandoned', them: 'win' }), 'TestPlayer')).toBeUndefined()
  })
  test('games I lost on time count, however short', () => {
    expect(game('e4 e5', { me: 'timeout', them: 'win' })).toMatchObject({ outcome: 'loss', result: 'timeout' })
  })
  test('games my opponent abandoned count', () => {
    expect(game('e4 e5 Nf3', { them: 'abandoned' })).toMatchObject({ outcome: 'win' })
  })
  test('variants, other people’s games, empty and damaged games are skipped', () => {
    for (const g of [raw('e4', { rules: 'chess960' }), raw('e4', { rules: 'bughouse' }), raw('e4', { pgn: '1. e4 e5 2. Ke5' }), raw('e4', { pgn: '[Event "x"]\n\n*' }), {}, null])
      expect(readGame(g, 'testplayer')).toBeUndefined()
    expect(readGame(raw('e4'), 'someone_else')).toBeUndefined()
  })
})

describe('fetching', () => {
  const base = 'https://api.chess.com/pub/player/testplayer/games'
  const server = (pages: Record<string, unknown>, log: string[] = []) => async (url: string) => {
    log.push(url)
    return url in pages ? new Response(JSON.stringify(pages[url])) : new Response('{}', { status: 404 })
  }
  const pages = {
    [`${base}/archives`]: { archives: [`${base}/2026/10`, `${base}/2026/11`, `${base}/2026/12`] },
    [`${base}/2026/10`]: { games: [raw('e4', { n: 1 })] },
    [`${base}/2026/11`]: { games: [raw('e4', { n: 2 }), raw('e4', { n: 3, me: 'abandoned', them: 'win' })] },
    [`${base}/2026/12`]: { games: [raw('e4', { n: 4 }), raw('d4', { n: 5 })] },
  }
  test('newest months first, newest games first, without the abandoned one', async () => {
    const log: string[] = []
    const games = await fetchGames('TestPlayer', server(pages, log), { months: 2 })
    expect(games.map((g) => g.id.split('/').pop())).toEqual(['5', '4', '2'])
    expect(log).toEqual([`${base}/archives`, `${base}/2026/12`, `${base}/2026/11`])
  })
  test('stops at the limit', async () => {
    expect(await fetchGames('testplayer', server(pages), { limit: 2 })).toHaveLength(2)
  })
  test('explains every kind of failure', async () => {
    const status = (n: number) => async () => new Response('{}', { status: n })
    await expect(fetchGames('nobody_here', status(404))).rejects.toThrow('doesn’t know that username')
    await expect(fetchGames('testplayer', status(429))).rejects.toThrow('busy')
    await expect(fetchGames('testplayer', status(500))).rejects.toThrow('had a problem')
    await expect(fetchGames('testplayer', async () => { throw new TypeError('Load failed') })).rejects.toThrow('internet connection')
    await expect(fetchGames('testplayer', async () => new Response('<html>'))).rejects.toThrow('unexpected')
    await expect(fetchGames('../evil', status(200))).rejects.toThrow('doesn’t look like')
  })
  test('a new player without games is not an error', async () => {
    expect(await fetchGames('testplayer', server({ [`${base}/archives`]: { archives: [] } }))).toEqual([])
  })
})

describe('finding who left the line first', () => {
  test('me', () => {
    expect(findDeparture(game('e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5'), [italian])).toMatchObject({ by: 'me', played: 'Ng5', ply: 6, step: { san: 'd3' } })
    expect(findDeparture(game('e4 e5 Nf3', { as: 'black' }), [italian, caro])).toMatchObject({ by: 'me', played: 'e5', opening: 'caro-kann', ply: 1 })
  })
  test('my opponent', () => {
    expect(findDeparture(game('e4 e5 Nf3 Nc6 Bc4 g6 d3 Bg7'), [italian])).toMatchObject({ by: 'opponent', played: 'g6', ply: 5 })
    expect(findDeparture(game('e4 d5 exd5'), [italian])).toMatchObject({ by: 'opponent', played: 'd5', ply: 1 })
  })
  test('nobody', () => {
    const line = (o: typeof italian) => o.lines[0].steps.map((s) => s.san).join(' ')
    expect(findDeparture(game(line(italian) + ' Ba7 a4'), [italian])).toMatchObject({ by: 'nobody', line: { id: 'main' } })
    expect(findDeparture(game(line(slav), { as: 'black' }), [slav])).toMatchObject({ by: 'nobody' })
    expect(findDeparture(game('e4 e5 Nf3'), [italian])).toMatchObject({ by: 'nobody' })
  })
  test('a missed Punish chance is mine', () => {
    expect(findDeparture(game('e4 e5 Nf3 f6 Nc3 d6'), [italian])).toMatchObject({ by: 'me', step: { san: 'Nxe5' }, played: 'Nc3' })
  })
  test('the same position by another move order still counts as in the line', () => {
    expect(findDeparture(game('d4 e6 Bf4 d5 e3 Bd6 Bg3 Nf6'), [london])).toMatchObject({ by: 'me', played: 'Bg3', step: { san: 'Nf3' } })
  })
  test('other openings, and openings still locked, are left alone', () => {
    expect(findDeparture(game('d4 d5 c4'), [italian])).toBeUndefined()
    expect(findDeparture(game('c4 e5', { as: 'black' }), [caro, slav])).toBeUndefined()
    expect(findDeparture(game('e4 e5', { as: 'black' }), [italian])).toBeUndefined()
  })
})

test('the report counts habits and suggests frequent uncovered replies', () => {
  const games = [
    ...[1, 2, 3].map((n) => game('e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5', { n })),
    game('e4 e5 Nf3 Nc6 Bc4 Nf6 Nc3 Bc5', { n: 4 }),
    ...[5, 6].map((n) => game('e4 d5 exd5 Qxd5', { n })),
    game('e4 e5 Nf3 Nc6 Bc4 g6', { n: 7 }),
  ]
  const r = report(games, [italian])
  expect(r.games).toBe(7)
  expect(r.mine).toHaveLength(1)
  expect(r.mine[0]).toMatchObject({ count: 4, step: { san: 'd3' }, played: [{ san: 'Ng5', count: 3 }, { san: 'Nc3', count: 1 }] })
  expect(r.gaps).toMatchObject([{ san: 'd5', count: 2, moves: '1. e4' }]) // …g6 came up only once
})

test('importing again adds only new games', () => {
  const [a, b, c] = [1, 2, 3].map((n) => game('e4', { n }))
  const { fresh, all } = mergeGames([b, a], [c, b])
  expect(fresh).toEqual([c])
  expect(all).toEqual([c, b, a])
})

test('damaged saved games are ignored instead of crashing', () => {
  for (const bad of [null, '', '{', 'null', '{"username":"x"}', '{"username":"x","checked":1,"games":[{}]}'])
    expect(readLibrary(bad)).toEqual({ username: '', games: [], checked: 0 })
})

describe('training level', () => {
  const same = (n: number, r: number) => Array(n).fill(r)
  test('one good or bad evening changes nothing', () => {
    expect(settledLevel([830, 815, 805, ...same(7, 760)], 600)).toBe(600)
    expect(settledLevel([780, 790, 795, ...same(7, 830)], 800)).toBe(800)
  })
  test('moves up once the rating has settled, by as much as it takes', () => {
    expect(settledLevel(same(10, 815), 600)).toBe(800)
    expect(settledLevel(same(10, 1130), 600)).toBe(1000)
  })
  test('moves down only when clearly lower, and never below 600', () => {
    expect(settledLevel(same(10, 770), 800)).toBe(800)
    expect(settledLevel(same(10, 700), 800)).toBe(600)
    expect(settledLevel(same(10, 350), 600)).toBe(600)
  })
  test('needs ten games', () => expect(settledLevel(same(9, 1500), 600)).toBe(600))
  test('uses the time control played most, and only rated games', () => {
    const games = [game('e4', { time_class: 'bullet', n: 9 }), game('e4', { rated: false, n: 8 }), ...[1, 2].map((n) => game('e4', { n }))]
    expect(mainRatings(games)).toEqual({ timeClass: 'rapid', ratings: [640, 640] })
  })
})
