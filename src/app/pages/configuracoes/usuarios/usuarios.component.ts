import { ChangeDetectorRef, Component, DestroyRef, inject, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, combineLatest, of, switchMap } from 'rxjs';
import {
  FormBuilder,
  FormControl,
  FormGroup,
  FormsModule,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { ButtonComponent } from '../../../component/button/button.component';
import {
  AuthService,
  PermissoesCRUD,
  Usuarios,
} from '../../../services/auth.service';
import { TextComponent } from '../../../component/inputs/text/text.component';
import { SelectComponent } from '../../../component/inputs/select/select.component';
import { TableComponent } from '../../../component/table/table.component';
import {
  LISTA_TIPO_USUARIO,
  Modulo,
  Perfil,
  TIPO_PERFIL,
  upper,
} from '../../../services/select.service';
import { confirmarAcao } from '../../../../shared/shared.service';
import { MatSnackBar } from '@angular/material/snack-bar';
import {
  FirestoreService,
  Igrejas,
  Setor,
} from '../../../services/firestore.service';
import { AlertService } from '../../../services/alert.service';
import { SetorAtivoService } from '../../../services/setor-ativo.service';
import { GestorUsuariosService } from '../../../services/gestor-usuarios.service';

@Component({
  selector: 'tcx-usuarios',
  imports: [
    CommonModule,
    ButtonComponent,
    FormsModule,
    ReactiveFormsModule,
    TextComponent,
    SelectComponent,
    TableComponent,
  ],
  templateUrl: './usuarios.component.html',
  styleUrl: './usuarios.component.css',
})
export class UsuariosComponent implements OnInit {
  private readonly destroyRef = inject(DestroyRef);
  // #region Variaveis
  liberaEditar: boolean = false;
  liberaCriar: boolean = false;
  liberaDeletar: boolean = false;

  title = 'USUÁRIOS';

  cadastrar = false;
  // mostrarModal = false;
  liberacoes = false;
  dadosParaEditar: any | null = null;

  usuarioSelecionado: string = '';

  listaSetores: Setor[] = [];
  listaComuns: Igrejas[] = [];

  listaSetoresSelect: { value: string; label: string }[] = [];
  listaComunsSelect: { value: string; label: string }[] = [];
  listaTipoUsuarioPermitida: any[] = [];
  // modulos: Modulo[] = [
  //   'candidatos',
  //   'igrejas',
  //   'instrumentos',
  //   'setores',
  //   'solicitacoes',
  //   'exames',
  //   'usuarios',
  // ];

  todosModulos: Modulo[] = [
    'candidatos',
    'grupoExames',
    'solicitacoes',
    'exames',
    'igrejas',
    'instrumentos',
    'criterios',
    'setores',
    'usuarios',
    'logs',
  ];

  modulos: Modulo[] = [];

  nome = '';
  email = '';
  senha = '';
  perfil: Perfil = 'instrutor';
  carregando = false;
  ignorarMudancaPerfil = false;
  houveAlteracao = false;
  private valorOriginalFormulario = '';

  listaTipoUsuario = LISTA_TIPO_USUARIO;

  camposColunas = ['nome', 'email', 'perfil2'];
  tituloColunas = {
    nome: 'Nome',
    email: 'Email',
    perfil2: 'Perfil',
  };

  listaUsuarios: any[] = [];

  alinhamentoColunaTitulo: { [coluna: string]: 'left' | 'center' | 'right' } = {
    // mostrarAcoes: 'center',
    nome: 'center',
    perfil2: 'center',
  };

  alinhamentoColuna: { [coluna: string]: 'left' | 'center' | 'right' } = {
    perfil2: 'center',
    mostrarAcoes: 'center',
    // valor: 'right',
  };

  tamanhoColunas = {
    nome: { width: '40%' },
    email: { width: '35%' },
    perfil2: { width: '25%' },
    // mostrarAcoes: { width: '75px' },
  };

  // Buttons
  acoes = [
    {
      label: '',
      descricao: 'Editar',
      classe: 'acao-editar bi bi-pencil',
      visivel: (item: any) => this.podeEditarUsuario(item),
      callback: (item: any) => this.editar(item),
    },
    // {
    //   label: '🗑️',
    //   descricao: 'Excluir',
    //   classe: 'acao-excluir',
    //   visivel: (item: any) => true,
    //   callback: (item: any) => this.excluir(item),
    // },
  ];
  ////Fim

  dadosForms: FormGroup;
  // #endregion

  constructor(
    private fb: FormBuilder,
    private auth: AuthService,
    private cd: ChangeDetectorRef,
    private snackBar: MatSnackBar,
    private firestoreService: FirestoreService,
    private alertService: AlertService,
    private setorAtivo: SetorAtivoService,
    private gestorUsuariosService: GestorUsuariosService,
  ) {
    // this.dadosForms = this.fb.group({
    //   nome: ['', Validators.required],
    //   email: ['', Validators.required],
    //   senha: ['', Validators.required],
    //   perfil: ['', Validators.required],
    //   idSetor: [''],
    //   idComum: [''],
    // });
    this.dadosForms = this.criarFormularioCadastro();

    // this.liberaEditar = this.permissao('update');
    // this.liberaCriar = this.permissao('create');
    // this.liberaDeletar = this.permissao('delete');
  }
  // get permissao() {
  //   return this.auth.temPermissao('usuarios', 'create');
  // }

  permissao(tipo: keyof PermissoesCRUD): boolean {
    return this.auth.temPermissao('usuarios', tipo);
  }

  private atualizarStatusAlteracao(): void {
    const valorAtual = JSON.stringify(this.dadosForms.getRawValue());
    this.houveAlteracao = valorAtual !== this.valorOriginalFormulario;
  }

  private getAcessosLogado(): any {
    return this.auth.usuario?.acessos || {};
  }

  private limitarAcessosPeloUsuarioLogado(acessos: any): any {
    const logado = this.auth.usuario;

    if (!logado) return acessos;

    // Admin pode liberar tudo
    if (logado.perfil === 'admin') {
      return acessos;
    }

    const acessosLogado = this.getAcessosLogado();
    const acessosLimitados = JSON.parse(JSON.stringify(acessos));

    this.todosModulos.forEach((modulo) => {
      const permissoesLogado = acessosLogado?.[modulo];

      if (!acessosLimitados[modulo]) return;

      ['read', 'create', 'update', 'delete'].forEach((permissao) => {
        if (permissoesLogado?.[permissao] !== true) {
          acessosLimitados[modulo][permissao] = false;
        }
      });

      // Se read for false, todo o resto também fica false
      if (acessosLimitados[modulo].read !== true) {
        acessosLimitados[modulo].create = false;
        acessosLimitados[modulo].update = false;
        acessosLimitados[modulo].delete = false;
      }
    });

    return acessosLimitados;
  }

  private aplicarRegraReadFalse(): void {
    const acessosGroup = this.dadosForms.get('acessos') as FormGroup;
    if (!acessosGroup) return;

    this.todosModulos.forEach((modulo) => {
      const grupo = acessosGroup.get(modulo) as FormGroup;
      if (!grupo) return;

      grupo.get('read')?.valueChanges.subscribe((read: boolean) => {
        if (read === false) {
          grupo.patchValue(
            {
              create: false,
              update: false,
              delete: false,
            },
            { emitEvent: false },
          );
        }
      });
    });
  }

  private bloquearPermissoesNaoPermitidas(): void {
    const logado = this.auth.usuario;
    const acessosGroup = this.dadosForms.get('acessos') as FormGroup;

    if (!logado || !acessosGroup) return;

    // Admin pode alterar tudo
    if (logado.perfil === 'admin') return;

    const acessosLogado = this.getAcessosLogado();

    this.todosModulos.forEach((modulo) => {
      const grupo = acessosGroup.get(modulo) as FormGroup;
      if (!grupo) return;

      ['read', 'create', 'update', 'delete'].forEach((permissao) => {
        const podeLiberar = acessosLogado?.[modulo]?.[permissao] === true;
        const control = grupo.get(permissao);

        if (!podeLiberar) {
          // control?.setValue(false, { emitEvent: false });
          control?.disable({ emitEvent: false });
        } else {
          control?.enable({ emitEvent: false });
        }
      });
    });
  }

  // ngOnInit(): void {
  //   this.escutarMudancaPerfil();
  //   this.carregarDados();
  // }

  ngOnInit(): void {
    this.escutarMudancaPerfil();
    this.carregarDados();
    this.escutarMudancaSetor();
    this.carregarSetoresEComuns();

    this.auth.currentUserData$.subscribe(() => {
      // Temporario: regras locais so autorizam administrador
      // a cadastrar e a editar permissoes/vinculos.
      const ehAdmin = this.auth.usuario?.perfil === 'admin';
      this.liberaEditar = ehAdmin && this.permissao('update');
      this.liberaCriar = ehAdmin && this.permissao('create');
      this.liberaDeletar = this.permissao('delete');
      this.carregarPerfisPermitidos();
      this.cd.markForCheck();
    });
  }

  private nivelPerfil(perfil: Perfil | string): number {
    const niveis: Record<string, number> = {
      admin: 6,
      gestor: 5,
      regional: 4,
      secretario: 3,
      encarregado: 2,
      instrutor: 1,
    };

    return niveis[perfil] ?? 0;
  }

  private podeGerenciarPerfil(perfilAlvo: Perfil | string): boolean {
    const logado = this.auth.usuario;
    if (!logado) return false;

    if (logado.perfil === 'admin') return true;

    return this.nivelPerfil(perfilAlvo) <= this.nivelPerfil(logado.perfil);
  }

  private escutarMudancaPerfil() {
    this.getControl('perfil')?.valueChanges.subscribe(
      async (perfil: Perfil) => {
        if (this.ignorarMudancaPerfil) return;
        if (!perfil) return;

        const mensagem = 'Deseja aplicar as permissões padrão deste perfil?';

        // if (!confirmar) retur;
        if (!(await this.alertService.confirmar(mensagem))) return;

        const config = TIPO_PERFIL[perfil];

        // this.dadosForms.patchValue({
        //   acessos: JSON.parse(JSON.stringify(config.acessos)),
        // });
        const acessosLimitados = this.limitarAcessosPeloUsuarioLogado(
          config.acessos,
        );

        this.dadosForms.patchValue({
          acessos: acessosLimitados,
        });

        this.bloquearPermissoesNaoPermitidas();
      },
    );
  }

  escutarMudancaSetor(): void {
    this.getControl('idSetor').valueChanges.subscribe((idSetor) => {
      this.listaComunsSelect = this.listaComuns
        .filter((c) => c.idSetor === idSetor)
        .map((c) => ({
          value: c.id!,
          label: c.nomeCongregacao,
        }));

      this.dadosForms.patchValue({ idComum: '' }, { emitEvent: false });
      this.cd.markForCheck();
    });
  }

  usuarioEhAdmin(): boolean {
    return this.auth.usuario?.perfil === 'admin';
  }

  ehPerfilGestor(): boolean {
    return this.dadosForms.get('perfil')?.value === 'gestor';
  }

  buscaSetorGestor = '';
  mostrarSomenteSetoresSelecionados = false;

  atualizarPesquisaSetorGestor(evento: Event): void {
    this.buscaSetorGestor = (evento.target as HTMLInputElement).value;
    this.cd.markForCheck();
  }

  alternarFiltroSetoresGestor(evento: Event): void {
    this.mostrarSomenteSetoresSelecionados =
      (evento.target as HTMLInputElement).checked;
    this.cd.markForCheck();
  }

  get setoresGestorFiltrados(): Setor[] {
    const normalizar = (texto: string) =>
      texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR');
    const pesquisa = normalizar(this.buscaSetorGestor.trim());
    const escolhidos: string[] = Array.isArray(this.dadosForms.get('idSetores')?.value)
      ? this.dadosForms.get('idSetores')!.value as string[]
      : [];
    const selecionados = new Set(escolhidos);

    return this.listaSetores
      .filter((s) => !!s.id)
      .filter((s) => !this.mostrarSomenteSetoresSelecionados || selecionados.has(s.id!))
      .filter((s) => !pesquisa || normalizar(
        [s.nomeSetor, s.nomeCidade, s.estado].filter(Boolean).join(' ')
      ).includes(pesquisa))
      .sort((a, b) =>
        (a.nomeSetor || '').localeCompare(b.nomeSetor || '', 'pt-BR')
      );
  }

  setorGestorSelecionado(idSetor: string): boolean {
    const valores = this.dadosForms.get('idSetores')?.value;
    return Array.isArray(valores) && valores.includes(idSetor);
  }

  alternarSetorGestor(idSetor: string, evento: Event): void {
    if (!this.usuarioEhAdmin() || !idSetor) return;

    const campo = this.dadosForms.get('idSetores');
    if (!campo) return;

    const marcando = (evento.target as HTMLInputElement).checked;
    const anteriores: string[] = Array.isArray(campo.value)
      ? campo.value
      : [];
    const novos = marcando
      ? [...new Set([...anteriores, idSetor])]
      : anteriores.filter((id) => id !== idSetor);

    campo.setValue(novos);
    campo.markAsDirty();
    this.cd.markForCheck();
  }

  // 5E.2D - Habilitacao exclusivamente no ambiente DEMO local.
  // Reaplica o padrao do perfil, sem mudar os setores escolhidos.
  aplicarPadraoGestor(): void {
    if (!this.usuarioEhAdmin() || !this.ehPerfilGestor()) return;
    const grupo = this.dadosForms.get('acessos') as FormGroup | null;
    if (!grupo) return;
    grupo.patchValue(JSON.parse(JSON.stringify(TIPO_PERFIL.gestor.acessos)));
    grupo.markAsDirty();
    if (this.liberacoes) this.atualizarStatusAlteracao();
    this.cd.markForCheck();
  }

  // O backend valida novamente o mapa completo e os valores booleanos.
  private obterAcessosGestor(): Record<string, PermissoesCRUD> | null {
    const valor = this.dadosForms.get('acessos')?.getRawValue();
    if (!valor || typeof valor !== 'object' || Array.isArray(valor) ||
        Object.keys(valor).length !== this.todosModulos.length) {
      this.alertService.aviso('Permissoes do Gestor incompletas.');
      return null;
    }
    const resultado: Record<string, PermissoesCRUD> = {};
    const acoes = ['read', 'create', 'update', 'delete'] as const;
    for (const modulo of this.todosModulos) {
      const crud = valor[modulo] as PermissoesCRUD | undefined;
      if (!crud || typeof crud !== 'object' || Array.isArray(crud) ||
          Object.keys(crud).length !== acoes.length ||
          acoes.some((acao) => typeof crud[acao] !== 'boolean')) {
        this.alertService.aviso(`Permissoes invalidas no modulo ${modulo}.`);
        return null;
      }
      resultado[modulo] = {
        read: crud.read,
        create: crud.create,
        update: crud.update,
        delete: crud.delete,
      };
    }
    return resultado;
  }
  podeSalvarGestorDemo(): boolean {
    return this.usuarioEhAdmin() && this.gestorUsuariosService.permitidoNoEmulador;
  }

  private setoresValidosGestor(): string[] | null {
    const atual = this.dadosForms.get('idSetores')?.value;
    const setores: string[] = Array.isArray(atual) ? atual : [];
    const permitidos = new Set(this.listaSetores.map((s) => s.id).filter(Boolean));

    if (setores.length < 1 || setores.length > 50
        || new Set(setores).size !== setores.length
        || setores.some((id) => typeof id !== 'string' || !permitidos.has(id))) {
      this.alertService.aviso('Selecione de 1 a 50 setores validos, sem repeticao.');
      return null;
    }
    return setores;
  }

  private async cadastrarGestorDemo(): Promise<void> {
    if (!this.podeSalvarGestorDemo()) {
      this.alertService.aviso('Cadastro de Gestor habilitado somente no localhost DEMO com emuladores.');
      return;
    }
    const setores = this.setoresValidosGestor();
    if (!setores) return;
    const acessos = this.obterAcessosGestor();
    if (!acessos) return;

    this.carregando = true;
    try {
      await this.gestorUsuariosService.criarGestor({
        nome: upper(this.nome),
        email: this.email,
        senha: this.senha,
        idSetores: setores,
        acessos,
      });
      this.alertService.sucesso('Gestor cadastrado no emulador com sucesso!');
      this.voltarParaLista();
    } catch (erro) {
      this.alertService.erro('Erro ao cadastrar Gestor no emulador: ' + (erro as Error).message);
    } finally {
      this.carregando = false;
    }
  }

  private async atualizarGestorDemo(): Promise<void> {
    if (!this.podeSalvarGestorDemo() || this.dadosParaEditar?.perfil !== 'gestor'
        || this.dadosForms.get('perfil')?.value !== 'gestor'
        || !this.dadosParaEditar?.uid) {
      this.alertService.aviso('Edicao de Gestor nao autorizada neste ambiente.');
      return;
    }
    if (this.carregando || !this.houveAlteracao) return;
    const nome = String(this.dadosForms.get('nome')?.value || '').trim();
    if (!nome) {
      this.alertService.aviso('Informe o nome do Gestor.');
      return;
    }
    const setores = this.setoresValidosGestor();
    if (!setores) return;
    const acessos = this.obterAcessosGestor();
    if (!acessos) return;
    if (!(await this.alertService.confirmar(`Deseja alterar o Gestor ${this.dadosParaEditar.nome}?`))) return;

    this.carregando = true;
    try {
      await this.gestorUsuariosService.atualizarGestor({
        uid: this.dadosParaEditar.uid,
        nome: upper(nome),
        idSetores: setores,
        acessos,
      });
      this.alertService.sucesso('Gestor atualizado no emulador com sucesso!');
      this.voltarParaLista();
    } catch (erro) {
      this.alertService.erro('Erro ao atualizar Gestor no emulador: ' + (erro as Error).message);
    } finally {
      this.carregando = false;
    }
  }
  buttonClick(): void {
    this.title = 'Cadastrar Usuário';
    // this.mostrarModal = true;
    // console.log('ENTROU NO BUTTON CLICK');

    this.cadastrar = true;
    this.liberacoes = false;
    this.buscaSetorGestor = '';
    this.mostrarSomenteSetoresSelecionados = false;

    // console.log('cadastrar:', this.cadastrar);
    // console.log('liberacoes:', this.liberacoes);

    this.dadosForms = this.criarFormularioCadastro();

    this.escutarMudancaPerfil();
    this.escutarMudancaSetor();

    const usuario = this.auth.usuario;

    if (!usuario) return;

    if (usuario.perfil !== 'admin') {
      this.dadosForms.patchValue({
        idSetor: usuario.idSetor || '',
      });

      this.listaComunsSelect = this.listaComuns
        .filter((c) =>
          this.auth.temAcessoAoRegistro({
            idSetor: c.idSetor,
            idComum: c.id,
          }),
        )
        .map((c) => ({
          value: c.id!,
          label: c.nomeCongregacao,
        }));

      if (usuario.perfil === 'encarregado' || usuario.perfil === 'instrutor') {
        this.dadosForms.patchValue({
          idComum: usuario.idComum || '',
        });
      }
    }
  }

  // 5F3C - Usa as permissoes padrao como ponto de partida no cadastro.
  private criarControlesAcessosGestor(): FormGroup {
    const modulos: Record<string, FormGroup> = {};
    for (const modulo of this.todosModulos) {
      const p = TIPO_PERFIL.gestor.acessos[modulo];
      modulos[modulo] = this.fb.group({
        read: [p.read],
        create: [p.create],
        update: [p.update],
        delete: [p.delete],
      });
    }
    return this.fb.group(modulos);
  }
  private criarFormularioCadastro(): FormGroup {
    return this.fb.group({
      nome: ['', Validators.required],
      email: ['', [Validators.required, Validators.email]],
      senha: ['', Validators.required],
      perfil: ['', Validators.required],
      idSetor: [''],
      idComum: [''],
      idSetores: [[]],
      acessos: this.criarControlesAcessosGestor(),
    });
  }
  // carregarDados(): void {
  //   const ref = this.auth;
  //   const collectionRef = ref && ref['firestore'] ? ref['firestore'] : null;

  //   if (!collectionRef) {
  //     console.error('Firestore não está inicializado.');
  //     return;
  //   }

  //   this.auth.getUsuario().subscribe((u) => {
  //     this.listaUsuarios = u.sort((a, b) => {
  //       const nomeA = a.nome?.toLowerCase() || '';
  //       const nomeB = b.nome?.toLowerCase() || '';
  //       return nomeA.localeCompare(nomeB);
  //     });
  //     console.log(this.listaUsuarios);
  //   });
  // }

  // carregarDados(): void {
  //   this.auth.getUsuario().subscribe((usuarios) => {
  //     this.listaUsuarios = [...usuarios].sort((a, b) =>
  //       (a.nome?.toLowerCase() || '').localeCompare(
  //         b.nome?.toLowerCase() || '',
  //       ),
  //     );
  //     this.cd.markForCheck(); // força atualização
  //   });
  // }

  carregarDados(): void {
    combineLatest([
      this.auth.currentUserData$,
      this.setorAtivo.setorAtivo$,
    ])
      .pipe(
        switchMap(([usuario, idSetor]) => {
          this.listaUsuarios = [];
          this.cd.markForCheck();

          // Administrador lista globalmente; demais perfis exigem setor ativo.
          if (!usuario || (usuario.perfil !== 'admin' && !idSetor)) {
            return of([] as Usuarios[]);
          }

          const consulta = usuario.perfil === 'admin'
            ? this.auth.getUsuario()
            : this.auth.getUsuariosPorSetor(idSetor ?? '');

          return consulta.pipe(
            catchError((erro) => {
              console.error('Falha ao listar usuarios por setor:', erro);
              return of([] as Usuarios[]);
            }),
          );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((usuarios) => {
        this.listaUsuarios = usuarios
          .filter((usuario) => this.podeVerUsuario(usuario))
          .map((u) => ({
            ...u,
            nome: (u.nome || '').toUpperCase(),
            perfil2: (u.perfil || '').toUpperCase(),
          }))
          .sort((a, b) => (a.nome || '').localeCompare(b.nome || ''));

        this.cd.markForCheck();
      });
  }
  carregarSetoresEComuns(): void {
    this.firestoreService.getSetor().subscribe((setores) => {
      this.listaSetores = setores;

      this.listaSetoresSelect = setores.map((s) => ({
        value: s.id!,
        label: s.nomeSetor,
      }));
    });

    this.firestoreService.getIgrejas(true).subscribe((igrejas) => {
      this.listaComuns = igrejas;
    });
  }

  // carregarPerfisPermitidos(): void {
  //   const logado = this.auth.usuario;

  //   if (!logado) {
  //     this.listaTipoUsuarioPermitida = [];
  //     return;
  //   }

  //   if (logado.perfil === 'admin') {
  //     this.listaTipoUsuarioPermitida = this.listaTipoUsuario;
  //     return;
  //   }

  //   this.listaTipoUsuarioPermitida = this.listaTipoUsuario.filter(
  //     (perfil) =>
  //       perfil.value !== 'admin' &&
  //       perfil.value !== 'regional' &&
  //       perfil.value !== 'secretario',
  //   );
  // }

  carregarPerfisPermitidos(): void {
    const logado = this.auth.usuario;

    if (!logado) {
      this.listaTipoUsuarioPermitida = [];
      return;
    }

    if (logado.perfil === 'admin') {
      this.listaTipoUsuarioPermitida = this.listaTipoUsuario;
      return;
    }

    this.listaTipoUsuarioPermitida = this.listaTipoUsuario.filter((perfil) =>
      this.podeGerenciarPerfil(perfil.value),
    );
  }

  carregarModulosPermitidosParaEdicao(perfilEditado: Perfil): void {
    const logado = this.auth.usuario;

    if (!logado) {
      this.modulos = [];
      return;
    }

    // Admin pode ver/alterar todos os módulos
    if (logado.perfil === 'admin') {
      this.modulos = [...this.todosModulos];
      return;
    }

    const acessosPadrao = TIPO_PERFIL[perfilEditado]?.acessos;

    // Regional/secretário só veem módulos onde o perfil editado tem read: true
    this.modulos = this.todosModulos.filter((modulo) => {
      return acessosPadrao?.[modulo]?.read === true;
    });
  }

  private mesclarAcessosPermitidos(
    acessosOriginais: any,
    acessosNovos: any,
  ): any {
    const logado = this.auth.usuario;

    if (!logado || logado.perfil === 'admin') {
      return acessosNovos;
    }

    const acessosLogado = this.getAcessosLogado();
    const resultado = JSON.parse(JSON.stringify(acessosOriginais || {}));

    this.todosModulos.forEach((modulo) => {
      if (!resultado[modulo]) {
        resultado[modulo] = {};
      }

      ['read', 'create', 'update', 'delete'].forEach((permissao) => {
        const podeAlterar = acessosLogado?.[modulo]?.[permissao] === true;

        resultado[modulo][permissao] = podeAlterar
          ? acessosNovos?.[modulo]?.[permissao] === true
          : acessosOriginais?.[modulo]?.[permissao] === true;
      });
    });

    return resultado;
  }

  prepararDados() {
    if (!this.dadosForms.valid) {
      this.dadosForms.markAllAsTouched();
      this.alertService.aviso(
        'Formulário inválido. Preencha os campos obrigatórios.',
      );
      return;
    }
    this.nome = this.dadosForms.value.nome;
    // this.email = this.dadosForms.value.email;
    this.email = (this.dadosForms.value.email || '').toLowerCase().trim();
    this.senha = this.dadosForms.value.senha;
    this.perfil = this.dadosForms.value.perfil;
    const idSetor = this.dadosForms.value.idSetor;
    const idComum = this.dadosForms.value.idComum;
    this.onSalvar();
  }

  podeVerUsuario(usuario: Usuarios): boolean {
    const logado = this.auth.usuario;
    const idSetor = this.setorAtivo.idSetorAtivo;
    if (!logado) return false;

    // No contexto global, somente o Admin ve todos os usuarios.
    if (!idSetor) return logado.perfil === 'admin';

    // Administradores sao globais. Gestores aparecem somente
    // quando possuem vinculo com o setor ativo.
    if (usuario.perfil === 'admin') return logado.perfil === 'admin';
    if (usuario.perfil === 'gestor') {
      return logado.perfil === 'admin'
        && (usuario.idSetores ?? []).includes(idSetor);
    }

    if (usuario.idSetor !== idSetor) return false;
    if (logado.perfil === 'admin') return true;
    if (logado.perfil === 'gestor') {
      return (logado.idSetores ?? []).includes(idSetor);
    }
    if (logado.idSetor !== idSetor) return false;

    if (logado.perfil === 'regional' || logado.perfil === 'secretario') {
      return true;
    }
    if (logado.perfil === 'encarregado' || logado.perfil === 'instrutor') {
      return !!logado.idComum && usuario.idComum === logado.idComum;
    }
    return false;
  }
  // podeEditarUsuario(usuario: any): boolean {
  //   const logado = this.auth.usuario;

  //   if (!logado) return false;

  //   if (!this.liberaEditar) return false;

  //   // Só admin edita admin, regional e secretário
  //   if (
  //     usuario.perfil === 'admin' ||
  //     usuario.perfil === 'regional' ||
  //     usuario.perfil === 'secretario'
  //   ) {
  //     return logado.perfil === 'admin';
  //   }

  //   // Demais usuários seguem acesso por setor/comum
  //   return this.auth.temAcessoAoRegistro(usuario);
  // }

  podeEditarUsuario(usuario: any): boolean {
    const logado = this.auth.usuario;

    if (!logado) return false;
    if (!this.liberaEditar) return false;

    if (logado.perfil === 'admin') return true;

    if (!this.podeGerenciarPerfil(usuario.perfil)) return false;

    return this.auth.temAcessoAoRegistro(usuario);
  }

  async onSalvar() {
    if (this.perfil === 'gestor') {
      await this.cadastrarGestorDemo();
      return;
    }
    this.carregando = true;
    // console.log('USUARIO LOGADO:', this.auth.usuario);
    // console.log('UID:', this.auth.usuario?.uid);
    // console.log('PERFIL:', this.auth.usuario?.perfil);

    const usuarioLogado = this.auth.usuario;

    let idSetorFinal = this.dadosForms.value.idSetor || '';
    let idComumFinal = this.dadosForms.value.idComum || '';

    if (usuarioLogado?.perfil !== 'admin') {
      idSetorFinal = usuarioLogado?.idSetor || '';

      if (
        usuarioLogado?.perfil === 'encarregado' ||
        usuarioLogado?.perfil === 'instrutor'
      ) {
        idComumFinal = usuarioLogado?.idComum || '';
      }
    }
    // só admin pode criar admin
    // if (this.perfil === 'admin' && usuarioLogado?.perfil !== 'admin') {
    //   this.alertService.aviso(
    //     'Você não tem permissão para criar administradores.',
    //   );
    //   return;
    // }

    if (!this.podeGerenciarPerfil(this.perfil)) {
      this.alertService.aviso(
        'Você não tem permissão para criar usuário com este perfil.',
      );
      this.carregando = false;
      return;
    }
    try {
      // const perfilConfig = this.tipoPerfil[this.perfil];
      const perfilConfig = TIPO_PERFIL[this.perfil];
      if (!perfilConfig) {
        this.alertService.aviso('Perfil inválido');
        return;
      }
      await this.auth.cadastrar(this.email, this.senha, {
        nome: upper(this.nome),
        perfil: this.perfil,
        idSetor: idSetorFinal,
        idComum: idComumFinal,
        // acessos: perfilConfig.acessos,
        acessos: this.limitarAcessosPeloUsuarioLogado(perfilConfig.acessos),
      });

      this.alertService.sucesso('Usuário cadastrado com sucesso!');

      this.nome = '';
      this.email = '';
      this.senha = '';
      this.perfil = 'instrutor';
      // this.fecharModal();
      this.fecharCadastro();
    } catch (erro) {
      // console.error(erro);
      this.alertService.erro('Erro ao cadastrar: ' + (erro as any).message);
    } finally {
      this.carregando = false;
    }
  }

  async salvar(): Promise<void> {
    if (this.dadosParaEditar?.perfil === 'gestor') {
      await this.atualizarGestorDemo();
      return;
    }
    // Nunca converte outro perfil em Gestor por updateUsuario direto.
    if (this.ehPerfilGestor()) {
      this.alertService.aviso('A conversao para Gestor nao e permitida neste formulario.');
      return;
    }
    if (!this.dadosParaEditar?.uid) return;

    const mensagem = `Deseja realmente alterar o acesso do usuários ${this.dadosParaEditar.nome}?`;
    // if (!confirmarAcao(mensagem)) return;
    if (!(await this.alertService.confirmar(mensagem))) return;

    // const dadosAtualizados = this.dadosForms.value;
    const dadosAtualizados = this.dadosForms.getRawValue();

    // dadosAtualizados.acessos = this.limitarAcessosPeloUsuarioLogado(
    //   dadosAtualizados.acessos,
    // );
    dadosAtualizados.acessos = this.mesclarAcessosPermitidos(
      this.dadosParaEditar.acessos,
      dadosAtualizados.acessos,
    );
    try {
      await this.auth.updateUsuario(this.dadosParaEditar.uid, dadosAtualizados);

      this.snackBar.open('Atualizado com sucesso!', 'Fechar', {
        duration: 3000,
      });
      this.valorOriginalFormulario = JSON.stringify(
        this.dadosForms.getRawValue(),
      );
      this.dadosForms.markAsPristine();
      this.houveAlteracao = false;

      // this.liberacoes = false;
      this.voltarParaLista();
    } catch (error) {
      this.snackBar.open('Erro ao atualizar usuário', 'Fechar', {
        duration: 3000,
      });
    }
  }

  // editar(select: Usuarios): void {
  //   this.title = 'Editar Instrumentos';
  //   this.liberacoes = true;
  //   this.usuarioSelecionado =
  //     select.nome.toUpperCase() + ' - ' + select.perfil.toUpperCase();
  //   this.dadosForms = this.fb.group({
  //     perfil: [''],
  //     acessos: this.fb.group({
  //       candidatos: this.fb.group({
  //         read: [false],
  //         create: [false],
  //         update: [false],
  //         delete: [false],
  //       }),
  //       igrejas: this.fb.group({
  //         read: [false],
  //         create: [false],
  //         update: [false],
  //         delete: [false],
  //       }),
  //       instrumentos: this.fb.group({
  //         read: [false],
  //         create: [false],
  //         update: [false],
  //         delete: [false],
  //       }),
  //       setores: this.fb.group({
  //         read: [false],
  //         create: [false],
  //         update: [false],
  //         delete: [false],
  //       }),
  //       usuarios: this.fb.group({
  //         read: [false],
  //         create: [false],
  //         update: [false],
  //         delete: [false],
  //       }),
  //     }),
  //   });
  //   this.escutarMudancaPerfil();
  //   this.dadosParaEditar = { ...select };

  //   this.dadosForms.patchValue({
  //     perfil: select.perfil,
  //     acessos: select.acessos ?? TIPO_PERFIL[select.perfil as Perfil].acessos,
  //   });

  //   // console.log(this.dadosParaEditar);
  // }

  editar(select: Usuarios): void {
    this.cadastrar = false;
    this.liberacoes = true;
    this.buscaSetorGestor = '';
    this.mostrarSomenteSetoresSelecionados = false;

    this.ignorarMudancaPerfil = true;
    this.title = 'EDITAR USUÁRIO';
    this.usuarioSelecionado =
      select.nome.toUpperCase() + ' - ' + select.perfil.toUpperCase();
    this.dadosParaEditar = { ...select };
    this.dadosForms = this.fb.group({
      nome: ['', Validators.required],
      perfil: [''],
      idSetor: [''],
      idComum: [''],
      idSetores: [[]],
      acessos: this.fb.group({
        candidatos: this.fb.group({
          read: [false],
          create: [false],
          update: [false],
          delete: [false],
        }),
        grupoExames: this.fb.group({
          read: [false],
          create: [false],
          update: [false],
          delete: [false],
        }),
        igrejas: this.fb.group({
          read: [false],
          create: [false],
          update: [false],
          delete: [false],
        }),
        instrumentos: this.fb.group({
          read: [false],
          create: [false],
          update: [false],
          delete: [false],
        }),
        criterios: this.fb.group({
          read: [false],
          create: [false],
          update: [false],
          delete: [false],
        }),
        setores: this.fb.group({
          read: [false],
          create: [false],
          update: [false],
          delete: [false],
        }),
        solicitacoes: this.fb.group({
          read: [false],
          create: [false],
          update: [false],
          delete: [false],
        }),
        exames: this.fb.group({
          read: [false],
          create: [false],
          update: [false],
          delete: [false],
        }),
        usuarios: this.fb.group({
          read: [false],
          create: [false],
          update: [false],
          delete: [false],
        }),
        logs: this.fb.group({
          read: [false],
          create: [false],
          update: [false],
          delete: [false],
        }),
      }),
    });

    this.escutarMudancaPerfil();
    this.escutarMudancaSetor();
    this.carregarModulosPermitidosParaEdicao(select.perfil as Perfil);
    this.dadosForms.patchValue(
      {
        nome: select.nome || '',
        perfil: select.perfil,
        idSetor: select.idSetor || '',
        idComum: select.idComum || '',
        idSetores: [...(select.idSetores ?? [])],
        acessos: select.acessos ?? TIPO_PERFIL[select.perfil as Perfil].acessos,
      },
      { emitEvent: false }, // 💥 ISSO resolve tudo
    );
    // const acessosAtuais =
    //   select.acessos ?? TIPO_PERFIL[select.perfil as Perfil].acessos;

    // const acessosLimitados =
    //   this.limitarAcessosPeloUsuarioLogado(acessosAtuais);

    // this.dadosForms.patchValue(
    //   {
    //     acessos: acessosLimitados,
    //   },
    //   { emitEvent: false },
    // );

    if (select.perfil === 'gestor') {
      // A funcao atualizarGestor nao permite mudar o perfil.
      this.dadosForms.get('perfil')?.disable({ emitEvent: false });
    }
    this.aplicarRegraReadFalse();
    this.bloquearPermissoesNaoPermitidas();

    this.listaComunsSelect = this.listaComuns
      .filter((c) => c.idSetor === select.idSetor)
      .map((c) => ({
        value: c.id!,
        label: c.nomeCongregacao,
      }));

    this.valorOriginalFormulario = JSON.stringify(
      this.dadosForms.getRawValue(),
    );
    this.houveAlteracao = false;
    this.dadosForms.markAsPristine();

    this.dadosForms.valueChanges.subscribe(() => {
      this.atualizarStatusAlteracao();
    });

    // libera depois de carregar
    setTimeout(() => {
      this.ignorarMudancaPerfil = false;
    });
  }

  getControl(controlName: string): FormControl {
    const control = this.dadosForms.get(controlName);
    if (!control) {
      throw new Error(`FormControl '${controlName}' não existe no FormGroup`);
    }
    return control as FormControl;
  }

  // fecharModal() {
  //   this.mostrarModal = false;
  //   this.dadosForms.reset();
  // }

  private voltarParaLista(): void {
    this.cadastrar = false;
    this.liberacoes = false;

    this.title = 'USUÁRIOS';

    this.dadosParaEditar = null;
    this.usuarioSelecionado = '';

    this.ignorarMudancaPerfil = false;
    this.houveAlteracao = false;
    this.valorOriginalFormulario = '';

    this.listaComunsSelect = [];

    // deixa o formulário preparado para um próximo cadastro
    this.dadosForms = this.criarFormularioCadastro();
  }

  fecharCadastro(): void {
    this.voltarParaLista();
  }

  // cancel() {
  //   this.liberacoes = false;
  // }

  cancel(): void {
    this.voltarParaLista();
  }
}
