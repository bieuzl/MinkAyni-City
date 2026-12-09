type DadosWs = Buffer | ArrayBuffer | Buffer[];

// Superfície de ws usada pelos handlers, com binaryType padrão 'nodebuffer'.
export interface ConexaoWs {
  readonly readyState: number;
  on(evento: 'close', listener: () => void): void;
  on(evento: 'message', listener: (dados: DadosWs) => void): void;
  send(dados: string): void;
  close(codigo: number, motivo: string): void;
  terminate(): void;
}

export interface EventoWs {
  t: string;
  [campo: string]: unknown;
}

export function criarConexoesWs() {
  const clients = new Set<ConexaoWs>();

  function adicionar(ws: ConexaoWs) {
    clients.add(ws);
    ws.on('close', () => clients.delete(ws));
  }

  function send(evento: EventoWs) {
    for (const ws of clients) {
      if (ws.readyState === 1) ws.send(JSON.stringify(evento));
    }
  }

  function encerrar() {
    for (const ws of clients) {
      try { ws.terminate(); } catch {}
    }
    clients.clear();
  }

  return { adicionar, send, encerrar };
}
