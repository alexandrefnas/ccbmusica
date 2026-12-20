import { projetarExameCalculado } from '../../../services/exame-resultado';
import { Component, OnInit } from '@angular/core';
import {
  FormBuilder,
  FormControl,
  FormGroup,
  FormsModule,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { MatSnackBar } from '@angular/material/snack-bar';
import { CommonModule } from '@angular/common';
import { combineLatest } from 'rxjs';
import { ModalComponent } from '../../../modal/modal/modal.component';
// import { ButtonComponent } from '../../../component/button/button.component';
import { TextComponent } from '../../../component/inputs/text/text.component';
import { SelectComponent } from '../../../component/inputs/select/select.component';
import { DataComponent } from '../../../component/inputs/data/data.component';
import {
  converterISOParaBR,
  formatarDataString,
} from '../../../../shared/shared.service';
import { TableComponent } from '../../../component/table/table.component';
import {
  Candidatos,
  FirestoreService,
  Igrejas,
  Instrumentos,
} from '../../../services/firestore.service';
import {
  listaPeriodo,
  listaPeriodoPratico,
  listaTipoExame,
  upper,
} from '../../../services/select.service';
import { AuthService, PermissoesCRUD } from '../../../services/auth.service';
import { ContextoSetorService } from '../../../services/contexto-setor.service';
import { AlertService } from '../../../services/alert.service';

@Component({
  selector: 'tcx-alunos',
  imports: [
    CommonModule,
    FormsModule,
    ReactiveFormsModule,
    // ModalComponent,
    // ButtonComponent,
    TextComponent,
    SelectComponent,
    DataComponent,
    TableComponent,
    ModalComponent,
  ],
  templateUrl: './alunos.component.html',
  styleUrl: './alunos.component.css',
})
export class AlunosComponent implements OnInit {
  constructor(
    private fb: FormBuilder,
    private firestoreService: FirestoreService,
    private auth: AuthService,
    private contexto: ContextoSetorService,
    private snackBar: MatSnackBar,
    private alertService: AlertService,
  ) {
    this.dadosForms = this.fb.group({
      nomeAluno: ['', Validators.required],
      dataNascimento: ['', Validators.required],
      idSetor: [''],
      idComum: ['', Validators.required],
      idInstrumento: [''],
      afinacao: [''],
    });
    // this.carregarDados();
    // this.liberaEditar = this.permissao('update');
    // this.liberaCriar = this.permissao('create');
    // this.liberaDeletar = this.permissao('delete');
  }

  isMobile = window.innerWidth <= 576;

  liberaEditar: boolean = false;
  liberaCriar: boolean = false;
  liberaDeletar: boolean = false;
  // title = '';
  // mostrarModal = false;
  cadastrar = false;

  filtro = false;
  filtroStatus = false;
  pesquisa = '';

  modoHistorico = false;
  alunoHistoricoSelecionado: Candidatos | null = null;
  historicoAluno: any[] = [];
  get liberaHistorico(): boolean {
    return this.auth.temPermissao('historicoAluno', 'read');
  }
  observacoesHistoricoSelecionadas: any | null = null;

  listaIgreja: { value: string; label: string; idSetor: string }[] = [];
  listaSetor: { value: string; label: string }[] = [];
  listaIgrejaTodas: { value: string; label: string; idSetor: string }[] = [];
  listaInstrumento: { value: string; label: string }[] = [];
  listaComunsFiltro: { value: string; label: string }[] = [];
  filtroComum = '';

  paginaAtual = 1;
  itensPorPagina = 20;

  listaAfinacao = [
    { value: 'DÓ', label: 'DÓ' },
    { value: 'FÁ', label: 'FÁ' },
    { value: 'FÁ/SIB', label: 'FÁ/SIB' },
    { value: 'LÁ', label: 'LÁ' },
    { value: 'MIB', label: 'MIB' },
    { value: 'SIB', label: 'SIB' },
  ];

  //#region DADOS TABELA

  camposColunasBase = [
    'nomeAluno',
    'idade',
    'nomeComum',
    'nomeInstrumento',
    'afinacao',
  ];
  camposColunas: string[] = [];

  tituloColunas = {
    nomeAluno: 'Aluno',
    idade: 'Idade',
    nomeComum: 'Comum',
    nomeInstrumento: 'Instrumento',
    afinacao: 'Afinação',
  };

  dados: any[] = [];
  dadosParaEditar: any | null = null;

  alinhamentoColunaTitulo: { [coluna: string]: 'left' | 'center' | 'right' } = {
    nomeAluno: 'center',
    idade: 'center',
    nomeComum: 'center',
    nomeInstrumento: 'center',
    afinacao: 'center',
  };

  alinhamentoColuna: { [coluna: string]: 'left' | 'center' | 'right' } = {
    nomeAluno: 'left',
    idade: 'center',
    nomeComum: 'left',
    nomeInstrumento: 'left',
    afinacao: 'center',
  };

  tamanhoColunas = {
    nomeAluno: { width: '45%', minWidth: '220px' },
    idade: { width: '15%', minWidth: '50px' },
    nomeComum: { width: '20%', minWidth: '220px' },
    nomeInstrumento: { width: '20%' },
    afinacao: { width: '20%', minWidth: '80px' },
  };

  // Buttons
  acoes = [
    {
      label: '',
      descricao: 'Editar',
      detalhe: 'Alterar os dados cadastrais do aluno.',
      classe: 'acao-editar bi bi-pencil',
      visivel: (item: any) => this.liberaEditar && !item.desativado,
      callback: (item: any) => this.editar(item),
    },
    {
      label: '',
      descricao: 'Histórico',
      detalhe: 'Consultar o histórico de avaliações.',
      classe: 'acao-editar bi bi-journal-text',
      visivel: (item: Candidatos) => this.liberaHistorico && !item.desativado,
      callback: (item: Candidatos) => this.abrirHistoricoAluno(item),
    },
    {
      label: '',
      descricao: (item: Candidatos) =>
        item.desativado ? 'Ativar Candidato.' : 'Desativar Candidato.',
      detalhe: (item: Candidatos) => item.desativado ? 'Reativar o cadastro do aluno.' : 'Desativar o cadastro do aluno.',
      classe: (item: Candidatos) =>
        item.desativado
          ? 'bi bi-check-square acao-editar'
          : 'bi bi-dash-circle acao-editar',
      visivel: (item: Candidatos) => this.liberaEditar,
      callback: (item: Candidatos) => this.statusCandidato(item),
    },
    {
      label: '',
      descricao: 'Excluir',
      detalhe: 'Excluir o cadastro mediante confirmação.',
      classe: 'acao-excluir bi bi-trash3',
      visivel: (item: any) => this.liberaDeletar,
      callback: (item: any) => this.excluir(item),
    },
  ];
  //#endregion

  //#region TABELA HISTORICO
  camposColunasHistorico = [
    'grupoExameLabel',
    'tipoExameLabel',
    'categoriaExameLabel',
    'etapaLabel',
    'dataTesteLabel',
    'notaLabelPorcentagem',
    'professorLabel',
    'resultadoLabel',
  ];

  tituloColunasHistoricos = {
    grupoExameLabel: 'Grupo',
    tipoExameLabel: 'Exame',
    categoriaExameLabel: 'Categoria',
    etapaLabel: 'Etapa',
    dataTesteLabel: 'Data Teste',
    notaLabelPorcentagem: 'Nota',
    professorLabel: 'Professor',
    resultadoLabel: 'Resultado',
  };

  alinhamentoColunaTituloHistorico: {
    [coluna: string]: 'left' | 'center' | 'right';
  } = {
    grupoExameLabel: 'center',
    tipoExameLabel: 'center',
    categoriaExameLabel: 'center',
    etapaLabel: 'center',
    dataTesteLabel: 'center',
    notaLabelPorcentagem: 'center',
    professorLabel: 'center',
    resultadoLabel: 'center',
  };

  alinhamentoColunaHistorico: {
    [coluna: string]: 'left' | 'center' | 'right';
  } = {
    grupoExameLabel: 'left',
    tipoExameLabel: 'center',
    categoriaExameLabel: 'center',
    etapaLabel: 'center',
    dataTesteLabel: 'center',
    notaLabelPorcentagem: 'center',
    professorLabel: 'center',
    resultadoLabel: 'center',
  };

  // Usa as classes do tcx-table: cor por resultado de cada etapa,
  // independentemente do resultado final do exame completo.
  regrasDestaqueHistorico = [
    { condicao: (item: any) => item.resultadoLabel === 'APROVADO', estiloClasse: 'linha-sucesso' },
    { condicao: (item: any) => item.resultadoLabel === 'REPROVADO', estiloClasse: 'linha-vermelha' },
    { condicao: (item: any) => item.resultadoLabel === 'RECUPERAÇÃO', estiloClasse: 'linha-recuperacao' },
  ];
  tamanhoColunasHistorico = {
    grupoExameLabel: { width: '12%', minWidth: '120px' },
    tipoExameLabel: { width: '10%', minWidth: '120px' },
    categoriaExameLabel: { width: '16%', minWidth: '220px' },
    etapaLabel: { width: '12%', minWidth: '140px' },
    dataTesteLabel: { width: '10%', minWidth: '102px' },
    notaLabelPorcentagem: { width: '6%', minWidth: '100px' },
    professorLabel: { width: '24%', minWidth: '200px' },
    resultadoLabel: { width: '10%', minWidth: '100px' },
  };
  //#endregion

  async statusCandidato(item: Candidatos): Promise<void> {
    if (!item.id) return;

    let mensagem = `Deseja realmente desativar ${item.nomeAluno}?`;
    let aviso = `${item.nomeAluno} desativado com sucesso!`;
    let status = true;
    if (item.desativado) {
      mensagem = `Deseja realmente ativar ${item.nomeAluno}?`;
      aviso = `${item.nomeAluno} ativado com sucesso!`;
      status = false;
    }
    // if (!confirmarAcao(mensagem)) return;
    if (!(await this.alertService.confirmar(mensagem))) return;

    await this.firestoreService.updateCandidato(item.id, {
      desativado: status,
    });

    this.snackBar.open(aviso, 'Fechar', {
      duration: 4000,
    });
  }
  //Fim

  dadosForms: FormGroup;

  permissao(tipo: keyof PermissoesCRUD): boolean {
    return this.auth.temPermissao('candidatos', tipo);
  }

  usuarioEhAdmin(): boolean {
    return false;
  }

  // ngOnInit(): void {
  //   this.firestoreService.getSetor().subscribe((setores) => {
  //     this.listaSetor = setores
  //       .map((s) => ({
  //         value: s.id!,
  //         label: s.nomeSetor,
  //       }))
  //       .sort((a, b) => a.label.localeCompare(b.label));
  //   });
  //   this.escutarMudancaSetor();
  //   this.firestoreService.getIgrejas().subscribe((lista: Igrejas[]) => {
  //     const usuario = this.auth.usuario;

  //     // ADMIN
  //     if (usuario?.perfil === 'admin') {
  //       this.listaIgrejaTodas = lista.map((l) => ({
  //         value: l.id!,
  //         label: l.nomeCongregacao?.toUpperCase() || '',
  //         idSetor: l.idSetor,
  //       }));

  //       // começa vazio até selecionar setor
  //       this.listaIgreja = [];

  //       return;
  //     }

  //     // DEMAIS PERFIS
  //     const igrejasFiltradas = lista.filter((igreja) =>
  //       this.auth.temAcessoAoRegistro({
  //         idSetor: igreja.idSetor,
  //         idComum: igreja.id,
  //       }),
  //     );

  //     this.listaIgreja = igrejasFiltradas.map((l) => ({
  //       value: l.id!,
  //       label: l.nomeCongregacao?.toUpperCase() || '',
  //       idSetor: l.idSetor,
  //     }));
  //   });
  //   this.firestoreService
  //     .getInstrumento()
  //     .subscribe((lista: Instrumentos[]) => {
  //       // this.listaLinks = lista;
  //       this.listaInstrumento = lista.map((l) => ({
  //         value: l.id!,
  //         label: l.nomeInstrumento?.toUpperCase() || '',
  //       }));
  //     });

  //   this.carregarDados();
  // }

  ngOnInit(): void {
    const usuario = this.auth.usuario;
    // Permissao atualizada em tempo real; revogacao fecha a visualizacao aberta.
    this.auth.usuarioLogado$.subscribe(() => {
      if (this.modoHistorico && !this.liberaHistorico) this.fecharHistoricoAluno();
    });

    this.firestoreService.getIgrejas().subscribe((lista: Igrejas[]) => {

      // DEMAIS PERFIS
      const igrejasFiltradas = lista.filter((igreja) =>
        igreja.idSetor === this.contexto.idSetor && this.auth.temAcessoAoRegistro({
          idSetor: igreja.idSetor,
          idComum: igreja.id,
        }),
      );
      this.listaIgreja = igrejasFiltradas.map((l) => ({
        value: l.id!,
        label: l.nomeCongregacao?.toUpperCase() || '',
        idSetor: l.idSetor,
      }));
    });

    this.firestoreService
      .getInstrumento()
      .subscribe((lista: Instrumentos[]) => {
        this.listaInstrumento = lista
          .sort((a, b) =>
            (a.nomeInstrumento || '').localeCompare(
              b.nomeInstrumento || '',
              'pt-BR',
              { sensitivity: 'base' },
            ),
          )
          .map((l) => ({
            value: l.id!,
            label: l.nomeInstrumento?.toUpperCase() || '',
          }));
      });

    this.carregarDados();
    this.liberaEditar = this.permissao('update');
    this.liberaCriar = this.permissao('create');
    this.liberaDeletar = this.permissao('delete');

    this.escutarMudancaIgreja();
  }

  getControl(controlName: string): FormControl {
    const control = this.dadosForms.get(controlName);
    if (!control) {
      throw new Error(`FormControl '${controlName}' não existe no FormGroup`);
    }
    return control as FormControl;
  }

  get filtroStatusOp(): boolean {
    return (this.filtro = !this.filtro);
  }

  get dadosPaginados(): any[] {
    const inicio = (this.paginaAtual - 1) * this.itensPorPagina;
    const fim = inicio + this.itensPorPagina;

    return this.dados.slice(inicio, fim);
  }

  get totalPaginas(): number {
    return Math.max(1, Math.ceil(this.dados.length / this.itensPorPagina));
  }

  proximaPagina(): void {
    if (this.paginaAtual < this.totalPaginas) {
      this.paginaAtual++;
    }
  }

  paginaAnterior(): void {
    if (this.paginaAtual > 1) {
      this.paginaAtual--;
    }
  }

  deveMostrarCampoComum(): boolean {

    return this.listaIgreja.length > 1;
  }

  alterarFiltroStatus(): void {
    this.carregarDados();
  }


  escutarMudancaIgreja(): void {
    this.getControl('idComum').valueChanges.subscribe((idIgreja) => {

      const igrejaSelecionada = this.listaIgreja.find(
        (i) => i.value === idIgreja,
      );
      if (igrejaSelecionada) {
        // Vincula o idSetor da igreja diretamente no formulário do aluno
        this.dadosForms.patchValue({
          idSetor: igrejaSelecionada.idSetor,
        });
      }
    });
  }

  // carregarDadosOFF(): void {
  //   this.firestoreService.getCandidato().subscribe((date) => {
  //     const dateOrdenados = date.sort((a, b) => {
  //       const nomeA = a.nomeAluno?.toLowerCase() || '';
  //       const nomeB = b.nomeAluno?.toLowerCase() || '';
  //       return nomeA.localeCompare(nomeB);
  //     });

  //     this.dados = [...dateOrdenados]; // 🔁 Cria nova referência
  //     console.log('Dados carregados: ', this.dados);
  //   });
  // }

  carregarDados(): void {
    combineLatest([
      this.firestoreService.getCandidato(),
      this.firestoreService.getIgrejas(),
      this.firestoreService.getInstrumento(),
    ]).subscribe(([candidato, igrejas, instrumento]) => {
      const candidatosPermitidos = candidato.filter((c) =>
        this.auth.podeVerRegistro(c, 'candidatos'),
      );

      this.listaComunsFiltro = [
        { value: '', label: 'TODAS' },
        ...igrejas
          .filter((igreja) =>
            candidatosPermitidos.some((c) => c.idComum === igreja.id),
          )
          .map((igreja) => ({
            value: igreja.id!,
            label: igreja.nomeCongregacao?.toLocaleUpperCase('pt-BR') || '',
          }))
          .sort((a, b) => a.label.localeCompare(b.label)),
      ];

      const usuarioTemMaisDeUmaComum = this.listaComunsFiltro.length > 2;
      // porque tem a opção TODAS + comuns reais

      this.camposColunas = usuarioTemMaisDeUmaComum
        ? [...this.camposColunasBase]
        : this.camposColunasBase.filter((c) => c !== 'nomeComum');

      let dadosBase = candidatosPermitidos;

      if (this.filtroComum) {
        dadosBase = dadosBase.filter((c) => c.idComum === this.filtroComum);
      }

      const dadosCandidatos = dadosBase.map((c) => {
        const igrejaFiltro = igrejas.find((s) => s.id === c.idComum);

        const InstrumentoFiltro = instrumento.find(
          (i) => i.id === c.idInstrumento,
        );

        return {
          ...c,
          nomeAluno: c.nomeAluno?.toLocaleUpperCase('pt-BR') || '',
          dataNascimento: c.dataNascimento || '',
          idade: `${this.calcularIdade(c.dataNascimento)}`,
          nomeComum:
            igrejaFiltro?.nomeCongregacao?.toLocaleUpperCase('pt-BR') ||
            'NÃO CADASTRADO',
          nomeInstrumento:
            InstrumentoFiltro?.nomeInstrumento?.toLocaleUpperCase('pt-BR') ||
            'SEM INSTRUMENTO',
        };
      });

      // Ordenar se necessário
      // this.dados = [...dadosCandidatos].sort((a, b) =>
      //   (a.nomeAluno || '').localeCompare(b.nomeAluno || ''),
      // );
      let dadosFiltrados = dadosCandidatos;
      // Filtro de pesquisa
      if (this.pesquisa.trim()) {
        const termo = this.pesquisa.trim().toLocaleUpperCase('pt-BR');

        dadosFiltrados = dadosFiltrados.filter(
          (c) =>
            c.nomeAluno?.includes(termo) ||
            c.idade?.includes(termo) ||
            c.nomeComum?.includes(termo) ||
            c.afinacao?.includes(termo) ||
            c.nomeInstrumento?.includes(termo),
        );
      }

      // Filtro de status
      if (this.filtroStatus) {
        // mostra apenas desativados
        dadosFiltrados = dadosFiltrados.filter((c) => c.desativado === true);
      } else {
        // mostra apenas ativos
        dadosFiltrados = dadosFiltrados.filter((c) => c.desativado !== true);
      }

      this.dados = [...dadosFiltrados].sort((a, b) =>
        (a.nomeAluno || '').localeCompare(b.nomeAluno || ''),
      );

      this.paginaAtual = 1;
    });
  }

  buscarPesquisa(): void {
    this.carregarDados();
  }

  // abrirHistoricoAluno(aluno: Candidatos): void {
  //   this.alunoHistoricoSelecionado = aluno;
  //   this.modoHistorico = true;

  //   combineLatest([
  //     this.firestoreService.getExames(),
  //     this.firestoreService.getSemestres(),
  //   ]).subscribe(([exames, grupos]) => {
  //     this.historicoAluno = exames
  //       .filter((e) => e.idAluno === aluno.id)
  //       .filter((e) =>
  //         ['aprovado', 'reprovado', 'cancelado'].includes(e.status),
  //       )
  //       .flatMap((exame) => {
  //         const grupo = grupos.find((g) => g.id === exame.idGrupoExame);

  //         const periodo = grupo?.periodos?.find(
  //           (p: any) =>
  //             p.tipo === exame.categoriaExame ||
  //             p.categoriaExame === exame.categoriaExame,
  //         );

  //         return (exame.etapas || [])
  //           .filter((etapa: any) =>
  //             ['aprovado', 'reprovado'].includes(etapa.resultado),
  //           )
  //           .map((etapa: any) => {
  //             const etapaGrupo = periodo?.avaliacao?.find(
  //               (a: any) => a.ordem === etapa.ordem,
  //             );
  //             const notaLabelPorcentagem =
  //               (etapa.nota * 100) / etapa.notaMaxima || '';

  //             return {
  //               idExame: exame.id,
  //               grupoExameLabel: grupo?.grupoExame || '-',
  //               tipoExameLabel: this.buscarLabel(
  //                 listaTipoExame,
  //                 exame.tipoExame,
  //               ),
  //               categoriaExameLabel: this.buscarCategoriaExame(
  //                 exame.categoriaExame || '',
  //               ),
  //               etapaLabel: etapa.nome || etapaGrupo?.nome || '-',
  //               dataTeste:
  //                 etapaGrupo?.dataAvaliacao || etapa.dataLancamento || '',
  //               dataTesteLabel: converterISOParaBR(
  //                 etapaGrupo?.dataAvaliacao || etapa.dataLancamento || '',
  //               ),
  //               notaLabelPorcentagem: notaLabelPorcentagem,
  //               notaMinimaLabel:
  //                 etapa.notaMinima ?? etapaGrupo?.notaMinima ?? '-',
  //               notaMaximaLabel:
  //                 etapa.notaMaxima ?? etapaGrupo?.notaMaxima ?? '-',
  //               professorLabel: etapa.professorLancamento || '-',
  //               resultadoLabel:
  //                 etapa.resultado === 'aprovado' ? 'APROVADO' : 'REPROVADO',
  //               statusLabel: this.formatarStatus(exame.status),
  //             };
  //           });
  //       })
  //       .sort((a, b) => (b.dataTeste || '').localeCompare(a.dataTeste || ''));
  //   });
  // }

  abrirHistoricoAluno(aluno: Candidatos): void {
    // Esconder o botao nao e a unica barreira: valida novamente ao executar.
    if (!this.liberaHistorico || aluno.desativado || !this.auth.podeVerRegistro(aluno, 'candidatos')) return;
    this.alunoHistoricoSelecionado = aluno;
    this.modoHistorico = true;

    combineLatest([
      this.firestoreService.getExames(),
      this.firestoreService.getSemestres(),
    ]).subscribe(([exames, grupos]) => {
      if (!this.modoHistorico || this.alunoHistoricoSelecionado?.id !== aluno.id) return;
      // Nao exibir dados quando o acesso e revogado durante uma consulta.
      if (!this.liberaHistorico || !this.auth.podeVerRegistro(aluno, 'candidatos')) {
        this.fecharHistoricoAluno();
        return;
      }

      const gruposPorId = new Map(
        grupos.map(g => [g.id, g]),
      );

      this.historicoAluno = exames
        .filter(e => e.idAluno === aluno.id && this.auth.temAcessoAoRegistro(e))
        .map(e => projetarExameCalculado(
          e,
          gruposPorId.get(e.idGrupoExame),
        ))
        .filter(e => e !== null)

        .flatMap((exame) => {
          const grupo = grupos.find((g) => g.id === exame.idGrupoExame);

          const periodo = grupo?.periodos?.find(
            (p: any) => p.categoriaExame === exame.tipoExame,
          );

          const etapaGrupo = periodo?.etapas?.find(
            (e: any) => e.tipo === exame.categoriaExame,
          );

          return (exame.etapas || [])
            .filter((etapa: any) =>
              etapa.nota != null ||
              etapa.notaRecuperacao != null ||
              (Array.isArray(etapa.licoesAvaliadas) && etapa.licoesAvaliadas.length > 0) ||
              ['aprovado', 'reprovado', 'recuperacao'].includes(etapa.resultado) ||
              !!String(etapa.observacaoLancamento ?? '').trim() ||
              !!String(etapa.observacaoRecuperacao ?? '').trim(),
            )
            .map((etapa: any) => {
              const avaliacaoGrupo = etapaGrupo?.avaliacao?.find(
                (a: any) => a.ordem === etapa.ordem,
              );

              const notaMaxima = Number(avaliacaoGrupo?.notaMaxima ?? 0);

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

              /*
               * O percentual final será calculado usando
               * a nota de recuperação, quando existir.
               */
              const notaConsiderada = notaRecuperacao ?? notaOriginal;

              const percentual =
                notaConsiderada !== null && notaMaxima > 0
                  ? `${((notaConsiderada * 100) / notaMaxima).toFixed(1)}%`
                  : '-';

              /*
               * Exemplo:
               * sem recuperação: 18 (72.0%)
               * com recuperação: 14 / 18 (72.0%)
               */
              const notaLabelPorcentagem = possuiNotaRecuperacao
                ? `${notaOriginal ?? '-'} / ${notaRecuperacao} (${percentual})`
                : notaOriginal !== null
                  ? `${notaOriginal} (${percentual})`
                  : '-';

              // Mantem cada anotacao em separado para a janela de consulta.
              const observacoesHistorico: Array<{ titulo: string; texto: string }> = [];
              const observacaoSolicitacao = String(exame.observacao ?? '').trim();
              const observacaoLancamento = String(etapa.observacaoLancamento ?? '').trim();
              const observacaoRecuperacao = String(etapa.observacaoRecuperacao ?? '').trim();
              const motivoCancelamento = exame.status === 'cancelado'
                ? String(exame.motivoCancelamento ?? '').trim()
                : '';
              if (observacaoSolicitacao) observacoesHistorico.push({ titulo: 'Solicitação', texto: observacaoSolicitacao });
              if (observacaoLancamento) observacoesHistorico.push({ titulo: 'Lançamento da etapa', texto: observacaoLancamento });
              if (observacaoRecuperacao) observacoesHistorico.push({ titulo: 'Recuperação', texto: observacaoRecuperacao });
              if (motivoCancelamento) observacoesHistorico.push({ titulo: 'Cancelamento', texto: motivoCancelamento });

              const dataConsiderada = possuiNotaRecuperacao
                ? etapa.dataRecuperacao ||
                  avaliacaoGrupo?.dataRecuperacao ||
                  etapa.dataLancamento ||
                  ''
                : avaliacaoGrupo?.dataAvaliacao || etapa.dataLancamento || '';

              return {
                idExame: exame.id,

                grupoExameLabel: grupo?.grupoExame || '-',

                tipoExameLabel: this.buscarLabel(
                  listaTipoExame,
                  exame.tipoExame,
                ),

                categoriaExameLabel: this.buscarCategoriaExame(
                  exame.categoriaExame || '',
                ),

                etapaLabel: avaliacaoGrupo?.nome || '-',

                dataTeste: dataConsiderada,

                dataTesteLabel: converterISOParaBR(dataConsiderada),

                notaLabelPorcentagem,

                notaMinimaLabel: avaliacaoGrupo?.notaMinima ?? '-',

                notaMaximaLabel: avaliacaoGrupo?.notaMaxima ?? '-',

                professorLabel: possuiNotaRecuperacao
                  ? etapa.professorRecuperacao ||
                    etapa.professorLancamento ||
                    '-'
                  : etapa.professorLancamento || '-',

                resultadoLabel:
                  etapa.resultado === 'aprovado' ? 'APROVADO' :
                  etapa.resultado === 'reprovado' ? 'REPROVADO' :
                  etapa.resultado === 'recuperacao' ? 'RECUPERAÇÃO' :
                  exame.status === 'cancelado' ? 'CANCELADO' : 'EM ANDAMENTO',

                statusLabel: this.formatarStatus(exame.status),
                observacoesHistorico,
              };
            });
        })
        .sort((a, b) => (b.dataTeste || '').localeCompare(a.dataTeste || ''));
    });
  }

  abrirModalObservacoesHistorico(linha: any): void {
    // A mesma autorizacao exigida para acessar o historico e reutilizada aqui.
    if (!this.liberaHistorico || !this.modoHistorico ||
        !Array.isArray(linha?.observacoesHistorico) || !linha.observacoesHistorico.length) return;
    this.observacoesHistoricoSelecionadas = linha;
  }

  fecharObservacoesHistorico(): void {
    this.observacoesHistoricoSelecionadas = null;
  }

  buscarLabel(
    lista: { value: string; label: string }[],
    value: string,
  ): string {
    return lista.find((item) => item.value === value)?.label || value;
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
      aprovado: 'APROVADO',
      reprovado: 'REPROVADO',
      cancelado: 'CANCELADO',
    };

    return mapa[status] || status;
  }

  async onSalvar(): Promise<void> {
    if (!this.deveMostrarCampoComum()) {
      const igrejaUnica = this.listaIgreja[0];

      if (igrejaUnica) {
        this.dadosForms.patchValue({
          idComum: igrejaUnica.value,
          idSetor: igrejaUnica.idSetor,
        });
      }
    }

    if (!this.dadosForms.valid) {
      this.dadosForms.markAllAsTouched();
      // alert('Formulário inválido. Preencha os campos obrigatórios.');
      this.alertService.erro(
        'Formulário inválido. Preencha os campos obrigatórios.',
      );
      return;
    }

    const igrejaSelecionada = this.listaIgreja.find(
      (i) => i.value === this.dadosForms.value.idComum,
    );

    if (!igrejaSelecionada || igrejaSelecionada.idSetor !== this.contexto.idSetor) {
      // alert('Comum inválida.');
      this.alertService.erro('Comum inválida.');
      return;
    }

    const date = formatarDataString(
      new Date(this.dadosForms.value.dataNascimento),
    );

    const baseData = {
      ...this.dadosForms.value,
      nomeAluno: upper(this.dadosForms.value.nomeAluno),
      idSetor: igrejaSelecionada.idSetor,
      afinacao: upper(this.dadosForms.value.afinacao),
      vozAlternativa: upper(this.dadosForms.value.vozAlternativa),
      dataNascimento: date,
    };

    const mensagem = this.dadosParaEditar
      ? `Deseja realmente alterar ${this.dadosParaEditar.nomeAluno}?`
      : `Deseja realmente salvar ${baseData.nomeAluno}?`;
    // console.log(baseData);
    if (this.dadosParaEditar) {
      const alterado = Object.keys(baseData).some(
        (key) => baseData[key] !== this.dadosParaEditar[key],
      );

      if (!alterado) {
        this.snackBar.open('Nenhuma alteração detectada.', 'Fechar', {
          duration: 3000,
        });
        this.fecharCadastro();
        return;
      }

      // if (!confirmarAcao(mensagem)) return;
      if (!(await this.alertService.confirmar(mensagem))) return;

      this.firestoreService
        .updateCandidato(this.dadosParaEditar.id!, baseData)
        .then(() => {
          this.snackBar.open(
            `${baseData.nomeAluno} alterado com sucesso!`,
            'Fechar',
            {
              duration: 4000,
            },
          );
          this.fecharCadastro();
        });
    } else {
      // if (!confirmarAcao(mensagem)) return;
      if (!(await this.alertService.confirmar(mensagem))) return;

      this.firestoreService.addCandidato(baseData).then(() => {
        this.snackBar.open(
          `${baseData.nomeAluno} salvo com sucesso!`,
          'Fechar',
          {
            duration: 4000,
          },
        );
        this.fecharCadastro();
      });
    }
  }

  calcularIdade(data: string): number {
    if (!data) return 0;

    const hoje = new Date();
    const nascimento = new Date(data);

    let idade = hoje.getFullYear() - nascimento.getFullYear();

    const mes = hoje.getMonth() - nascimento.getMonth();

    if (mes < 0 || (mes === 0 && hoje.getDate() < nascimento.getDate())) {
      idade--;
    }

    return idade;
  }

  // buttonClick(): void {
  //   this.title = 'Cadastro Alunos';
  //   this.mostrarModal = true;
  // }

  buttonClick(): void {
    // this.title = 'Cadastro Alunos';
 this.cadastrar = true;
  this.modoHistorico = false;

    this.dadosParaEditar = null;
    this.dadosForms.reset();
    this.getControl('idSetor').setValue(this.contexto.idSetor || '');


    // this.mostrarModal = true;
  }

  editar(select: Candidatos): void {
    // this.title = 'Editar Instrumentos';
    // this.mostrarModal = true;
  this.cadastrar = true;
  this.modoHistorico = false;

    this.dadosParaEditar = { ...select };

    this.dadosForms.patchValue({
      nomeAluno: select.nomeAluno || '',
      dataNascimento: select.dataNascimento || '',
      idSetor: select.idSetor || '',
      idComum: select.idComum || '',
      idInstrumento: select.idInstrumento || '',
      afinacao: select.afinacao || '',
    },
    {
      emitEvent: false,
    },);
    // console.log(this.dadosParaEditar);
  }

  async excluir(dados: Candidatos): Promise<void> {
    const mensagem = `Tems certeza que deseja excluir "${dados.nomeAluno}"?`;
    // if (!confirmacao) {
    //   return;
    // }

    if (!(await this.alertService.confirmar(mensagem))) return;

    if (dados.id) {
      try {
        await this.firestoreService.deleteCandidato(dados.id).then(() => {
          this.snackBar.open(
            `${dados.nomeAluno} deletado com sucesso!`,
            'Fechar',
            {
              duration: 4000,
            },
          );
        });
        // console.log('Cliente excluído:', dados);
        this.carregarDados();
      } catch (error) {
        console.error(`Erro ao excluir: "${dados.nomeAluno}" `, error);
      }
    }
  }

  // fecharModal() {
  //   this.mostrarModal = false;
  //   this.dadosForms.reset();
  // }

  fecharCadastro() {
    // this.mostrarModal = false;
  this.cadastrar = false;

    this.dadosForms.reset();

    // Limpa o registro que estava sendo editado
    this.dadosParaEditar = null;

    // (opcional) restaura a lista de comuns do admin
  }

  fecharHistoricoAluno(): void {
    this.fecharObservacoesHistorico();
    this.modoHistorico = false;
    this.alunoHistoricoSelecionado = null;
    this.historicoAluno = [];
  }
}
