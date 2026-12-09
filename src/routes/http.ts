import type { IncomingMessage, ServerResponse } from 'node:http';

type RotaApi = (q: IncomingMessage, r: ServerResponse, urlObj: URL) => void | Promise<void>;
export type RotasApi = Record<string, RotaApi>;

export function responderJson(r: ServerResponse, status: number, payload: unknown): void {
  r.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff'
  });
  r.end(JSON.stringify(payload));
}

export function lerJsonBody(q: IncomingMessage, maxBytes = 1024 * 1024): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    q.on('data', c => {
      total += c.length;
      if (total > maxBytes) { reject(new Error('Payload excede o limite permitido.')); q.destroy(); return; }
      chunks.push(c);
    });
    q.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(new Error('JSON inválido no corpo da requisição.')); }
    });
    q.on('error', reject);
  });
}
