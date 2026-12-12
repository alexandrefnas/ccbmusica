import { ChangeDetectorRef, Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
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
import { ContextoSetorService } from '../../../services/contexto-setor.service';
import { GestoresComponent } from '../gestores.component';
import { AbrangenciaGabaritosService } from '../../../services/abrangencia-gabaritos.service';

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
    GestoresComponent,
  ],
  templateUrl: './usuarios.component.html',
  styleUrl: './usuarios.component.css',
})
export class UsuariosComponent implements OnInit {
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
    'gabaritos',
    'relatorioGabaritos',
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
  get gestaoGlobal(): boolean { return this.auth.globalAutorizado; }
  get setorSelecionado(): boolean { return !!this.contexto.idSetor; }
  get perfilProtegido(): boolean { return this.dadosParaEditar?.perfil === 'gestor' || this.dadosParaEditar?.perfil === 'admin'; }
  get podeEditarOrigem(): boolean {
    const alvo = this.dadosParaEditar as Usuarios | null;
    if (!alvo) return false;
    if (this.gestaoGlobal) return true;
    if (this.contexto.restritoComum || alvo.idSetor !== this.contexto.idSetor) return false;
    return this.auth.usuario?.perfil === 'gestor' ? this.abrangencia.podeConceder(alvo) : !(alvo.idSetores?.length);
  }
  get origemValida(): boolean {
    const setor = this.getControl('idSetor').value;
    const comum = this.getControl('idComum').value;
    return !!setor && !!comum && this.listaComuns.some(i => i.id === comum && i.idSetor === setor);
  }
  private atualizarComunsOrigem(): void {
    const setor = this.getControl('idSetor').value;
    this.listaComunsSelect = this.listaComuns.filter(i => i.idSetor === setor &&
      (!this.contexto.restritoComum || i.id === this.contexto.idComum))
      .map(i => ({value:i.id!, label:i.nomeCongregacao}));
  }
  private podeConcederGabaritos(): boolean {
    const alvo = this.dadosParaEditar as Usuarios | null;
    if (!alvo || !this.abrangencia.podeConceder(alvo)) return false;
    if (this.gestaoGlobal || Array.isArray(this.auth.usuario?.cidadesGabaritos) || !this.abrangencia.cidadesGestor.length) return true;
    const ids = alvo.idSetores?.length ? alvo.idSetores : alvo.idSetor ? [alvo.idSetor] : [];
    return ids.every(id => this.listaSetores.some(s => s.id === id && this.abrangencia.cidadesGestor.includes(this.abrangencia.cidadeSetor(s))));
  }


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
    private contexto: ContextoSetorService,
    private abrangencia: AbrangenciaGabaritosService,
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
    if (this.auth.globalAutorizado || logado.perfil === 'gestor') {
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

    const grupoGabaritos = acessosGroup.get('gabaritos');
    if (this.podeConcederGabaritos()) grupoGabaritos?.enable({ emitEvent: false });
    else grupoGabaritos?.disable({ emitEvent: false });
    const relatorio = acessosGroup.get('relatorioGabaritos') as FormGroup;
    if (this.auth.globalAutorizado) {
      relatorio.get('read')?.enable({ emitEvent: false });
      for (const tipo of ['create','update','delete']) relatorio.get(tipo)?.disable({ emitEvent: false });
      return;
    }
    relatorio?.disable({ emitEvent: false });
    if (logado.perfil === 'gestor') {
      for (const modulo of this.todosModulos) {
        if (modulo !== 'gabaritos') acessosGroup.get(modulo)?.disable({ emitEvent: false });
      }
      this.getControl('perfil')?.disable({ emitEvent: false });
      return;
    }

    const acessosLogado = this.getAcessosLogado();

    this.todosModulos.forEach((modulo) => {
      if (modulo === 'gabaritos' || modulo === 'relatorioGabaritos') return;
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
      this.liberaEditar = this.permissao('update');
      this.liberaCriar = this.permissao('create');
      this.liberaDeletar = this.permissao('delete');
      this.carregarPerfisPermitidos();
      this.cd.markForCheck();
    });
  }

  private nivelPerfil(perfil: Perfil | string): number {
    const niveis: Record<string, number> = {
      admin: 5,
      regional: 4,
      secretario: 3,
      encarregado: 2,
      instrutor: 1,
    };

    return niveis[perfil] ?? 0;
  }

  private podeGerenciarPerfil(perfilAlvo: Perfil | string): boolean {
    const logado = this.auth.usuario;
    if (!logado || !['regional', 'secretario', 'encarregado', 'instrutor'].includes(perfilAlvo)) return false;

    if (this.auth.globalAutorizado || logado.perfil === 'gestor') return true;

    return this.nivelPerfil(perfilAlvo) <= this.nivelPerfil(logado.perfil);
  }

  private escutarMudancaPerfil() {
    this.getControl('perfil')?.valueChanges.subscribe(
      async (perfil: Perfil) => {
        if (this.ignorarMudancaPerfil) return;
        if (!perfil || !this.dadosForms.get('acessos')) return;

        const mensagem = 'Deseja aplicar as permissões padrão deste perfil?';

        // if (!confirmar) retur;
        if (!(await this.alertService.confirmar(mensagem))) return;

        const config = TIPO_PERFIL[perfil];

        // this.dadosForms.patchValue({
        //   acessos: JSON.parse(JSON.stringify(config.acessos)),
        // });
        const acessosLimitados = { ...this.limitarAcessosPeloUsuarioLogado(config.acessos) };

        delete acessosLimitados.gabaritos;
        delete acessosLimitados.relatorioGabaritos;
        this.dadosForms.patchValue({
          acessos: acessosLimitados,
        });

        this.bloquearPermissoesNaoPermitidas();
      },
    );
  }

  escutarMudancaSetor(): void {
    this.getControl('idSetor').valueChanges.subscribe((idSetor) => {
      this.atualizarComunsOrigem();

      this.dadosForms.patchValue({ idComum: this.contexto.restritoComum ? this.contexto.idComum || '' : '' }, { emitEvent: false });
      this.cd.markForCheck();
    });
  }

  usuarioEhAdmin(): boolean {
    return this.gestaoGlobal && this.cadastrar && !this.setorSelecionado;
  }

  buttonClick(): void {
    this.title = 'Cadastrar Usuário';
    // this.mostrarModal = true;
    // console.log('ENTROU NO BUTTON CLICK');

    this.cadastrar = true;
    this.liberacoes = false;

    // console.log('cadastrar:', this.cadastrar);
    // console.log('liberacoes:', this.liberacoes);

    this.dadosForms = this.criarFormularioCadastro();

    this.escutarMudancaPerfil();
    this.escutarMudancaSetor();

    const usuario = this.auth.usuario;

    if (!usuario) return;

    {
      this.dadosForms.patchValue({
        idSetor: this.contexto.idSetor || '',
      });

      this.atualizarComunsOrigem();

      if (usuario.perfil === 'encarregado' || usuario.perfil === 'instrutor') {
        this.dadosForms.patchValue({
          idComum: this.contexto.idComum || '',
        });
      }
    }
  }

  private criarFormularioCadastro(): FormGroup {
    return this.fb.group({
      nome: ['', Validators.required],
      email: ['', [Validators.required, Validators.email]],
      senha: ['', Validators.required],
      perfil: ['', Validators.required],
      idSetor: ['', Validators.required],
      idComum: ['', Validators.required],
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
    this.auth.getUsuario().subscribe((usuarios) => {
      this.listaUsuarios = usuarios
        .filter((usuario) => this.podeVerUsuario(usuario))
        .map((u) => ({
          ...u,
          nome: (u.nome || '').toUpperCase(),
          perfil2: (u.perfil || '').toUpperCase(),
          // email: 'xxxxxxxxxx@xxxxxx.xxx',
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
      this.atualizarComunsOrigem();
      this.cd.markForCheck();
    });
  }

  // carregarPerfisPermitidos(): void {
  //   const logado = this.auth.usuario;

  //   if (!logado) {
  //     this.listaTipoUsuarioPermitida = [];
  //     return;
  //   }

  //   if (this.auth.globalAutorizado || logado.perfil === 'gestor') {
  //     this.listaTipoUsuarioPermitida = this.listaTipoUsuario.filter(p => this.podeGerenciarPerfil(p.value));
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

    if (this.auth.globalAutorizado || logado.perfil === 'gestor') {
      this.listaTipoUsuarioPermitida = this.listaTipoUsuario.filter(p => this.podeGerenciarPerfil(p.value));
      return;
    }

    this.listaTipoUsuarioPermitida = this.listaTipoUsuario.filter((perfil) =>
      this.podeGerenciarPerfil(perfil.value),
    );
  }

  carregarModulosPermitidosParaEdicao(_perfilEditado: Perfil): void {
    const logado = this.auth.usuario;

    if (!logado) {
      this.modulos = [];
      return;
    }

    // Admin pode ver/alterar todos os módulos
    if (this.auth.globalAutorizado || logado.perfil === 'gestor') {
      this.modulos = [...this.todosModulos];
      return;
    }

    this.modulos = [...this.todosModulos];
  }

  private mesclarAcessosPermitidos(
    acessosOriginais: any,
    acessosNovos: any,
  ): any {
    const logado = this.auth.usuario;

    if (!logado || this.auth.globalAutorizado || logado.perfil === 'gestor') {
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

  podeVerUsuario(usuario: any): boolean {
    const logado = this.auth.usuario;

    if (!logado) return false;

    if (this.auth.globalAutorizado) return true;
    if (logado.perfil === 'gestor') return usuario.idSetor === this.contexto.idSetor && this.podeGerenciarPerfil(usuario.perfil);

    // Só admin vê usuários admin
    if (usuario.perfil === 'admin') return false;

    // Demais veem usuários do próprio setor
    return this.podeGerenciarPerfil(usuario.perfil) && this.auth.temAcessoAoRegistro(usuario);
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
    if (!usuario.uid || usuario.uid === logado.uid) return false;
    if (this.gestaoGlobal) return true;

    if (!this.podeVerUsuario(usuario)) return false;

    if (!this.podeGerenciarPerfil(usuario.perfil)) return false;

    return this.auth.temAcessoAoRegistro(usuario);
  }

  async onSalvar() {
    this.carregando = true;
    // console.log('USUARIO LOGADO:', this.auth.usuario);
    // console.log('UID:', this.auth.usuario?.uid);
    // console.log('PERFIL:', this.auth.usuario?.perfil);

    const usuarioLogado = this.auth.usuario;

    const idSetorFinal = this.contexto.idSetor || (this.gestaoGlobal ? this.dadosForms.value.idSetor : '') || '';
    if (!idSetorFinal || !this.contexto.podeEntrar(idSetorFinal)) { this.carregando = false; this.alertService.aviso('Selecione o setor.'); return; }
    let idComumFinal = this.dadosForms.value.idComum || '';

    if (!this.auth.globalAutorizado) {

      if (
        usuarioLogado?.perfil === 'encarregado' ||
        usuarioLogado?.perfil === 'instrutor'
      ) {
        idComumFinal = this.contexto.idComum || '';
      }
    }
    if (!idComumFinal || !this.listaComuns.some(i => i.id === idComumFinal && i.idSetor === idSetorFinal)) {
      this.carregando = false;
      this.alertService.aviso('Selecione uma comum válida do setor.');
      return;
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
    const alvo = this.dadosParaEditar as Usuarios | null;
    if (!alvo?.uid || !this.podeEditarUsuario(alvo) || !this.houveAlteracao || this.carregando) return;
    const dados = this.dadosForms.getRawValue();
    const anterior = JSON.parse(this.valorOriginalFormulario);
    const perfil = this.perfilProtegido || !this.gestaoGlobal ? alvo.perfil : dados.perfil;
    if (perfil !== alvo.perfil && !this.podeGerenciarPerfil(perfil)) return;
    if (!this.origemValida) { this.alertService.aviso('Informe o setor e a comum do usuário.'); return; }
    const mudouOrigem = dados.idSetor !== (alvo.idSetor || '') || dados.idComum !== (alvo.idComum || '');
    if (mudouOrigem && !this.podeEditarOrigem) { this.alertService.aviso('Sem autorização para alterar a origem.'); return; }
    const alterados: Record<string, PermissoesCRUD> = {};
    for (const modulo of this.todosModulos) {
      const valor = dados.acessos[modulo] as PermissoesCRUD;
      if (JSON.stringify(valor) === JSON.stringify(anterior.acessos[modulo])) continue;
      if (modulo === 'gabaritos') {
        if (!this.podeConcederGabaritos() || (!valor.read && (valor.create || valor.update || valor.delete))) {
          this.alertService.aviso('Confira as permissões de Gabaritos.'); return;
        }
      } else if (modulo === 'relatorioGabaritos') {
        if (!this.gestaoGlobal || valor.create || valor.update || valor.delete) {
          this.alertService.aviso('A gestão global pode liberar somente a leitura do relatório.'); return;
        }
      } else if (!this.gestaoGlobal) {
        this.alertService.aviso('Somente a gestão global pode alterar os demais módulos.'); return;
      }
      alterados[modulo] = valor;
    }
    if (!Object.keys(alterados).length && perfil === alvo.perfil && !mudouOrigem) return;
    this.carregando = true;
    try {
      if (!(await this.alertService.confirmar(`Deseja realmente alterar o acesso de ${alvo.nome}?`))) return;
      await this.auth.updateUsuario(alvo.uid, { perfil, idSetor: dados.idSetor, idComum: dados.idComum, acessosAlterados: alterados }, alvo);
      this.snackBar.open('Atualizado com sucesso!', 'Fechar', { duration: 3000 });
      this.voltarParaLista();
    } catch (error) {
      console.error(error);
      this.snackBar.open('Erro ao atualizar usuário: ' + (error instanceof Error ? error.message : 'Confira as permissões.'), 'Fechar', { duration: 6000 });
    } finally { this.carregando = false; }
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
    if (!this.podeEditarUsuario(select)) return;
    this.cadastrar = false;
    this.liberacoes = true;

    this.ignorarMudancaPerfil = true;
    this.title = 'EDITAR USUÁRIO';
    this.usuarioSelecionado =
      select.nome.toUpperCase() + ' - ' + select.perfil.toUpperCase();
    this.dadosParaEditar = { ...select };
    this.dadosForms = this.fb.group({
      perfil: [''],
      idSetor: ['', Validators.required],
      idComum: ['', Validators.required],
      acessos: this.fb.group({
        gabaritos: this.fb.group({ read: [false], create: [false], update: [false], delete: [false] }),
        relatorioGabaritos: this.fb.group({ read: [false], create: [false], update: [false], delete: [false] }),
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
        perfil: select.perfil,
        idSetor: select.idSetor || '',
        idComum: select.idComum || '',
        acessos: select.acessos ?? {},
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

    this.aplicarRegraReadFalse();
    this.bloquearPermissoesNaoPermitidas();
    if (this.perfilProtegido || !this.gestaoGlobal) this.getControl('perfil').disable({ emitEvent: false });
    if (!this.gestaoGlobal && this.auth.usuario?.perfil !== 'gestor') {
      this.dadosForms.get('acessos')?.disable({ emitEvent: false });
    }

    this.atualizarComunsOrigem();
    if (!this.gestaoGlobal) this.getControl('idSetor').disable({ emitEvent: false });
    if (!this.podeEditarOrigem) this.getControl('idComum').disable({ emitEvent: false });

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
