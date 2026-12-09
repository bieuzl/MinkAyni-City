import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const PREFIXO_CIFRADO = 'enc:v1:';
export const MARCADOR_REDACTED = '[REDACTED]';

const CHAVES_SENSIVEIS_RE = /(?:^|[_-])(?:api[_-]?key|token|secret|password|senha|private[_-]?key|access[_-]?key|authorization|cookie|credentials?|chave[_-]?secreta)$|^(?:accessToken|refreshToken|clientSecret)$/i;

export function nomeDeSegredo(chave: string): boolean {
  return CHAVES_SENSIVEIS_RE.test(chave);
}

export interface OpcoesCofreSegredos {
  dataDir: string;
  masterKeyHex?: string;
}

export interface CofreSegredos {
  readonly origemChave: 'safeStorage' | 'env' | 'arquivo-local';
  encrypt(valorPlano: string): string;
  decrypt(valor: string): string;
  cifrarObjetoConfig<T>(obj: T): { valor: T; cifrouTextoPuro: boolean };
  decifrarObjetoConfig<T>(obj: T): { valor: T; encontrouTextoPuro: boolean };
  mesclarRedacted<T>(novoCfg: T, atualCfg: T): T;
}

export function ehValorEncriptado(val: unknown): val is string {
  return typeof val === 'string' && val.startsWith(PREFIXO_CIFRADO);
}

function validarChaveHex32Bytes(hex: string | undefined): Buffer | null {
  if (typeof hex !== 'string') return null;
  const limpo = hex.trim();
  if (!/^[0-9a-fA-F]{64}$/.test(limpo)) return null;
  return Buffer.from(limpo, 'hex');
}

function carregarOuCriarChaveFallbackLocal(dataDir: string): Buffer {
  fs.mkdirSync(dataDir, { recursive: true });
  const keyPath = path.join(dataDir, 'vault.key');
  if (fs.existsSync(keyPath)) {
    try {
      const conteudo = fs.readFileSync(keyPath, 'utf8').trim();
      const buf = validarChaveHex32Bytes(conteudo);
      if (buf) return buf;
    } catch {
      // Regenera se corrompido
    }
  }
  const novaChave = crypto.randomBytes(32);
  fs.writeFileSync(keyPath, novaChave.toString('hex') + '\n', { mode: 0o600 });
  try { fs.chmodSync(keyPath, 0o600); } catch {}
  return novaChave;
}

export function criarCofreSegredos(opcoes: OpcoesCofreSegredos): CofreSegredos {
  let chave: Buffer;
  let origemChave: 'safeStorage' | 'env' | 'arquivo-local';

  const chaveParam = validarChaveHex32Bytes(opcoes.masterKeyHex);
  const chaveEnv = validarChaveHex32Bytes(process.env.AYLLU_VAULT_KEY);

  if (chaveParam) {
    chave = chaveParam;
    origemChave = process.env.AYLLU_ELECTRON_IMPORT === '1' ? 'safeStorage' : 'env';
  } else if (chaveEnv) {
    chave = chaveEnv;
    origemChave = process.env.AYLLU_ELECTRON_IMPORT === '1' ? 'safeStorage' : 'env';
  } else {
    chave = carregarOuCriarChaveFallbackLocal(opcoes.dataDir);
    origemChave = 'arquivo-local';
    console.warn('[Ayllu SecretVault] Aviso: cofre do SO (safeStorage) indisponivel fora do app desktop; usando chave local com permissao 0600 em AYLLU_DATA_DIR/vault.key.');
  }

  function encrypt(valorPlano: string): string {
    if (typeof valorPlano !== 'string' || !valorPlano.trim()) return '';
    if (ehValorEncriptado(valorPlano)) return valorPlano;
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', chave, iv);
    const enc = Buffer.concat([cipher.update(valorPlano, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `${PREFIXO_CIFRADO}${iv.toString('hex')}:${tag.toString('hex')}:${enc.toString('hex')}`;
  }

  function decrypt(valor: string): string {
    if (typeof valor !== 'string' || !valor.trim()) return '';
    if (!ehValorEncriptado(valor)) return valor;
    const corpo = valor.slice(PREFIXO_CIFRADO.length);
    const partes = corpo.split(':');
    if (partes.length !== 3) return '';
    const [ivHex, tagHex, ctHex] = partes;
    if (!ivHex || !tagHex || !ctHex) return '';
    try {
      const iv = Buffer.from(ivHex, 'hex');
      const tag = Buffer.from(tagHex, 'hex');
      const ct = Buffer.from(ctHex, 'hex');
      const decipher = crypto.createDecipheriv('aes-256-gcm', chave, iv);
      decipher.setAuthTag(tag);
      const plain = Buffer.concat([decipher.update(ct), decipher.final()]);
      return plain.toString('utf8');
    } catch {
      return '';
    }
  }

  function transformarRecursivo(
    valor: unknown,
    modo: 'encrypt' | 'decrypt',
    estado: { tocouTextoPuro: boolean }
  ): unknown {
    if (valor === null || valor === undefined) return valor;
    if (Array.isArray(valor)) {
      return valor.map(item => transformarRecursivo(item, modo, estado));
    }
    if (typeof valor === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(valor as Record<string, unknown>)) {
        if (nomeDeSegredo(k) && typeof v === 'string') {
          const limpo = v.trim();
          if (!limpo) {
            out[k] = '';
          } else if (modo === 'encrypt') {
            if (!ehValorEncriptado(limpo)) estado.tocouTextoPuro = true;
            out[k] = encrypt(limpo);
          } else {
            if (!ehValorEncriptado(limpo)) estado.tocouTextoPuro = true;
            out[k] = decrypt(limpo);
          }
        } else {
          out[k] = transformarRecursivo(v, modo, estado);
        }
      }
      return out;
    }
    return valor;
  }

  function cifrarObjetoConfig<T>(obj: T): { valor: T; cifrouTextoPuro: boolean } {
    const estado = { tocouTextoPuro: false };
    const valor = transformarRecursivo(obj, 'encrypt', estado) as T;
    return { valor, cifrouTextoPuro: estado.tocouTextoPuro };
  }

  function decifrarObjetoConfig<T>(obj: T): { valor: T; encontrouTextoPuro: boolean } {
    const estado = { tocouTextoPuro: false };
    const valor = transformarRecursivo(obj, 'decrypt', estado) as T;
    return { valor, encontrouTextoPuro: estado.tocouTextoPuro };
  }

  function mesclarNo(novo: unknown, atual: unknown): unknown {
    if (novo === null || novo === undefined) return novo;
    if (Array.isArray(novo)) {
      const atualArr = Array.isArray(atual) ? atual : [];
      return novo.map((item, idx) => {
        if (item && typeof item === 'object' && !Array.isArray(item) && 'id' in item) {
          const idItem = (item as Record<string, unknown>).id;
          const match = atualArr.find(
            a => a && typeof a === 'object' && !Array.isArray(a) && (a as Record<string, unknown>).id === idItem
          );
          return mesclarNo(item, match);
        }
        return mesclarNo(item, atualArr[idx]);
      });
    }
    if (typeof novo === 'object') {
      const atualObj = (atual && typeof atual === 'object' && !Array.isArray(atual))
        ? (atual as Record<string, unknown>)
        : {};
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(novo as Record<string, unknown>)) {
        if (nomeDeSegredo(k) && v === MARCADOR_REDACTED) {
          const existente = atualObj[k];
          out[k] = typeof existente === 'string' ? decrypt(existente) : '';
        } else {
          out[k] = mesclarNo(v, atualObj[k]);
        }
      }
      return out;
    }
    return novo;
  }

  function mesclarRedacted<T>(novoCfg: T, atualCfg: T): T {
    return mesclarNo(novoCfg, atualCfg) as T;
  }

  return {
    origemChave,
    encrypt,
    decrypt,
    cifrarObjetoConfig,
    decifrarObjetoConfig,
    mesclarRedacted
  };
}
