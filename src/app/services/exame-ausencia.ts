import { projetarExameCalculado } from './exame-resultado';
import type { Exames, GrupoExames } from './firestore.service';

export function exameEstaAusente(exame: Exames, grupoSelecionado: GrupoExames | null | undefined): boolean {
  const calculado = projetarExameCalculado(
    exame,
    grupoSelecionado,
  );

  if (!calculado) return false;

  exame = calculado;

  const statusQuePodemVirarAusente = [
    'agendado',
    'emAndamento',
    'recuperacao',
  ];

  if (!statusQuePodemVirarAusente.includes(exame.status)) {
    return false;
  }

  const dataLimite = obterDataFaseAtual(exame, grupoSelecionado);

  if (!dataLimite) {
    return false;
  }

  const dataAvaliacao = converterDataISO(dataLimite);

  if (!dataAvaliacao) {
    return false;
  }

  const hoje = normalizarData(new Date());

  /*
   * Só vira ausente no dia seguinte à avaliação.
   */
  return dataAvaliacao.getTime() < hoje.getTime();
}

function obterDataFaseAtual(exame: Exames, grupoSelecionado: GrupoExames | null | undefined): string | null {
  if (!grupoSelecionado) {
    return null;
  }

  const grupo = grupoSelecionado as unknown as {
    periodos?: Array<{
      categoriaExame?: string;
      tipoExame?: string;

      etapas?: Array<{
        tipo?: string;

        avaliacao?: Array<{
          ordem?: number;
          nome?: string;
          dataAvaliacao?: string;
          dataRecuperacao?: string;
          bloqueadaInicialmente?: boolean;
        }>;
      }>;
    }>;
  };

  if (!Array.isArray(grupo.periodos)) {
    return null;
  }

  /*
   * Exemplo:
   * periodo.categoriaExame = "001"
   * exame.tipoExame = "001"
   */
  const periodo = grupo.periodos.find(
    (item) =>
      String(item.categoriaExame ?? '').trim() ===
      String(exame.tipoExame ?? '').trim(),
  );

  if (!periodo) {
    return null;
  }

  /*
   * Exemplo:
   * etapa.tipo = "103"
   * exame.categoriaExame = "103"
   */
  const etapaDaCategoria = periodo.etapas?.find(
    (item) =>
      String(item.tipo ?? '').trim() ===
      String(exame.categoriaExame ?? '').trim(),
  );

  if (!etapaDaCategoria) {
    return null;
  }

  const avaliacoes = etapaDaCategoria.avaliacao ?? [];

  if (!avaliacoes.length) {
    return null;
  }

  /*
   * Exemplo:
   * exame.etapaAtual = 2
   * avaliacao.ordem = 2
   */
  const ordemAtual = Number(exame.etapaAtual || 1);

  const avaliacaoAtual = avaliacoes.find(
    (avaliacao) => Number(avaliacao.ordem) === ordemAtual,
  );

  if (!avaliacaoAtual) {
    return null;
  }

  /*
   * Quando estiver em recuperação, tenta usar a data de recuperação
   * da fase atual.
   *
   * Se ela estiver vazia, usa a data normal da avaliação.
   */
  if (exame.status === 'recuperacao') {
    const dataRecuperacao =
      avaliacaoAtual.dataRecuperacao?.trim();

    if (dataRecuperacao) {
      return dataRecuperacao;
    }
  }

  return avaliacaoAtual.dataAvaliacao?.trim() || null;
}

function converterDataISO(data: string): Date | null {
    if (!data) {
      return null;
    }

    const dataSomente = data.substring(0, 10);
    const partes = dataSomente.split('-');

    if (partes.length !== 3) {
      return null;
    }

    const ano = Number(partes[0]);
    const mes = Number(partes[1]);
    const dia = Number(partes[2]);

    if (
      !Number.isInteger(ano) ||
      !Number.isInteger(mes) ||
      !Number.isInteger(dia)
    ) {
      return null;
    }

    const dataConvertida = new Date(ano, mes - 1, dia);

    if (
      dataConvertida.getFullYear() !== ano ||
      dataConvertida.getMonth() !== mes - 1 ||
      dataConvertida.getDate() !== dia
    ) {
      return null;
    }

    return normalizarData(dataConvertida);
  }

function normalizarData(data: Date): Date {
    return new Date(data.getFullYear(), data.getMonth(), data.getDate());
  }

