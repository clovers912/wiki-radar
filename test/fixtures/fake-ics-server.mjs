// 시험용 가짜 iCal 서버(127.0.0.1, 평문 HTTP) — 달력 e2e·스크린샷용. 네트워크 밖으로 나가지 않는다.
// GET /<이름>.ics → test/fixtures/calendar/<이름>.ics (work · personal). 그 밖은 404. 받은 요청 경로를 requests 에 남긴다.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'calendar');
const NAMES = new Set(['work', 'personal']);

/**
 * @returns {Promise<{ port: number, url: (name: 'work'|'personal') => string, requests: string[], close: () => Promise<void> }>}
 */
export async function startFakeIcs() {
  const requests = [];
  const server = http.createServer((req, res) => {
    const p = (req.url ?? '').split('?')[0];
    requests.push(`${req.method} ${p}`);
    const m = /^\/([a-z]+)\.ics$/.exec(p);
    if (req.method !== 'GET' || !m || !NAMES.has(m[1])) {
      res.writeHead(404).end();
      return;
    }
    const body = fs.readFileSync(path.join(DIR, `${m[1]}.ics`));
    res.writeHead(200, { 'content-type': 'text/calendar; charset=utf-8', 'content-length': body.length });
    res.end(body);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = /** @type {import('node:net').AddressInfo} */ (server.address()).port;
  return {
    port,
    url: (name) => `http://127.0.0.1:${port}/${name}.ics`,
    requests,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve(undefined));
      }),
  };
}
