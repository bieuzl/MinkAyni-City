import { Cancelado } from './ai-adapters.js';

export interface PedidoProjeto {
  texto: string;
  modo: 'auto' | 'chat' | 'tarefa';
  revisarPrompt: boolean;
  salaAlvo: string;
  agenteAlvo: string;
}

export interface EstadoFilaProjeto {
  fila: PedidoProjeto[];
  rodando: boolean;
  abortAtual: AbortController | null;
}

export function cancelarFilaProjeto(rt: EstadoFilaProjeto) {
  rt.fila.length = 0;
  rt.abortAtual?.abort(new Cancelado());
}

interface DependenciasFila<Projeto extends EstadoFilaProjeto> {
  executar: (rt: Projeto, item: PedidoProjeto, sig: AbortSignal) => Promise<void>;
  aoAtualizar: () => void;
  aoFalhar: (rt: Projeto, erro: unknown) => void;
}

export function criarFilaProjeto<Projeto extends EstadoFilaProjeto>({
  executar, aoAtualizar, aoFalhar
}: DependenciasFila<Projeto>) {
  return async function processarFilaProjeto(rt: Projeto) {
    if (rt.rodando) return;
    rt.rodando = true;
    try {
      let item: PedidoProjeto | undefined;
      while ((item = rt.fila.shift()) !== undefined) {
        const ctrl = new AbortController();
        rt.abortAtual = ctrl;
        try {
          aoAtualizar();
          await executar(rt, item, ctrl.signal);
        } catch (erro) {
          if (!(erro instanceof Cancelado)) aoFalhar(rt, erro);
        } finally {
          rt.abortAtual = null;
        }
      }
    } finally {
      rt.rodando = false;
      aoAtualizar();
    }
  };
}
