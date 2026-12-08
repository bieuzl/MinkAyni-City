import crypto from 'node:crypto';
import type { IncomingMessage } from 'node:http';

export const HEADER_TOKEN_AYLLU = 'x-ayllu-token';
export const WS_SUBPROTOCOL_APP = 'ayllu-v1';
export const WS_SUBPROTOCOL_TOKEN_PREFIX = 'ayllu-token.';

export interface OpcoesSegurancaHttp {
  porta: number;
  hostBind: string;
  sessionToken: string;
  isApi: boolean;
  isPublicHealth: boolean;
}

export interface ResultadoVerificacaoHttp {
  ok: boolean;
  status: 200 | 401 | 403;
  erro?: string;
}

export interface InfoHandshakeWs {
  origin?: string;
  req: IncomingMessage;
  secure?: boolean;
}

export interface OpcoesSegurancaWs {
  porta: number;
  hostBind: string;
  sessionToken: string;
}

export function gerarTokenSessao(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function compararTokenSeguro(fornecido: string | undefined | null, esperado: string): boolean {
  if (typeof fornecido !== 'string' || !fornecido || !esperado) return false;
  const bufA = Buffer.from(fornecido, 'utf8');
  const bufB = Buffer.from(esperado, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function obterHostsPermitidos(porta: number): string[] {
  return [`127.0.0.1:${porta}`, `localhost:${porta}`];
}

export function obterOrigensPermitidas(porta: number, hostBind: string, hostHeader?: string): string[] {
  const base = [`http://127.0.0.1:${porta}`, `http://localhost:${porta}`];
  if (hostBind === '0.0.0.0' && hostHeader && /^[a-zA-Z0-9._-]+(?::\d{1,5})?$/.test(hostHeader)) {
    base.push(`http://${hostHeader}`, `https://${hostHeader}`);
  }
  return base;
}

export function validarHostHttp(hostHeader: string | undefined, porta: number, hostBind: string): boolean {
  if (!hostHeader || typeof hostHeader !== 'string') return false;
  const limpo = hostHeader.trim().toLowerCase();
  if (!limpo) return false;
  const permitidos = obterHostsPermitidos(porta);
  if (permitidos.includes(limpo)) return true;
  if (hostBind === '0.0.0.0') {
    const m = /^([a-z0-9.-]+):(\d{1,5})$/.exec(limpo);
    if (m && Number(m[2]) === porta) return true;
  }
  return false;
}

export function validarOriginHttp(
  originHeader: string | undefined,
  porta: number,
  hostBind: string,
  hostHeader?: string
): boolean {
  if (originHeader === undefined || originHeader === '') return true;
  let parsed: URL;
  try {
    parsed = new URL(originHeader);
  } catch {
    return false;
  }
  const permitidas = obterOrigensPermitidas(porta, hostBind, hostHeader);
  return permitidas.includes(parsed.origin);
}

export function extrairHeaderUnico(val: string | string[] | undefined): string {
  if (Array.isArray(val)) return String(val[0] ?? '').trim();
  return typeof val === 'string' ? val.trim() : '';
}

export function extrairTokenHttp(req: IncomingMessage): string {
  return extrairHeaderUnico(req.headers[HEADER_TOKEN_AYLLU]);
}

export function extrairTokenWs(req: IncomingMessage): string {
  const headerToken = extrairTokenHttp(req);
  if (headerToken) return headerToken;
  const rawProto = extrairHeaderUnico(req.headers['sec-websocket-protocol']);
  if (!rawProto) return '';
  const partes = rawProto.split(',').map(p => p.trim()).filter(Boolean);
  for (const p of partes) {
    if (p.startsWith(WS_SUBPROTOCOL_TOKEN_PREFIX)) {
      return p.slice(WS_SUBPROTOCOL_TOKEN_PREFIX.length).trim();
    }
  }
  return '';
}

export function verificarRequisicaoHttp(req: IncomingMessage, opts: OpcoesSegurancaHttp): ResultadoVerificacaoHttp {
  const hostHeader = extrairHeaderUnico(req.headers.host);
  if (!validarHostHttp(hostHeader, opts.porta, opts.hostBind)) {
    return { ok: false, status: 403, erro: 'Header Host nao autorizado.' };
  }

  const originHeader = extrairHeaderUnico(req.headers.origin);
  if (originHeader && !validarOriginHttp(originHeader, opts.porta, opts.hostBind, hostHeader)) {
    return { ok: false, status: 403, erro: 'Origem cross-origin nao autorizada.' };
  }

  if (opts.isApi && !opts.isPublicHealth) {
    const token = extrairTokenHttp(req);
    if (!compararTokenSeguro(token, opts.sessionToken)) {
      return { ok: false, status: 401, erro: 'Token de sessao ausente ou invalido.' };
    }
  }

  return { ok: true, status: 200 };
}

export function verificarHandshakeWs(info: InfoHandshakeWs, opts: OpcoesSegurancaWs): boolean {
  const req = info.req;
  const hostHeader = extrairHeaderUnico(req.headers.host);
  if (!validarHostHttp(hostHeader, opts.porta, opts.hostBind)) {
    return false;
  }

  const originHeader = (info.origin ?? extrairHeaderUnico(req.headers.origin)).trim();
  if (!originHeader) {
    return false;
  }

  if (!validarOriginHttp(originHeader, opts.porta, opts.hostBind, hostHeader)) {
    return false;
  }

  const token = extrairTokenWs(req);
  if (!compararTokenSeguro(token, opts.sessionToken)) {
    return false;
  }

  return true;
}

export function selecionarSubprotocoloWs(protocolos: Set<string>): string | false {
  if (protocolos.has(WS_SUBPROTOCOL_APP)) return WS_SUBPROTOCOL_APP;
  return false;
}

const CAMPOS_SENSIVEIS_RE = /^(api[_-]?key|token|access[_-]?token|refresh[_-]?token|secret|client[_-]?secret|password|senha|private[_-]?key|authorization|cookie|credential|credentials|chave[_-]?secreta)$/i;

export function sanitizarSegredosRecursivo<T>(valor: T): T {
  if (valor === null || valor === undefined) return valor;
  if (Array.isArray(valor)) {
    return valor.map(item => sanitizarSegredosRecursivo(item)) as unknown as T;
  }
  if (typeof valor === 'object') {
    const saida: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(valor as Record<string, unknown>)) {
      if (CAMPOS_SENSIVEIS_RE.test(k)) {
        saida[k] = typeof v === 'string' && v.trim() ? '[REDACTED]' : '';
      } else {
        saida[k] = sanitizarSegredosRecursivo(v);
      }
    }
    return saida as T;
  }
  return valor;
}

export function montarHeaderCsp(porta: number): string {
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob:",
    `connect-src 'self' http://127.0.0.1:${porta} http://localhost:${porta} ws://127.0.0.1:${porta} ws://localhost:${porta}`,
    'frame-src https: http:',
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'"
  ].join('; ');
}
