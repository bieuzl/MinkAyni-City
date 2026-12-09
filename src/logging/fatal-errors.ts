import type { criarLogger } from './logger.js';

interface OpcoesFalhasFatais {
  logger: Pick<ReturnType<typeof criarLogger>, 'error'>;
  encerrar: () => Promise<void>;
  sair: (codigo: number) => void;
}

type EventoFatal = 'uncaughtException' | 'unhandledRejection' | 'startup';

export function registrarFalhasFatais({ logger, encerrar, sair }: OpcoesFalhasFatais) {
  let falhaEmCurso = false;

  function falhaFatal(evento: EventoFatal, erro: unknown) {
    if (falhaEmCurso) return;
    falhaEmCurso = true;
    process.exitCode = 1;
    logger.error('Falha fatal no processo', { evento, erro });

    const prazo = setTimeout(() => {
      logger.error('Prazo para encerramento gracioso excedido', { evento });
      sair(1);
    }, 5000);
    void Promise.resolve()
      .then(encerrar)
      .catch(erroEncerramento => logger.error('Falha durante encerramento', { erro: erroEncerramento }))
      .finally(() => {
        clearTimeout(prazo);
        sair(1);
      });
  }

  process.on('uncaughtException', erro => falhaFatal('uncaughtException', erro));
  process.on('unhandledRejection', erro => falhaFatal('unhandledRejection', erro));
  return falhaFatal;
}
