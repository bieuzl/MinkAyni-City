import semver from 'semver';
import { z } from 'zod';

const API_RELEASE_URL = 'https://api.github.com/repos/bieuzl/ayllu/releases/latest';
const RELEASES_URL = 'https://github.com/bieuzl/ayllu/releases/';
const ERRO_RELEASE_INVALIDA = 'O GitHub retornou dados inválidos para a versão mais recente.';

const releaseSchema = z.object({
  tag_name: z.string(),
  html_url: z.string(),
  published_at: z.unknown().optional()
});

type ResultadoAtualizacao =
  | {
    status: 200;
    payload: {
      currentVersion: string;
      latestVersion: string;
      updateAvailable: boolean;
      releaseUrl: string;
      publishedAt: string | null;
    };
  }
  | { status: 502 | 503 | 504; payload: { ok: false; erro: string } };

function erroAtualizacao(status: 502 | 503 | 504, erro: string): ResultadoAtualizacao {
  return { status, payload: { ok: false, erro } };
}

export async function consultarAtualizacoes(currentVersion: string): Promise<ResultadoAtualizacao> {
  const signal = AbortSignal.timeout(5000);
  try {
    const response = await fetch(API_RELEASE_URL, {
      headers: { 'User-Agent': 'Ayllu', Accept: 'application/vnd.github+json' },
      redirect: 'error',
      signal
    });
    if (response.status === 403 || response.status === 429) {
      return erroAtualizacao(503, 'O GitHub limitou a consulta de atualizações. Tente novamente mais tarde.');
    }
    if (!response.ok) {
      return erroAtualizacao(502, 'O GitHub não conseguiu informar a versão mais recente. Tente novamente mais tarde.');
    }

    const dados: unknown = await response.json();
    const release = releaseSchema.safeParse(dados);
    if (!release.success) {
      return erroAtualizacao(502, ERRO_RELEASE_INVALIDA);
    }

    const { tag_name, html_url, published_at } = release.data;
    const tag = semver.parse(tag_name);
    const releaseUrl = URL.parse(html_url)?.href;
    if (!tag || !releaseUrl?.startsWith(RELEASES_URL)) {
      return erroAtualizacao(502, ERRO_RELEASE_INVALIDA);
    }

    return {
      status: 200,
      payload: {
        currentVersion,
        latestVersion: tag.raw.trim().replace(/^v/, ''),
        updateAvailable: semver.gt(tag, currentVersion),
        releaseUrl,
        publishedAt: typeof published_at === 'string' ? published_at : null
      }
    };
  } catch (err) {
    if (signal.aborted) {
      return erroAtualizacao(504, 'O GitHub demorou para responder. Tente novamente.');
    }
    if (err instanceof SyntaxError) {
      return erroAtualizacao(502, ERRO_RELEASE_INVALIDA);
    }
    return erroAtualizacao(503, 'Não foi possível conectar ao GitHub. Verifique a conexão e tente novamente.');
  }
}
