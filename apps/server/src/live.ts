/** WebSockets for Node.js: hands each connection to the rooms. */
import type { Server } from 'node:http';
import { WebSocketServer } from 'ws';
import type { Db } from './db.js';
import { LIVE_CONNECTIONS, LIVE_HELLO_TIMEOUT_MS, LIVE_MESSAGE_BYTES, Rooms, TICK_MS } from './rooms.js';
import { nameOf } from './app.js';

export function attachLive(server: Server, { db, allowedOrigins, most = LIVE_CONNECTIONS }: { db: Db; allowedOrigins: string[]; most?: number }): { rooms: Rooms; close(): void } {
  const rooms = new Rooms();
  const sockets = new WebSocketServer({ noServer: true, maxPayload: LIVE_MESSAGE_BYTES });
  server.on('upgrade', (request, socket, head) => {
    const { pathname } = new URL(request.url ?? '/', 'http://x');
    if (pathname !== '/v1/live' || !allowedOrigins.includes(request.headers.origin ?? '') || sockets.clients.size >= most) return void socket.destroy();
    sockets.handleUpgrade(request, socket, head, (ws) => {
      const link = { send: (text: string) => { if (ws.readyState === ws.OPEN && ws.bufferedAmount < 262_144) ws.send(text); }, close: (code: number, reason: string) => ws.close(code, reason) };
      let alive = true;
      ws.on('pong', () => { alive = true; });
      const pulse = setInterval(() => { if (!alive) ws.terminate(); alive = false; ws.ping(); }, 30_000);
      const hello = setTimeout(() => ws.terminate(), LIVE_HELLO_TIMEOUT_MS);
      // The first message may carry the recovery code. A header would be better, but browsers cannot set one here,
      // and an address would end up in logs.
      ws.once('message', async (first, binary) => {
        if (binary) return void ws.close(1003, 'Text messages only');
        const name = await nameOf(db, String(first)).catch(() => undefined);
        if (ws.readyState !== ws.OPEN) return;
        clearTimeout(hello);
        rooms.join(link, name);
        ws.on('message', (data, binary) => {
          if (binary) ws.close(1003, 'Text messages only');
          else rooms.message(link, String(data));
        });
      });
      ws.on('close', () => { clearTimeout(hello); clearInterval(pulse); rooms.leave(link); });
      ws.on('error', () => ws.terminate());
    });
  });
  const timer = setInterval(() => rooms.tick(), TICK_MS);
  return { rooms, close: () => { clearInterval(timer); for (const ws of sockets.clients) ws.terminate(); sockets.close(); } };
}
