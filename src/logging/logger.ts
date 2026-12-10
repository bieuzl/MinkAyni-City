import fs from 'node:fs';
import path from 'node:path';

const REDIGIDO = '[REDACTED]';
const LIMITE_BYTES = 5 * 1024 * 1024;
const TOTAL_ARQUIVOS_ANTIGOS = 3;
const CAMPOS_SENSIVEIS = [
  'x-ayllu-token', 'api[_-]?key', 'token', 'access[_-]?token', 'refresh[_-]?token',
  'session[_-]?token', 'client[_-]?secret', 'secret', 'password', 'senha',
  'private[_-]?key', 'master[_-]?key(?:[_-]?hex)?', 'ayllu[_-]vault[_-]key',
  'authorization', 'proxy[_-]authorization', 'cookie', 'set-cookie', 'credentials?'
].join('|');
const CAMPO_SENSIVEL = new RegExp('^(?:' + CAMPOS_SENSIVEIS + ')$', 'i');
const CHAVE_NOMEADA = '((?<![\\w-])["\']?(?:' + CAMPOS_SENSIVEIS + ')["\']?[ \\t]*[:=][ \\t]*)';
const VALOR_NOMEADO = new RegExp(
  CHAVE_NOMEADA + /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[\[{][^\r\n]*|(?:(?:Bearer|Basic)[ \t]+)?[^\s"',;&}\]<>]+)/.source,
  'gi'
);
const CREDENCIAL_DE_AUTORIZACAO = /\b(?:Bearer|Basic)[ \t]+[-\w.~+/=]+/gi;
const CHAVE_CONHECIDA = /(?<![\w-])(?:sk-[\w-]+|AIza[\w-]+|ayllu-token\.[\w.-]+)/g;

export function sanitizarTexto(texto: string) {
  return texto
    .replace(VALOR_NOMEADO, (_todo, prefixo: string) => prefixo + REDIGIDO)
    .replace(CREDENCIAL_DE_AUTORIZACAO, REDIGIDO)
    .replace(CHAVE_CONHECIDA, REDIGIDO);
}

type ValorJson = string | number | boolean | null | ValorJson[] | { [campo: string]: ValorJson };

function sanitizar(valor: unknown, ancestrais: WeakSet<object>, profundidade: number): ValorJson {
  if (typeof valor === 'string') return sanitizarTexto(valor);
  if (typeof valor === 'number' || typeof valor === 'boolean') return valor;
  if (typeof valor === 'bigint') return valor.toString();
  if (valor === null || typeof valor !== 'object') return null;
  if (ancestrais.has(valor)) return '[Circular]';
  if (profundidade >= 20) return '[Limite de profundidade]';

  ancestrais.add(valor);
  try {
    const propriedades = Object.getOwnPropertyDescriptors(valor);
    if (Array.isArray(valor)) {
      return Array.from({ length: valor.length }, (_, i) =>
        sanitizar(propriedades[i]?.value, ancestrais, profundidade + 1)
      );
    }

    const resultado: Record<string, ValorJson> = Object.create(null);
    const ehErro = valor instanceof Error;
    if (ehErro) {
      const { name, stack } = valor;
      resultado.name = typeof name === 'string' ? sanitizarTexto(name) : 'Error';
      if (typeof stack === 'string') resultado.stack = sanitizarTexto(stack);
    }
    for (const [chave, prop] of Object.entries(propriedades)) {
      if (ehErro && (chave === 'stack' || chave === 'name')) continue;
      const detalheErro = ehErro && ['message', 'cause', 'errors'].includes(chave);
      if (!prop.enumerable && !detalheErro) continue;
      resultado[sanitizarTexto(chave)] = CAMPO_SENSIVEL.test(chave)
        ? REDIGIDO
        : sanitizar(prop.value, ancestrais, profundidade + 1);
    }
    return resultado;
  } finally {
    ancestrais.delete(valor);
  }
}

export function sanitizarRegistroLog(registro: unknown): ValorJson {
  return sanitizar(registro, new WeakSet(), 0);
}

interface OpcoesLogger {
  dataDir: string;
  arquivo?: 'ayllu' | 'electron';
  limiteBytes?: number;
}

type Nivel = 'info' | 'warn' | 'error';

export function criarLogger({ dataDir, arquivo = 'ayllu', limiteBytes = LIMITE_BYTES }: OpcoesLogger) {
  const pasta = path.join(dataDir, 'logs');
  const caminho = path.join(pasta, arquivo + '.log');
  const anterior = (numero: number) => path.join(pasta, arquivo + '.' + numero + '.log');

  function rotacionar(seguinteBytes: number) {
    const tamanho = fs.statSync(caminho, { throwIfNoEntry: false })?.size ?? 0;
    if (!tamanho || tamanho + seguinteBytes <= limiteBytes) return;

    fs.rmSync(anterior(TOTAL_ARQUIVOS_ANTIGOS), { force: true });
    for (let i = TOTAL_ARQUIVOS_ANTIGOS - 1; i >= 1; i--) {
      if (fs.existsSync(anterior(i))) fs.renameSync(anterior(i), anterior(i + 1));
    }
    fs.renameSync(caminho, anterior(1));
  }

  function escrever(nivel: Nivel, mensagem: string, metadados?: unknown) {
    let linha: string | undefined;
    try {
      linha = JSON.stringify({
        timestamp: new Date().toISOString(),
        nivel,
        origem: arquivo,
        mensagem: sanitizarTexto(mensagem),
        ...(metadados === undefined ? {} : { metadados: sanitizarRegistroLog(metadados) })
      }) + '\n';
      fs.mkdirSync(pasta, { recursive: true, mode: 0o700 });
      rotacionar(Buffer.byteLength(linha));
      fs.appendFileSync(caminho, linha, { encoding: 'utf8', mode: 0o600 });
    } catch {
      // A falha de escrita ou de serialização nunca deve derrubar o processo.
      try {
        console.error('[Ayllu] Falha ao gravar log.', linha?.trimEnd() ?? '[Registro indisponível]');
      } catch {}
    }
  }

  return {
    info: (mensagem: string, metadados?: unknown) => escrever('info', mensagem, metadados),
    warn: (mensagem: string, metadados?: unknown) => escrever('warn', mensagem, metadados),
    error: (mensagem: string, metadados?: unknown) => escrever('error', mensagem, metadados)
  };
}
