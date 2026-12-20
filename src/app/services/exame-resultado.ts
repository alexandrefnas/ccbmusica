import type {
  Exames,
  GrupoExames,
  StatusExame,
  ResultadoEtapa,
  LicaoAvaliada,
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
  notaOriginal: number | null;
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

/**
 * Avaliacao pratica: uma media por licao, depois media das licoes.
 * Todos os criterios do grupo devem existir em cada licao. Uma dispensa
 * intencional pode ser marcada como naoAvaliado; campo vazio e pendencia.
 */
export interface AproveitamentoFicha {
  valido: boolean;
  percentual: number | null;
  licoes: Array<{ somaPontos: number; media: number; quantidadeAvaliada: number }>;
  motivo?: string;
}

export function calcularAproveitamentoFicha(
  licoes: readonly LicaoAvaliada[],
  criteriosDoGrupo: readonly string[],
): AproveitamentoFicha {
  const invalida = (motivo: string): AproveitamentoFicha => ({
    valido: false, percentual: null, licoes: [], motivo,
  });

  if (!criteriosDoGrupo?.length ||
      new Set(criteriosDoGrupo).size !== criteriosDoGrupo.length) {
    return invalida('Configure criterios validos no grupo de exame.');
  }
  if (!licoes?.length) return invalida('Adicione pelo menos uma licao.');

  const ids = new Set(criteriosDoGrupo);
  const resultados: AproveitamentoFicha['licoes'] = [];
  for (const licao of licoes) {
    if (!licao.nomeLicao?.trim()) return invalida('Informe o nome de cada licao.');
    if (!Array.isArray(licao.criterios) || licao.criterios.length !== ids.size ||
        new Set(licao.criterios.map(c => c.idCriterio)).size !== ids.size ||
        licao.criterios.some(c => !ids.has(c.idCriterio))) {
      return invalida('Os criterios da ficha diferem dos criterios vigentes do grupo.');
    }

    let soma = 0;
    let quantidade = 0;
    for (const criterio of licao.criterios) {
      if (criterio.naoAvaliado === true) {
        if (criterio.nota != null) {
          return invalida('Um criterio marcado como nao avaliado nao pode ter nota.');
        }
        continue;
      }
      if (criterio.nota == null || !Number.isFinite(Number(criterio.nota)) ||
          Number(criterio.nota) < 0 || Number(criterio.nota) > 10) {
        return invalida('Preencha os criterios ou marque explicitamente Nao avaliado.');
      }
      soma += Number(criterio.nota);
      quantidade++;
    }
    if (!quantidade) return invalida('Cada licao precisa de pelo menos um criterio avaliado.');
    resultados.push({ somaPontos: soma, media: soma / quantidade, quantidadeAvaliada: quantidade });
  }

  const mediaLicoes = resultados.reduce((soma, licao) => soma + licao.media, 0) / resultados.length;
  return { valido: true, percentual: mediaLicoes * 10, licoes: resultados };
}

export function converterAproveitamentoEmNota(percentual: number, notaMaxima: number): number {
  if (!Number.isFinite(percentual) || percentual < 0 || percentual > 100 ||
      !Number.isFinite(notaMaxima) || notaMaxima <= 0) {
    throw new Error('Percentual ou nota maxima invalida.');
  }
  return Number(((percentual / 100) * notaMaxima).toFixed(2));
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
    (notaRecuperacao != null && !numeroValido(notaRecuperacao)) ||
    (nota != null && nota > config.notaMaxima) ||
    (notaRecuperacao != null && notaRecuperacao > config.notaMaxima)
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
        (e.nota != null || e.notaRecuperacao != null || !!e.licoesAvaliadas?.length),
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

      const temFicha = !!registrada?.licoesAvaliadas?.length;
      const avaliacao = temFicha
        ? calcularAproveitamentoFicha(registrada!.licoesAvaliadas!, grupo!.criteriosSelecionados ?? [])
        : null;
      if (avaliacao && (!avaliacao.valido || avaliacao.percentual == null)) {
        throw new Error(avaliacao.motivo || 'Ficha invalida.');
      }
      const nota = avaliacao
        ? converterAproveitamentoEmNota(avaliacao.percentual!, config.notaMaxima)
        : registrada?.nota ?? null;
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
        notaOriginal: nota,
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
        ...(registrada?.licoesAvaliadas?.length ? { nota: c.notaOriginal } : {}),
        resultado: c.resultado,
      };
    }),
  };
}
