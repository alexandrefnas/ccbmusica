import { projetarExameCalculado } from '../../../services/exame-resultado';
import { exameEstaAusente } from '../../../services/exame-ausencia';
import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { combineLatest } from 'rxjs';

import {
  Candidatos,
  Exames,
  FirestoreService,
  GrupoExames,
  Igrejas,
} from '../../../services/firestore.service';

import { SelectComponent } from '../../../component/inputs/select/select.component';
import { TableComponent } from '../../../component/table/table.component';
import {
  listaPeriodo,
  listaPeriodoPratico,
} from '../../../services/select.service';
import { AuthService } from '../../../services/auth.service';
import { TextComponent } from '../../../component/inputs/text/text.component';
import { MultiSelectComponent } from '../../../component/inputs/multi-select/multi-select';

type LinhaRelatorioNotas = {
  nomeAluno: string;
  idComum: string;
  nomeComum: string;
  categoriaExameLabel: string;
  statusLabel: string;
  [key: string]: any;
};

@Component({
  selector: 'tcx-relatorio-notas-grupo-exame',
  imports: [
    CommonModule,
    FormsModule,
    SelectComponent,
    TableComponent,
    TextComponent,
    MultiSelectComponent,
  ],
  templateUrl: './relatorio-notas-grupo-exame.component.html',
  styleUrl: './relatorio-notas-grupo-exame.component.css',
})
export class RelatorioNotasGrupoExameComponent implements OnInit {
  constructor(
    private firestoreService: FirestoreService,
    private auth: AuthService,
  ) {}

  filtroStatus = true;
  pesquisa = '';
  comunsSelecionadas: string[] = [];

  listaSelect: { value: string; label: string }[] = [];

  listaGrupos: { value: string; label: string }[] = [];
  grupos: GrupoExames[] = [];

  idGrupoSelecionado = '';
  grupoSelecionado: GrupoExames | null = null;

  dados: LinhaRelatorioNotas[] = [];
  dadosTodos: LinhaRelatorioNotas[] = [];

  // CCB: estilos de situacao compartilhados com os outros relatorios.
  destaquesStatus: { condicao: (item: LinhaRelatorioNotas) => boolean; estiloClasse: string }[] = [
    {
      condicao: (item) => item.statusLabel?.trim().toLocaleUpperCase('pt-BR') === 'APROVADO',
      estiloClasse: 'linha-sucesso',
    },
    {
      condicao: (item) => item.statusLabel?.trim().toLocaleUpperCase('pt-BR') === 'REPROVADO',
      estiloClasse: 'linha-vermelha',
    },
    {
      condicao: (item) => item.statusLabel?.trim().toLocaleUpperCase('pt-BR') === 'RECUPERAÇÃO',
      estiloClasse: 'linha-recuperacao',
    },
  ];

  colunas: string[] = [];
  labels: { [key: string]: string } = {};

  tamanhosColunas: { [key: string]: any } = {};
  alinhamentoTitulo: { [key: string]: 'left' | 'center' | 'right' } = {};
  alinhamentoColuna: { [key: string]: 'left' | 'center' | 'right' } = {};

  ngOnInit(): void {
    this.carregarGrupos();
  }

  // get filtroStatusOp(): boolean {
  //   return (this.filtroStatus = !this.filtroStatus);
  // }

  alternarFiltro(): void {
    this.filtroStatus = !this.filtroStatus;
  }

  carregarGrupos(): void {
    this.firestoreService.getSemestres().subscribe((grupos) => {
      this.grupos =
        this.auth.globalAutorizado
          ? grupos
          : grupos.filter((grupo) =>
              this.auth.temAcessoAoRegistro({
                idSetor: grupo.idSetor,
                idComum: grupo.idComum,
              }),
            );

      this.listaGrupos = this.grupos
        .map((g) => ({
          value: g.id!,
          label: `${g.grupoExame} - ${g.descricao}`,
        }))
        .sort((a, b) => a.label.localeCompare(b.label));
    });
  }

  // aoSelecionarGrupo(idGrupo: string): void {
  //   this.idGrupoSelecionado = idGrupo;
  //   this.grupoSelecionado =
  //     this.grupos.find((g) => g.id === this.idGrupoSelecionado) || null;

  //   if (!this.grupoSelecionado) {
  //     this.dados = [];
  //     return;
  //   }

  //   this.montarRelatorio();
  // }

  aoSelecionarGrupo(idGrupo: string): void {
    this.idGrupoSelecionado = idGrupo;

    this.grupoSelecionado =
      this.grupos.find((g) => g.id === this.idGrupoSelecionado) || null;

    this.comunsSelecionadas = [];
    this.pesquisa = '';
    this.listaSelect = [];

    if (!this.grupoSelecionado) {
      this.dados = [];
      this.dadosTodos = [];
      return;
    }

    this.montarRelatorio();
  }

  montarRelatorio(): void {
    combineLatest([
      this.firestoreService.getExames(),
      this.firestoreService.getCandidato(),
      this.firestoreService.getIgrejas(),
      this.firestoreService.getSemestres(),
    ]).subscribe(([exames, alunos, igrejas, grupos]) => {
      this.grupoSelecionado = grupos.find(
        g => g.id === this.idGrupoSelecionado &&
          (
            this.auth.globalAutorizado ||
            this.auth.temAcessoAoRegistro({
              idSetor: g.idSetor,
              idComum: g.idComum,
            })
          ),
      ) || null;

      if (!this.grupoSelecionado) {
        this.dados = [];
        this.dadosTodos = [];
        return;
      }

      const alunosPermitidos =
        this.auth.globalAutorizado
          ? alunos
          : alunos.filter((aluno) => this.auth.temAcessoAoRegistro(aluno));

      const idsAlunosPermitidos = alunosPermitidos.map((a) => a.id);

      const examesGrupo = exames
        .filter(
          e =>
            e.idGrupoExame === this.idGrupoSelecionado &&
            idsAlunosPermitidos.includes(e.idAluno),
        )
        .map(e => projetarExameCalculado(
          e,
          this.grupoSelecionado,
        ))
        .filter((e): e is Exames => e !== null);

      this.montarColunas(examesGrupo);
      // this.dados = this.montarLinhas(examesGrupo, alunosPermitidos, igrejas);
      // this.dadosTodos = this.montarLinhas(
      //   examesGrupo,
      //   alunosPermitidos,
      //   igrejas,
      // );
      // this.buscarPesquisa();
      this.dadosTodos = this.montarLinhas(
        examesGrupo,
        alunosPermitidos,
        igrejas,
      );

      this.listaSelect = this.dadosTodos
        .filter((linha) => linha.idComum && linha.nomeComum)
        .map((linha) => ({
          value: linha.idComum,
          label: linha.nomeComum,
        }))
        .filter(
          (item, index, lista) =>
            lista.findIndex((outro) => outro.value === item.value) === index,
        )
        .sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'));

      this.aplicarFiltros();
    });
  }

  aoSelecionarComunsFiltro(comuns: string[]): void {
    this.comunsSelecionadas = comuns ?? [];

    this.aplicarFiltros();
  }

  // buscarPesquisa(): void {
  //   const termo = this.pesquisa
  //     .trim()
  //     .toLocaleLowerCase('pt-BR');

  //   if (!termo) {
  //     this.dados = [...this.dadosTodos];
  //     return;
  //   }

  //   this.dados = this.dadosTodos.filter((linha) =>
  //     this.colunas.some((coluna) => {
  //       const valor = linha[coluna];

  //       return String(valor ?? '')
  //         .toLocaleLowerCase('pt-BR')
  //         .includes(termo);
  //     }),
  //   );
  // }

  aplicarFiltros(): void {
    let dadosFiltrados = [...this.dadosTodos];

    // Filtro por comuns
    if (this.comunsSelecionadas.length > 0) {
      dadosFiltrados = dadosFiltrados.filter((linha) =>
        this.comunsSelecionadas.includes(linha.idComum),
      );
    }

    // Filtro por pesquisa
    const termo = this.pesquisa.trim().toLocaleLowerCase('pt-BR');

    if (termo) {
      dadosFiltrados = dadosFiltrados.filter((linha) =>
        this.colunas.some((coluna) => {
          const valor = linha[coluna];

          return String(valor ?? '')
            .toLocaleLowerCase('pt-BR')
            .includes(termo);
        }),
      );
    }

    this.dados = dadosFiltrados;
  }

  montarColunas(exames: Exames[]): void {
    const maiorQtdEtapas = Math.max(
      0,
      ...exames.map((e) => e.etapas?.length || 0),
    );

    this.colunas = [
      'nomeAluno',
      'nomeComum',
      'categoriaExameLabel',
      'statusLabel',
    ];

    this.labels = {
      nomeAluno: 'Aluno',
      nomeComum: 'Comum',
      categoriaExameLabel: 'Nível',
      statusLabel: 'Status',
    };

    this.tamanhosColunas = {
      nomeAluno: { width: '26%', minWidth: '220px' },
      nomeComum: { width: '22%', minWidth: '180px' },
      categoriaExameLabel: { width: '16%', minWidth: '140px' },
      statusLabel: { width: '12%', minWidth: '120px' },
    };

    this.alinhamentoTitulo = {
      nomeAluno: 'center',
      nomeComum: 'center',
      categoriaExameLabel: 'center',
      statusLabel: 'center',
    };

    this.alinhamentoColuna = {
      nomeAluno: 'left',
      nomeComum: 'left',
      categoriaExameLabel: 'center',
      statusLabel: 'center',
    };

    for (let i = 1; i <= maiorQtdEtapas; i++) {
      const campo = `etapa${i}`;

      this.colunas.push(campo);
      this.labels[campo] = `Etapa ${i}`;
      this.tamanhosColunas[campo] = { width: '10%', minWidth: '90px' };
      this.alinhamentoTitulo[campo] = 'center';
      this.alinhamentoColuna[campo] = 'center';
    }
  }

  montarLinhas(
    exames: Exames[],
    alunos: Candidatos[],
    igrejas: Igrejas[],
  ): LinhaRelatorioNotas[] {
    return exames
      .map((exame) => {
        const aluno = alunos.find((a) => a.id === exame.idAluno);
        const igreja = igrejas.find((i) => i.id === aluno?.idComum);

        // const linha: LinhaRelatorioNotas = {
        //   nomeAluno:
        //     aluno?.nomeAluno?.toLocaleUpperCase('pt-BR') ||
        //     'ALUNO NÃO CADASTRADO',
        //   nomeComum:
        //     igreja?.nomeCongregacao?.toLocaleUpperCase('pt-BR') ||
        //     'COMUM NÃO CADASTRADA',
        //   categoriaExameLabel: this.buscarCategoriaExame(
        //     exame.categoriaExame || '',
        //   ),
        //   statusLabel: this.formatarStatus(exame.status),
        // };
        const linha: LinhaRelatorioNotas = {
          idComum: aluno?.idComum || '',

          nomeAluno:
            aluno?.nomeAluno?.toLocaleUpperCase('pt-BR') ||
            'ALUNO NÃO CADASTRADO',

          nomeComum:
            igreja?.nomeCongregacao?.toLocaleUpperCase('pt-BR') ||
            'COMUM NÃO CADASTRADA',

          categoriaExameLabel: this.buscarCategoriaExame(
            exame.categoriaExame || '',
          ),

          statusLabel: exameEstaAusente(exame, this.grupoSelecionado)
            ? 'AUSENTE'
            : this.formatarStatus(exame.status),
        };
        //         exame.etapas?.forEach((etapa) => {
        //           const configEtapa = this.buscarConfigEtapa(exame, etapa.ordem);

        //           const campo = `etapa${etapa.ordem}`;

        //           // if (
        //           //   etapa.nota === null ||
        //           //   etapa.nota === undefined ||
        //           //   !configEtapa?.notaMaxima
        //           // ) {
        //           //   linha[campo] = '-';
        //           //   return;
        //           // }

        //           // const nota = Number(etapa.nota);
        //           // const notaMaxima = Number(configEtapa.notaMaxima);

        //           // const percentual = (nota / notaMaxima) * 100;

        //           // linha[campo] = `${nota.toFixed(0)} (${percentual.toFixed(1)}%)`;
        // const possuiNotaRecuperacao =
        //   etapa.notaRecuperacao !== null &&
        //   etapa.notaRecuperacao !== undefined;

        // const notaOriginal =
        //   etapa.nota !== null && etapa.nota !== undefined
        //     ? Number(etapa.nota)
        //     : null;

        // const notaRecuperacao = possuiNotaRecuperacao
        //   ? Number(etapa.notaRecuperacao)
        //   : null;

        // const notaMaxima = Number(configEtapa?.notaMaxima ?? 0);

        // if (
        //   notaOriginal === null ||
        //   notaMaxima <= 0
        // ) {
        //   linha[campo] = '-';
        //   return;
        // }

        // /*
        //  * Para o percentual:
        //  * - usa a recuperação quando existir;
        //  * - senão usa a nota original.
        //  */
        // const notaConsiderada =
        //   notaRecuperacao ?? notaOriginal;

        // const percentual =
        //   (notaConsiderada / notaMaxima) * 100;

        // /*
        //  * Sem recuperação:
        //  * 18 (72.0%)
        //  *
        //  * Com recuperação:
        //  * 14 / 18 (72.0%)
        //  */
        // linha[campo] = possuiNotaRecuperacao
        //   ? `${notaOriginal.toFixed(0)} / ${notaRecuperacao!.toFixed(0)} (${percentual.toFixed(1)}%)`
        //   : `${notaOriginal.toFixed(0)} (${percentual.toFixed(1)}%)`;
        //         });

        exame.etapas?.forEach((etapa) => {
          const configEtapa = this.buscarConfigEtapa(exame, etapa.ordem);

          const campo = `etapa${etapa.ordem}`;

          const possuiNotaRecuperacao =
            etapa.notaRecuperacao !== null &&
            etapa.notaRecuperacao !== undefined;

          const notaOriginal =
            etapa.nota !== null && etapa.nota !== undefined
              ? Number(etapa.nota)
              : null;

          const notaRecuperacao = possuiNotaRecuperacao
            ? Number(etapa.notaRecuperacao)
            : null;

          const notaMaxima = Number(configEtapa?.notaMaxima ?? 0);

          if (notaOriginal === null || notaMaxima <= 0) {
            linha[campo] = '-';
            return;
          }

          const notaConsiderada = notaRecuperacao ?? notaOriginal;

          const percentual = (notaConsiderada / notaMaxima) * 100;

          linha[campo] = possuiNotaRecuperacao
            ? `${notaOriginal.toFixed(0)} / ${notaRecuperacao!.toFixed(0)} (${percentual.toFixed(1)}%)`
            : `${notaOriginal.toFixed(0)} (${percentual.toFixed(1)}%)`;
        });

        return linha;
      })
      .sort((a, b) => {
        const comum = a.nomeComum.localeCompare(b.nomeComum);
        if (comum !== 0) return comum;

        return a.nomeAluno.localeCompare(b.nomeAluno);
      });
  }

  buscarConfigEtapa(exame: Exames, ordem: number): any | null {
    const grupo = this.grupoSelecionado;

    if (!grupo) return null;

    const periodo = grupo.periodos?.find(
      (p: any) => p.categoriaExame === exame.tipoExame,
    );

    const etapa = periodo?.etapas?.find(
      (e: any) => e.tipo === exame.categoriaExame,
    );

    return etapa?.avaliacao?.find((a: any) => a.ordem === ordem) || null;
  }

  buscarCategoriaExame(value: string): string {
    return (
      listaPeriodo.find((x) => x.value === value)?.label ||
      listaPeriodoPratico.find((x) => x.value === value)?.label ||
      value
    );
  }

  formatarStatus(status: string): string {
    const mapa: any = {
      solicitado: 'SOLICITADO',
      agendado: 'AGENDADO',
      emAndamento: 'EM ANDAMENTO',
      recuperacao: 'RECUPERAÇÃO',
      aprovado: 'APROVADO',
      reprovado: 'REPROVADO',
      cancelado: 'CANCELADO',
    };

    return mapa[status] || status;
  }

  async gerarPdf(): Promise<void> {
    if (!this.grupoSelecionado || !this.dados.length) return;

    const { default: jsPDF } = await import('jspdf');
    const autoTableModule = await import('jspdf-autotable');
    const autoTable = autoTableModule.default;

    const doc = new jsPDF('l', 'mm', 'a4');

    const margem = 12;
    let y = 14;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.text('RELATÓRIO DE NOTAS POR GRUPO DE EXAME', margem, y);

    y += 8;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.text(`Grupo: ${this.grupoSelecionado.grupoExame}`, margem, y);

    y += 5;
    doc.text(`Descrição: ${this.grupoSelecionado.descricao}`, margem, y);

    y += 8;

    // CCB: identifica a coluna do status sem assumir uma posicao fixa.
    const indiceStatusPdf = this.colunas.indexOf('statusLabel');

    autoTable(doc, {
      startY: y,
      head: [this.colunas.map((c) => this.labels[c])],
      body: this.dados.map((item) => this.colunas.map((c) => item[c] || '-')),
      theme: 'grid',
      styles: {
        fontSize: 7,
        halign: 'center',
      },
      headStyles: {
        fillColor: [244, 246, 249],
        textColor: [40, 40, 40],
      },
      columnStyles: {
        0: { halign: 'left' },
        1: { halign: 'left' },
      },
      // CCB: usa as cores do status em todas as celulas da linha no PDF.
      didParseCell: (celula) => {
        if (celula.section !== 'body' || indiceStatusPdf < 0 || !Array.isArray(celula.row.raw)) {
          return;
        }
        const status = String(celula.row.raw[indiceStatusPdf] ?? '')
          .trim().toLocaleUpperCase('pt-BR');
        if (status === 'APROVADO') {
          celula.cell.styles.fillColor = [230, 255, 234];
          celula.cell.styles.textColor = [46, 125, 50];
        } else if (status === 'REPROVADO') {
          celula.cell.styles.fillColor = [255, 221, 221];
          celula.cell.styles.textColor = [179, 58, 58];
        } else if (status === 'RECUPERAÇÃO') {
          celula.cell.styles.fillColor = [255, 243, 205];
          celula.cell.styles.textColor = [138, 109, 59];
        }
      },
    });

    const nomeArquivo =
      `relatorio-notas-grupo-exame-${this.grupoSelecionado.grupoExame}`
        .toLowerCase()
        .replaceAll('/', '-')
        .replaceAll(' ', '-');

    doc.save(`${nomeArquivo}.pdf`);
  }
}
