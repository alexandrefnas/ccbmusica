/** Identificadores permanentes; o modelo operacional nao e o codigo do cadastro. */
export type ModeloAvaliacao = 'msa' | 'instrumento';

export interface TipoExameCadastro {
  id: string;
  descricao: string;
  modeloAvaliacao: ModeloAvaliacao;
  ativo: boolean;
  ordem: number;
}

export interface CategoriaExameCadastro {
  id: string;
  tipoExame: string;
  descricao: string;
  ativo: boolean;
  ordem: number;
  cronogramaMinimo: string;
}

/** Dados iniciais, ainda sem gravacao no Firestore. */
export const TIPOS_EXAMES_INICIAIS: readonly TipoExameCadastro[] = [
  { id: '001', descricao: 'MSA', modeloAvaliacao: 'msa', ativo: true, ordem: 1 },
  { id: '002', descricao: 'INSTRUMENTO', modeloAvaliacao: 'instrumento', ativo: true, ordem: 2 },
];

export const CATEGORIAS_EXAMES_INICIAIS: readonly CategoriaExameCadastro[] = [
  { id: '101', tipoExame: '001', descricao: '1º PERÍODO', ativo: true, ordem: 1, cronogramaMinimo: '' },
  { id: '102', tipoExame: '001', descricao: '2º PERÍODO', ativo: true, ordem: 2, cronogramaMinimo: '' },
  { id: '103', tipoExame: '001', descricao: '3º PERÍODO', ativo: true, ordem: 3, cronogramaMinimo: '' },
  { id: '104', tipoExame: '001', descricao: '4º PERÍODO', ativo: true, ordem: 4, cronogramaMinimo: '' },
  { id: '1001', tipoExame: '002', descricao: 'REUNIÃO DE JOVENS E MENORES', ativo: true, ordem: 1, cronogramaMinimo: '' },
  { id: '1002', tipoExame: '002', descricao: 'CULTO OFICIAL', ativo: true, ordem: 2, cronogramaMinimo: '' },
  { id: '1003', tipoExame: '002', descricao: 'OFICIALIZAÇÃO', ativo: true, ordem: 3, cronogramaMinimo: '' },
  { id: '1004', tipoExame: '002', descricao: 'TROCA DE INSTRUMENTOS', ativo: true, ordem: 4, cronogramaMinimo: '' },
];

/** Ultimos numeros reservados pela carga inicial; futuros contadores serao transacionais. */
export const SEQUENCIAS_EXAMES_INICIAIS = { tipo: 2, categoria: 1004 } as const;
