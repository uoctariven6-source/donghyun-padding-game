// lib/db.js — 《동현의 패딩 찾기》 전용 Postgres(Neon) 저장소
// 프로덕션(Render): DATABASE_URL + pg (5432)
// 로컬 검증: DB_DRIVER=neon (@neondatabase/serverless, 443 WebSocket) 또는 DB_DRIVER=memory
// 이 프로젝트만의 padding_* 테이블만 사용한다 (다른 프로젝트 테이블 불간섭).

const TABLES_SQL = [
  `CREATE TABLE IF NOT EXISTS padding_rounds (
    id BIGSERIAL PRIMARY KEY,
    round_no INT NOT NULL,
    seed BIGINT NOT NULL,
    target_traits JSONB NOT NULL DEFAULT '{}'::jsonb,
    result TEXT,
    winner_name TEXT,
    failed_by TEXT,
    ended_by TEXT,
    paddings_left INT,
    duration_ms INT,
    started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    ended_at TIMESTAMPTZ
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS padding_rounds_round_no_idx ON padding_rounds (round_no)`,
  `CREATE TABLE IF NOT EXISTS padding_hall_of_fame (
    id BIGSERIAL PRIMARY KEY,
    player_name TEXT NOT NULL,
    round_no INT NOT NULL,
    duration_ms INT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS padding_hall_of_fame_idx ON padding_hall_of_fame (duration_ms, created_at)`,
  `CREATE TABLE IF NOT EXISTS padding_events (
    id BIGSERIAL PRIMARY KEY,
    round_no INT NOT NULL,
    kind TEXT NOT NULL,
    player_name TEXT,
    padding_code TEXT,
    text TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS padding_events_round_idx ON padding_events (round_no, id)`,
];

function cleanUrl(raw) {
  try {
    const u = new URL(raw);
    u.searchParams.delete('channel_binding');
    return u.toString();
  } catch (_) {
    return raw;
  }
}

function createMemoryStore() {
  const rounds = [];
  const hall = [];
  const events = [];
  let eid = 0;
  return {
    driver: 'memory',
    async init() {},
    async ping() { return 1; },
    async close() {},
    async getLastRoundNo() { return rounds.reduce((m, r) => Math.max(m, r.round_no), 0); },
    async createRound(roundNo, seed, target) {
      if (rounds.some((r) => r.round_no === roundNo)) return;
      rounds.push({ round_no: roundNo, seed, target_traits: target, started_at: new Date(), result: null });
    },
    async finishRound(roundNo, info) {
      const r = rounds.find((x) => x.round_no === roundNo);
      if (!r) return;
      Object.assign(r, {
        result: info.result, winner_name: info.winnerName || null, failed_by: info.failedBy || null,
        ended_by: info.endedBy || null, paddings_left: info.paddingsLeft ?? null,
        duration_ms: info.durationMs ?? null, ended_at: new Date(),
      });
    },
    async addHallOfFame(name, roundNo, durationMs) {
      hall.push({ player_name: name, round_no: roundNo, duration_ms: durationMs, created_at: new Date() });
    },
    async logEvent(roundNo, kind, playerName, paddingCode, text) {
      events.push({ id: ++eid, round_no: roundNo, kind, player_name: playerName || null, padding_code: paddingCode || null, text, created_at: new Date() });
      if (events.length > 500) events.shift();
    },
    async getLeaderboard() {
      const map = new Map();
      for (const h of hall) map.set(h.player_name, (map.get(h.player_name) || 0) + 1);
      return [...map.entries()].map(([name, wins]) => ({ name, wins })).sort((a, b) => b.wins - a.wins);
    },
    async resetForTests() {
      rounds.length = 0; hall.length = 0; events.length = 0;
    },
    async getStats() {
      const wins = rounds.filter((r) => r.result === 'win').length;
      const fails = rounds.filter((r) => r.result === 'fail').length;
      const hof = hall.slice().sort((a, b) => a.duration_ms - b.duration_ms).slice(0, 10)
        .map((h) => ({ playerName: h.player_name, roundNo: h.round_no, durationMs: h.duration_ms, createdAt: h.created_at }));
      const recent = rounds.slice(-12).reverse().map((r) => ({
        roundNo: r.round_no, result: r.result, winnerName: r.winner_name, failedBy: r.failed_by,
        durationMs: r.duration_ms, paddingsLeft: r.paddings_left, endedAt: r.ended_at,
      }));
      return { totalRounds: rounds.length, totalWins: wins, totalFails: fails, hallOfFame: hof, recentRounds: recent, totalEvents: events.length };
    },
  };
}

export async function createStore() {
  const url = process.env.DATABASE_URL || '';
  const driver = process.env.DB_DRIVER || (url ? 'pg' : 'memory');
  if (driver === 'memory' || !url) {
    return createMemoryStore();
  }
  let query;
  let closeFn = async () => {};
  let driverName = driver;
  if (driver === 'neon') {
    const { neon } = await import('@neondatabase/serverless');
    const sql = neon(cleanUrl(url));
    query = async (text, params = []) => {
      // neon HTTP driver: $1..$n 파라미터는 sql.query 로 전달
      const rows = await sql.query(text, params);
      return { rows: Array.isArray(rows) ? rows : [], rowCount: Array.isArray(rows) ? rows.length : 0 };
    };
  } else {
    const pg = (await import('pg')).default;
    const pool = new pg.Pool({ connectionString: cleanUrl(url), max: 4, idleTimeoutMillis: 20000, connectionTimeoutMillis: 10000 });
    pool.on('error', (e) => console.warn('[db] pool error:', e.message));
    query = (text, params = []) => pool.query(text, params);
    closeFn = () => pool.end();
  }

  let ready = false;
  let warnOnce = false;
  async function safeRun(label, text, params) {
    try {
      const r = await query(text, params);
      return r;
    } catch (e) {
      if (!warnOnce) { warnOnce = true; console.warn(`[db] ${label} 실패:`, e.message); }
      return null;
    }
  }

  const store = {
    driver: driverName,
    async init() {
      for (const sql of TABLES_SQL) {
        const r = await safeRun('init', sql);
        if (r === null) return;
      }
      ready = true;
    },
    async ping() {
      const t0 = Date.now();
      const r = await safeRun('ping', 'SELECT 1 AS ok');
      if (!r) return -1;
      return Date.now() - t0;
    },
    async close() { await closeFn(); },
    async getLastRoundNo() {
      const r = await safeRun('getLastRoundNo', 'SELECT COALESCE(MAX(round_no), 0) AS m FROM padding_rounds');
      return r && r.rows[0] ? Number(r.rows[0].m) : 0;
    },
    async createRound(roundNo, seed, target) {
      await safeRun('createRound',
        `INSERT INTO padding_rounds (round_no, seed, target_traits) VALUES ($1, $2, $3::jsonb)
         ON CONFLICT (round_no) DO NOTHING`,
        [roundNo, String(seed), JSON.stringify(target)]);
    },
    async finishRound(roundNo, info) {
      await safeRun('finishRound',
        `UPDATE padding_rounds SET result=$2, winner_name=$3, failed_by=$4, ended_by=$5,
           paddings_left=$6, duration_ms=$7, ended_at=now() WHERE round_no=$1`,
        [roundNo, info.result, info.winnerName || null, info.failedBy || null, info.endedBy || null,
          info.paddingsLeft ?? null, info.durationMs ?? null]);
    },
    async addHallOfFame(name, roundNo, durationMs) {
      await safeRun('addHallOfFame',
        `INSERT INTO padding_hall_of_fame (player_name, round_no, duration_ms) VALUES ($1, $2, $3)`,
        [name, roundNo, durationMs]);
    },
    async logEvent(roundNo, kind, playerName, paddingCode, text) {
      await safeRun('logEvent',
        `INSERT INTO padding_events (round_no, kind, player_name, padding_code, text) VALUES ($1,$2,$3,$4,$5)`,
        [roundNo, kind, playerName || null, paddingCode || null, String(text).slice(0, 300)]);
    },
    async getLeaderboard() {
      const r = await safeRun('leaderboard',
        `SELECT player_name, COUNT(*)::int AS wins FROM padding_hall_of_fame GROUP BY player_name ORDER BY wins DESC, MAX(created_at) ASC`);
      if (!r) return [];
      return r.rows.map((x) => ({ name: x.player_name, wins: Number(x.wins) }));
    },
    async resetForTests() {
      for (const t of ['padding_events', 'padding_hall_of_fame', 'padding_rounds']) {
        await safeRun('reset', `TRUNCATE TABLE ${t} RESTART IDENTITY`);
      }
    },
    async getStats() {
      const out = { totalRounds: 0, totalWins: 0, totalFails: 0, hallOfFame: [], recentRounds: [], totalEvents: 0 };
      const a = await safeRun('stats.rounds', `SELECT COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE result='win')::int AS wins,
          COUNT(*) FILTER (WHERE result='fail')::int AS fails FROM padding_rounds`);
      if (a && a.rows[0]) { out.totalRounds = a.rows[0].total; out.totalWins = a.rows[0].wins; out.totalFails = a.rows[0].fails; }
      const b = await safeRun('stats.hof', `SELECT player_name, round_no, duration_ms, created_at FROM padding_hall_of_fame ORDER BY duration_ms ASC, created_at ASC LIMIT 10`);
      if (b) out.hallOfFame = b.rows.map((r) => ({ playerName: r.player_name, roundNo: r.round_no, durationMs: r.duration_ms, createdAt: r.created_at }));
      const c = await safeRun('stats.recent', `SELECT round_no, result, winner_name, failed_by, duration_ms, paddings_left, ended_at FROM padding_rounds WHERE ended_at IS NOT NULL ORDER BY round_no DESC LIMIT 12`);
      if (c) out.recentRounds = c.rows.map((r) => ({ roundNo: r.round_no, result: r.result, winnerName: r.winner_name, failedBy: r.failed_by, durationMs: r.duration_ms, paddingsLeft: r.paddings_left, endedAt: r.ended_at }));
      const d = await safeRun('stats.events', `SELECT COUNT(*)::int AS total FROM padding_events`);
      if (d && d.rows[0]) out.totalEvents = d.rows[0].total;
      return out;
    },
  };
  return store;
}
