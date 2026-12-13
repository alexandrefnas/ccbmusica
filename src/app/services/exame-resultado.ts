import type {
  Exames,
  GrupoExames,
  StatusExame,
  ResultadoEtapa,
} from './firestore.service';

export interface ConfiguracaoEtapaExame {
  ordem: number;
  nome?: string;
  notaMinima: number;
  notaMaxima: number;
  notaMinRecuperacao?: number | null;
  dataAvaliacao?: string;
  dataRecuperacao?: string;
  bloqueadaInicialmente?: boolean;
}

export interface EtapaCalculada {
  ordem: number;
  resultado: ResultadoEtapa;
  notaConsiderada: number | null;
  percentual: number | null;
  configuracao: ConfiguracaoEtapaExame;
}

export interface ResultadoExameCalculado {
  valido: boolean;
  status: StatusExame | 'indeterminado';
  etapaAtual: number;
  etapas: EtapaCalculada[];
  motivo?: string;
}

function numeroValido(valor: unknown): valor is number {
  return typeof valor === 'number' &&
    Number.isFinite(valor) &&
    valor >= 0;
}

function configuracaoValida(
  config: ConfiguracaoEtapaExame,
): boolean {
  return (
    Number.isInteger(config.ordem) &&
    config.ordem > 0 &&
    numeroValido(config.notaMinima) &&
    numeroValido(config.notaMaxima) &&
    config.notaMaxima > 0 &&
    config.notaMinima <= config.notaMaxima &&
    (
      config.notaMinRecuperacao == null ||
      (
        numeroValido(config.notaMinRecuperacao) &&
        config.notaMinRecuperacao <= config.notaMaxima
      )
    )
  );
}

/**
 * Recupera exclusivamente as configuracoes vigentes
 * do grupo vinculado ao exame.
 */
export function obterConfiguracoesExame(
  exame: Exames,
  grupo: GrupoExames | null | undefined,
): ConfiguracaoEtapaExame[] {
  if (
    !grupo ||
    !exame.idGrupoExame ||
    grupo.id !== exame.idGrupoExame ||
    (exame.idSetor && grupo.idSetor !== exame.idSetor) ||
    !Array.isArray(grupo.periodos)
  ) {
    return [];
  }

  const periodo = grupo.periodos.find(
    p => p.categoriaExame === exame.tipoExame,
  );

  const categoria = periodo?.etapas?.find(
    (e: { tipo: string }) =>
      e.tipo === exame.categoriaExame,
  );

  if (!Array.isArray(categoria?.avaliacao)) {
    return [];
  }

  return [...categoria.avaliacao].sort(
    (a, b) => a.ordem - b.ordem,
  );
}

/**
 * Regra unica de classificacao de uma etapa.
 * Nao consulta resultados anteriormente gravados.
 */
export function calcularResultadoEtapa(
  nota: number | null | undefined,
  notaRecuperacao: number | null | undefined,
  config: ConfiguracaoEtapaExame,
): ResultadoEtapa {
  if (!configuracaoValida(config)) {
    throw new Error('Configuracao de avaliacao invalida.');
  }

  if (
    (nota != null && !numeroValido(nota)) ||
    (notaRecuperacao != null && !numeroValido(notaRecuperacao))
  ) {
    throw new Error('Nota registrada invalida.');
  }

  if (nota == null) {
    if (notaRecuperacao != null) {
      throw new Error('Recuperacao sem nota original.');
    }

    return 'pendente';
  }

  if (notaRecuperacao != null) {
    return notaRecuperacao >= config.notaMinima
      ? 'aprovado'
      : 'reprovado';
  }

  if (nota >= config.notaMinima) {
    return 'aprovado';
  }

  if (
    config.notaMinRecuperacao != null &&
    nota >= config.notaMinRecuperacao
  ) {
    return 'recuperacao';
  }

  return 'reprovado';
}

/**
 * Motor central de avaliacao.
 *
 * Entradas: notas obtidas e configuracao atual do grupo.
 * Saidas: resultados calculados em memoria.
 *
 * Nao grava dados, nao altera notas e nao consulta
 * o Firestore.
 */
export function calcularResultadoExame(
  exame: Exames,
  grupo: GrupoExames | null | undefined,
): ResultadoExameCalculado {
  const invalido = (
    motivo: string,
  ): ResultadoExameCalculado => ({
    valido: false,
    status: 'indeterminado',
    etapaAtual: 0,
    etapas: [],
    motivo,
  });

  // Estados administrativos permanecem persistidos.
  if (
    exame.status === 'solicitado' ||
    exame.status === 'cancelado'
  ) {
    return {
      valido: true,
      status: exame.status,
      etapaAtual: 0,
      etapas: [],
    };
  }

  const configuracoes = obterConfiguracoesExame(
    exame,
    grupo,
  );

  if (
    !configuracoes.length ||
    configuracoes.some(c => !configuracaoValida(c)) ||
    new Set(configuracoes.map(c => c.ordem)).size !==
      configuracoes.length
  ) {
    return invalido(
      'Grupo ou configuracao de avaliacao invalida.',
    );
  }

  const etapasRegistradas = exame.etapas ?? [];

  if (
    new Set(etapasRegistradas.map(e => e.ordem)).size !==
      etapasRegistradas.length
  ) {
    return invalido('Etapas duplicadas no exame.');
  }

  if (
    etapasRegistradas.some(
      e => !configuracoes.some(c => c.ordem === e.ordem) &&
        (e.nota != null || e.notaRecuperacao != null),
    )
  ) {
    return invalido(
      'Existe nota vinculada a uma etapa inexistente no grupo.',
    );
  }

  const etapas: EtapaCalculada[] = [];

  let etapaAtual = configuracoes[0].ordem;
  let status: StatusExame = 'agendado';

  let etapasAnterioresAprovadas = true;
  let possuiEtapaAprovada = false;

  try {
    for (const config of configuracoes) {
      const registrada = etapasRegistradas.find(
        e => e.ordem === config.ordem,
      );

      const nota = registrada?.nota ?? null;
      const notaRecuperacao =
        registrada?.notaRecuperacao ?? null;

      const notaConsiderada = notaRecuperacao ?? nota;

      const resultadoIndividual = calcularResultadoEtapa(
        nota,
        notaRecuperacao,
        config,
      );

      const resultado: ResultadoEtapa =
        etapasAnterioresAprovadas
          ? resultadoIndividual
          : 'bloqueado';

      etapas.push({
        ordem: config.ordem,
        resultado,
        notaConsiderada,
        percentual: notaConsiderada == null
          ? null
          : (notaConsiderada / config.notaMaxima) * 100,
        configuracao: { ...config },
      });

      if (!etapasAnterioresAprovadas) {
        continue;
      }

      etapaAtual = config.ordem;

      if (resultado === 'aprovado') {
        possuiEtapaAprovada = true;
        status = 'aprovado';
        continue;
      }

      etapasAnterioresAprovadas = false;

      if (resultado === 'recuperacao') {
        status = 'recuperacao';
      } else if (resultado === 'reprovado') {
        status = 'reprovado';
      } else {
        status = possuiEtapaAprovada
          ? 'emAndamento'
          : 'agendado';
      }
    }
  } catch (erro) {
    return invalido(
      erro instanceof Error
        ? erro.message
        : 'Erro ao calcular resultado.',
    );
  }

  return {
    valido: true,
    status,
    etapaAtual,
    etapas,
  };
}

/**
 * Projeta o exame para consumo pelas telas existentes.
 * Os resultados calculados existem apenas em memoria.
 *
 * Nunca utilizar esta projecao como documento completo
 * para persistencia no Firestore.
 */
export function projetarExameCalculado(
  exame: Exames,
  grupo: GrupoExames | null | undefined,
): Exames | null {
  const calculo = calcularResultadoExame(exame, grupo);

  if (!calculo.valido || calculo.status === 'indeterminado') {
    return null;
  }

  if (calculo.status === 'solicitado') {
    return {
      ...exame,
      status: 'solicitado',
      etapaAtual: 0,
      etapas: (exame.etapas ?? []).map(e => ({ ...e })),
    };
  }

  if (calculo.status === 'cancelado') {
    // Cancelamento e administrativo. As notas anteriores continuam
    // consultaveis, mas nao dependem de resultados legados.
    const anterior = projetarExameCalculado(
      { ...exame, status: 'agendado' },
      grupo,
    );

    return {
      ...exame,
      status: 'cancelado',
      etapaAtual: 0,
      etapas: (exame.etapas ?? []).map(e => ({
        ...e,
        resultado: anterior?.etapas.find(c => c.ordem === e.ordem)
          ?.resultado ?? 'bloqueado',
      })),
    };
  }

  return {
    ...exame,
    status: calculo.status,
    etapaAtual: calculo.etapaAtual,
    etapas: calculo.etapas.map(c => {
      const registrada = (exame.etapas ?? []).find(
        e => e.ordem === c.ordem,
      );

      return {
        ordem: c.ordem,
        nota: null,
        dataLancamento: '',
        professorLancamento: '',
        observacaoLancamento: '',
        ...registrada,
        resultado: c.resultado,
      };
    }),
  };
}
