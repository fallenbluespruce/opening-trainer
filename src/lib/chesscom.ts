// Reads recent games from Chess.com's free public API. No login needed.
// Format: https://www.chess.com/news/view/published-data-api
import { Chess } from 'chess.js'
import type { Side } from './book.ts'

export interface Game {
  id: string
  url: string
  side: Side
  /** End of the game, in milliseconds. */
  end: number
  /** bullet, blitz, rapid or daily */
  timeClass: string
  rated: boolean
  rating: number
  opponent: { name: string; rating: number }
  /** The player's own result code, e.g. win, resigned or timeout. */
  result: string
  outcome: 'win' | 'loss' | 'draw' | 'unfinished'
  moves: string[]
}

export type Fetch = (url: string) => Promise<Response>
export class ImportError extends Error {}

const API = 'https://api.chess.com/pub/player/'
const LOSSES = ['checkmated', 'timeout', 'resigned', 'lose', 'abandoned']

/** Turns one game from the API into ours, or returns undefined if it shouldn't count. */
export function readGame(raw: any, username: string): Game | undefined {
  const is = (p: any) => typeof p?.username === 'string' && p.username.toLowerCase() === username.toLowerCase()
  const side: Side | undefined = is(raw?.white) ? 'white' : is(raw?.black) ? 'black' : undefined
  if (!side || raw.rules !== 'chess' || typeof raw.pgn !== 'string' || typeof raw.url !== 'string') return undefined
  const me = raw[side]
  const them = raw[side === 'white' ? 'black' : 'white']
  // Games the player walked away from say nothing about their chess. Losing on time does count.
  if (me.result === 'abandoned') return undefined
  if (/^\[SetUp "1"\]/m.test(raw.pgn)) return undefined // started from a special position
  const chess = new Chess()
  try {
    chess.loadPgn(raw.pgn)
  } catch {
    return undefined
  }
  const moves = chess.history()
  if (!moves.length) return undefined
  return {
    id: raw.url,
    url: raw.url,
    side,
    end: Number(raw.end_time) * 1000,
    timeClass: String(raw.time_class),
    rated: raw.rated === true,
    rating: Number(me.rating),
    opponent: { name: String(them?.username ?? 'Opponent'), rating: Number(them?.rating) },
    result: String(me.result),
    outcome: me.result === 'win' ? 'win' : LOSSES.includes(me.result) ? 'loss' : 'draw',
    moves,
  }
}

/** A game pasted as PGN text, the format Chess.com's share button gives. */
export function pastedGame(text: string, side: Side): Game | undefined {
  const chess = new Chess()
  try {
    chess.loadPgn(text.trim())
  } catch {
    return undefined
  }
  const moves = chess.history()
  const tags = chess.getHeaders()
  if (!moves.length || tags.SetUp === '1') return undefined
  const other = side === 'white' ? 'Black' : 'White'
  const won = tags.Result === '1-0' ? 'white' : tags.Result === '0-1' ? 'black' : undefined
  return {
    id: `pasted:${moves.join(' ')}`,
    url: '',
    side,
    end: Date.now(),
    timeClass: '',
    rated: false,
    rating: NaN,
    opponent: { name: tags[other] && tags[other] !== '?' ? tags[other] : 'Opponent', rating: Number(tags[`${other}Elo`] || NaN) },
    result: '',
    outcome: !won ? 'draw' : won === side ? 'win' : 'loss',
    moves,
  }
}

async function getJson(url: string, get: Fetch) {
  let r: Response
  try {
    r = await get(url)
  } catch {
    throw new ImportError('Couldn’t reach Chess.com. Check your internet connection and try again.')
  }
  if (r.status === 404 || r.status === 410) throw new ImportError('Chess.com doesn’t know that username. Check the spelling.')
  if (r.status === 429) throw new ImportError('Chess.com is busy. Wait a minute and try again.')
  if (!r.ok) throw new ImportError('Chess.com had a problem. Try again later.')
  try {
    return await r.json()
  } catch {
    throw new ImportError('Chess.com sent something unexpected. Try again later.')
  }
}

export const validUsername = (name: string) => /^[A-Za-z0-9_-]{3,30}$/.test(name)

/**
 * The newest games first, at most `limit`, going back at most `months` months with games.
 * One request at a time, because Chess.com blocks parallel ones.
 */
export async function fetchGames(username: string, get: Fetch = (u) => fetch(u), { limit = 150, months = 4 } = {}): Promise<Game[]> {
  if (!validUsername(username)) throw new ImportError('That doesn’t look like a Chess.com username.')
  const list = await getJson(`${API}${username.toLowerCase()}/games/archives`, get)
  const urls: unknown[] = Array.isArray(list?.archives) ? list.archives : []
  const games: Game[] = []
  for (const url of urls.slice(-months).reverse()) {
    if (typeof url !== 'string' || !url.startsWith('https://api.chess.com/')) continue
    const month = await getJson(url, get)
    const raw: any[] = Array.isArray(month?.games) ? month.games : []
    for (const g of raw.reverse()) {
      const game = readGame(g, username)
      if (game && games.push(game) >= limit) break
    }
    if (games.length >= limit) break
  }
  return games.sort((a, b) => b.end - a.end)
}
