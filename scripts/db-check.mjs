// DB 연결 확인 (값 출력 금지) — DB_DRIVER=neon|pg + DATABASE_URL 로 실행
import { createStore } from '../lib/db.js';
const store = await createStore();
await store.init();
const ping = await store.ping();
const lastNo = await store.getLastRoundNo();
console.log(JSON.stringify({ driver: store.driver, pingMs: ping, lastRoundNo: lastNo }));
if (process.argv[2] === 'stats') console.log(JSON.stringify(await store.getStats()));
if (process.argv[2] === 'reset') {
  await store.resetForTests?.();
}
await store.close();
