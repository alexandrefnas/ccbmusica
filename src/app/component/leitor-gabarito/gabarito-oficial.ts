import type { Alternativa, RespostaLida } from './gabarito-omr';

export interface GabaritoOficial {
  id: string;
  nome: string;
  descricao: string;
  ativo: boolean;
  /** Registros legados sem este campo ja sao consolidados. */
  consolidado?: boolean;
  /** Respostas sequenciais: questão 1 até respostas.length (1 a 40). */
  respostas: readonly Alternativa[];
  /** Ausência de abrangência identifica um registro global legado. */
  abrangencia?: 'global' | 'cidade' | 'setor';
  cidade?: string;
  idSetor?: string;
}

export type StatusCorrecao = 'acerto' | 'erro' | 'em-branco' | 'multipla' | 'duvidosa';

export interface ResultadoCorrecao {
  acertos: number;
  erros: number;
  emBranco: number;
  multiplas: number;
  duvidosas: number;
  total: number;
  nota: number | null;
  questoes: { questao: number; esperada: Alternativa; resposta: Alternativa | null; status: StatusCorrecao }[];
}

/** Registro compacto de uma tentativa. A posição 0 corresponde à questão 1. */
export interface RegistroCorrecaoGabarito {
  idGabarito: string;
  nomeGabarito: string;
  respostasCorretas: Alternativa[];
  respostasAluno: (Alternativa | 'em-branco' | 'multipla')[];
  ordem: number;
  tentativa: 'normal' | 'recuperacao';
  nota: number;
  notaMaxima: number;
}

/** Reutiliza a correção oficial: nenhum novo cálculo da nota ou leitura OMR. */
export function registrarCorrecaoGabarito(
  g: GabaritoOficial, r: ResultadoCorrecao, ordem: number,
  tentativa: RegistroCorrecaoGabarito['tentativa'], notaMaxima: number,
): RegistroCorrecaoGabarito {
  if (r.nota === null || r.duvidosas !== 0 || r.total !== g.respostas.length ||
      r.questoes.length !== r.total || !Number.isInteger(ordem) || ordem < 0 ||
      !Number.isFinite(notaMaxima) || notaMaxima <= 0) throw new Error('Correção incompleta.');
  const respostasAluno = r.questoes.map((q, i) => {
    if (q.questao !== i + 1 || q.esperada !== g.respostas[i]) throw new Error('Questão incompatível.');
    if (q.status === 'em-branco' || q.status === 'multipla') return q.status;
    if ((q.status === 'acerto' || q.status === 'erro') && alternativaValida(q.resposta)) return q.resposta;
    throw new Error('Resposta não confirmada.');
  });
  return { idGabarito: g.id, nomeGabarito: g.nome, respostasCorretas: [...g.respostas],
    respostasAluno, ordem, tentativa, nota: r.nota, notaMaxima };
}

/** Resultado por questão, derivado das duas listas sem duplicar os dados. */
export function questoesRegistradas(r: RegistroCorrecaoGabarito): ResultadoCorrecao['questoes'] {
  return r.respostasCorretas.map((esperada, i) => {
    const marcada = r.respostasAluno[i];
    if (marcada === 'em-branco' || marcada === 'multipla') return { questao: i+1, esperada, resposta: null, status: marcada };
    if (!alternativaValida(marcada)) throw new Error('Registro de respostas incompleto.');
    return { questao: i+1, esperada, resposta: marcada, status: marcada === esperada ? 'acerto' : 'erro' };
  });
}

const TOTAL = 40;
const alternativaValida = (valor: unknown): valor is Alternativa =>
  valor === 'A' || valor === 'B' || valor === 'C' || valor === 'D';

export function validarGabaritoOficial(valor: unknown): valor is GabaritoOficial {
  if (!valor || typeof valor !== 'object') return false;
  const g = valor as Partial<GabaritoOficial>;
  return typeof g.id === 'string' && /^[a-f0-9]{32}$/.test(g.id) &&
    typeof g.nome === 'string' && g.nome.trim().length > 0 && g.nome.length <= 120 &&
    typeof g.descricao === 'string' && g.descricao.length <= 500 &&
    typeof g.ativo === 'boolean' &&
    (g.consolidado === undefined || typeof g.consolidado === 'boolean') &&
    (g.abrangencia === undefined || (g.abrangencia === 'global' && g.cidade === '' && g.idSetor === '') ||
      (g.abrangencia === 'cidade' && typeof g.cidade === 'string' && g.cidade.length > 0 && g.idSetor === '') ||
      (g.abrangencia === 'setor' && typeof g.idSetor === 'string' && g.idSetor.length > 0 && g.cidade === '')) &&
    Array.isArray(g.respostas) && g.respostas.length >= 1 && g.respostas.length <= TOTAL &&
    Array.from(g.respostas).every(alternativaValida);
}

/** Corrige sem gravar dados. Uma questão duvidosa impede a nota final. */
export function corrigirGabaritoOficial(
  gabarito: GabaritoOficial,
  leitura: readonly RespostaLida[],
  notaMaxima: number,
): ResultadoCorrecao {
  if (!validarGabaritoOficial(gabarito)) throw new Error('Gabarito oficial inválido ou incompleto.');
  if (gabarito.consolidado === false) throw new Error('Gabarito ainda não consolidado.');
  if (!Number.isFinite(notaMaxima) || notaMaxima <= 0) throw new Error('Nota máxima inválida.');
  const total = gabarito.respostas.length;
  if (!Array.isArray(leitura)) throw new Error('Leitura inválida.');

  const porQuestao = new Map<number, RespostaLida>();
  for (const item of leitura) {
    if (!item || !Number.isInteger(item.questao) || item.questao < 1 || item.questao > TOTAL) {
      throw new Error('Questão ausente, inválida ou duplicada na leitura.');
    }
    if (item.questao > total) continue;
    if (porQuestao.has(item.questao)) throw new Error('Questão duplicada na leitura.');
    if (item.status === 'marcada' ? !alternativaValida(item.resposta) :
      !['em-branco', 'multipla', 'duvidosa'].includes(item.status) || item.resposta !== null) {
      throw new Error('Resposta incompatível com a classificação da questão.');
    }
    porQuestao.set(item.questao, item);
  }

  if (porQuestao.size !== total) throw new Error('Leitura incompleta das questões da prova.');

  const resultado: ResultadoCorrecao = {
    acertos: 0, erros: 0, emBranco: 0, multiplas: 0, duvidosas: 0,
    total, nota: null, questoes: [],
  };
  for (let questao = 1; questao <= total; questao++) {
    const item = porQuestao.get(questao)!;
    const esperada = gabarito.respostas[questao - 1];
    const status: StatusCorrecao = item.status === 'marcada'
      ? (item.resposta === esperada ? 'acerto' : 'erro') : item.status;
    switch (status) {
      case 'acerto': resultado.acertos++; break;
      case 'erro': resultado.erros++; break;
      case 'em-branco': resultado.emBranco++; break;
      case 'multipla': resultado.multiplas++; break;
      case 'duvidosa': resultado.duvidosas++; break;
    }
    resultado.questoes.push({ questao, esperada, resposta: item.resposta, status });
  }
  if (resultado.duvidosas === 0) {
    resultado.nota = Number(((resultado.acertos / total) * notaMaxima).toFixed(2));
  }
  return resultado;
}

/** O identificador não depende do nome, período ou respostas. */
export function conteudoQrGabarito(id: string): string {
  if (!/^[a-f0-9]{32}$/.test(id)) throw new Error('Identificador inválido.');
  return `CCBMUSICA:GAB:${id}`;
}

/** Aceita somente o formato oficial do QR Code. */
export function identificadorQrGabarito(texto: string): string | null {
  const m = /^CCBMUSICA:GAB:([a-f0-9]{32})$/.exec(texto);
  return m && m[0] === texto ? m[1] : null;
}
