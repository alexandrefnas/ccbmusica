import { inject, Injectable, Injector } from '@angular/core';
import {
  Auth,
  authState,
  browserLocalPersistence,
  setPersistence,
  signInWithEmailAndPassword,
  signOut,
  user,
} from '@angular/fire/auth';
import {
  collection,
  collectionData,
  query,
  where,
  doc,
  docData,
  Firestore,
  getDoc,
  setDoc,
  runTransaction,
} from '@angular/fire/firestore';
import { User } from '@angular/fire/auth';
import { Router } from '@angular/router';
import { getApps, initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  getAuth,
  reauthenticateWithCredential,
  sendPasswordResetEmail,
  updatePassword,
} from 'firebase/auth';
import {
  BehaviorSubject,
  catchError,
  combineLatest,
  filter,
  firstValueFrom,
  map,
  Observable,
  of,
  shareReplay,
  startWith,
  switchMap,
  take,
  timeout,
} from 'rxjs';
import { firebaseConfig } from '../../firebase.config';
// import { Functions, httpsCallable } from '@angular/fire/functions';

import { ContextoSetorService } from './contexto-setor.service';
import { GestaoGlobalService } from './gestao-global.service';

export interface PermissoesCRUD {
  read: boolean;
  create: boolean;
  update: boolean;
  delete: boolean;
}

export interface Acessos {
  igrejas?: PermissoesCRUD;
  instrumentos?: PermissoesCRUD;
  criterios?: PermissoesCRUD;
  setores?: PermissoesCRUD;
  usuarios?: PermissoesCRUD;
  candidatos?: PermissoesCRUD;
  grupoExames?: PermissoesCRUD;
  exames?: PermissoesCRUD;
  solicitacoes?: PermissoesCRUD;
  logs: PermissoesCRUD;
  gabaritos?: PermissoesCRUD;
  relatorioGabaritos?: PermissoesCRUD;
  historicoAluno?: PermissoesCRUD;
  tiposExames?: PermissoesCRUD;
}

export interface Usuarios {
  uid?: string;
  nome: string;
  email: string;
  perfil: string;
  idSetor?: string;
  idSetores?: string[];
  /** Campo legado, mantido apenas para leitura de cadastros anteriores. */
  cidadeGabaritos?: string;
  cidadesGabaritos?: string[];
  igrejasPorSetor?: Record<string, string>;
  idComum?: string;
  acessos?: Acessos;
}

/** Autorização municipal explícita; nunca inferida dos setores selecionados. */
export function cidadesGabaritosDoUsuario(u: Usuarios | null | undefined): string[] {
  if (u?.perfil !== 'gestor') return [];
  const ids = Array.isArray(u.cidadesGabaritos) ? u.cidadesGabaritos : u.cidadeGabaritos ? [u.cidadeGabaritos] : [];
  return [...new Set(ids.filter(c => typeof c === 'string' && !!c && c.length <= 150 && !c.includes('/') && c !== '.' && c !== '..'))].sort();
}

@Injectable({
  providedIn: 'root',
})
export class AuthService {
  private auth = inject(Auth);
  private injector = inject(Injector);
  private gestao = inject(GestaoGlobalService);
  private firestore = inject(Firestore);
  private router = inject(Router);

  authUserSnapshot: Usuarios | null = null;
  private globalSessao = false;
  private uidSessao: string | null = null;
  get globalAutorizado(): boolean { return !!this.usuario && this.globalSessao; }

  public authInicializado$ = new BehaviorSubject<boolean>(false);
  public usuarioLogado$ = new BehaviorSubject<Usuarios | null>(null);

  currentUser$: Observable<any>;
  currentUserData$: Observable<any | null>;

  constructor() {
    this.currentUser$ = authState(this.auth).pipe(
      shareReplay({ bufferSize: 1, refCount: true }),
    );

    this.currentUserData$ = this.currentUser$.pipe(
      switchMap((userAuth) => {
        this.limparSessao();
        if (!userAuth) {
          this.authInicializado$.next(true);
          return of(null);
        }

        const uid = userAuth.uid as string;
        const perfil$ = docData(doc(this.firestore, 'usuarios', uid), { idField: 'uid' }).pipe(
          map(usuario => (usuario as Usuarios | undefined) ?? null),
          catchError(erro => { console.error('Falha ao carregar usuário:', erro); return of(null); }),
        );
        return combineLatest([perfil$, this.gestao.acesso$]).pipe(
          filter(([, acesso]) => acesso.uid === uid && acesso.pronto && this.auth.currentUser?.uid === uid),
          map(([usuario, acesso]) => {
            this.authUserSnapshot = usuario;
            this.globalSessao = !!usuario && acesso.global;
            this.uidSessao = uid;
            this.usuarioLogado$.next(usuario);
            this.authInicializado$.next(true);
            return usuario;
          }),
          startWith(null),
        );
      }),
      shareReplay({ bufferSize: 1, refCount: true }),
    );
    this.currentUserData$.subscribe();
  }

  private limparSessao(): void {
    this.authUserSnapshot = null;
    this.globalSessao = false;
    this.uidSessao = null;
    this.authInicializado$.next(false);
    this.usuarioLogado$.next(null);
  }

  // Não aceita o replay da conta anterior nem o estado intermediário do login.
  async aguardarSessao(uid: string): Promise<Usuarios | null> {
    const usuario = await firstValueFrom(this.currentUserData$.pipe(
      filter(dados => this.authInicializado$.value && this.uidSessao === uid && this.auth.currentUser?.uid === uid && (!dados || dados.uid === uid)),
      take(1), timeout(20000),
    )) as Usuarios | null;
    if (!usuario) return null;
    const contexto = this.injector.get(ContextoSetorService);
    await firstValueFrom(contexto.setores$.pipe(filter(() => contexto.contextoPronto(uid)), take(1), timeout(20000)));
    return this.usuario?.uid === uid ? this.usuario : null;
  }

  async aguardarAuth(): Promise<User | null> {
    await this.auth.authStateReady();
    return this.auth.currentUser;
  }

  async recuperarSenha(email: string): Promise<void> {
    await sendPasswordResetEmail(this.auth, email.trim());
  }

  async login(email: string, senha: string): Promise<void> {
    await setPersistence(this.auth, browserLocalPersistence);

    const cred = await signInWithEmailAndPassword(this.auth, email, senha);

    try {
      const ref = doc(this.firestore, 'usuarios', cred.user.uid);
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        await setDoc(ref, {
          uid: cred.user.uid,
          email: cred.user.email,
          nome: '',
          perfil: 'usuario',
        });
      }
      if (!await this.aguardarSessao(cred.user.uid)) throw new Error('Não foi possível carregar o usuário.');
      if (typeof window !== 'undefined') localStorage.setItem('authCache', 'logado');
    } catch (erro) {
      if (this.auth.currentUser?.uid === cred.user.uid) await this.logout();
      throw erro;
    }
  }

  async logout() {
    if (typeof window !== 'undefined') {
      localStorage.removeItem('authCache');
    }

    this.limparSessao();
    this.injector.get(ContextoSetorService).sair();

    await signOut(this.auth);

    await firstValueFrom(
      this.currentUser$.pipe(
        filter((user) => user === null),
        take(1),
      ),
    );

    this.authInicializado$.next(true);

    await this.router.navigateByUrl('/login', { replaceUrl: true });
  }

  get estaLogado(): boolean {
    return !!this.usuario;
  }

  get usuario() {
    return this.authUserSnapshot?.uid === this.auth.currentUser?.uid ? this.authUserSnapshot : null;
  }

  getUsuarioAtualObservable() {
    return this.currentUserData$;
  }

  temPermissao(tabela: keyof Acessos, tipo: keyof PermissoesCRUD): boolean {
    const usuario = this.usuario;

    if (!usuario) return false;

    // Gabaritos exige CRUD explícito, inclusive para gestores.
    if (tabela === 'relatorioGabaritos') return tipo === 'read' && usuario.acessos?.relatorioGabaritos?.read === true;
    // Historico: somente leitura, sem herdar exames.read ou acesso global.
    if (tabela === 'historicoAluno') return tipo === 'read' && usuario.acessos?.historicoAluno?.read === true;
    if (tabela === 'gabaritos') return usuario.acessos?.gabaritos?.[tipo] === true && (tipo === 'read' || usuario.acessos?.gabaritos?.read === true);
    if (tabela === 'tiposExames') return usuario.acessos?.tiposExames?.read === true && usuario.acessos?.tiposExames?.[tipo] === true;
    if (this.globalAutorizado) return true;
    if (usuario.acessos?.[tabela]?.[tipo] !== true) return false;

    // Operações estruturais ainda protegidas pelas regras aprovadas.
    if (tabela === 'instrumentos' || tabela === 'logs') return tipo === 'read';
    if (tabela === 'usuarios' && tipo === 'delete') return false;
    if (tabela === 'setores') {
      if (tipo === 'delete') return false;
      if (tipo === 'create') return usuario.perfil === 'gestor'; // cadastro + vínculo atômico
      if (tipo === 'update') return !['encarregado','instrutor'].includes(usuario.perfil);
    }
    if (tabela === 'igrejas' && (tipo === 'create' || tipo === 'delete'))
      return !['encarregado','instrutor'].includes(usuario.perfil);
    return true;
  }

  getUsuario(): Observable<Usuarios[]> {
    const contexto = this.injector.get(ContextoSetorService);
    return combineLatest([this.currentUserData$, this.gestao.acesso$, contexto.setorAtivo$]).pipe(
      switchMap(([dados, acesso, setor]) => {
        const usuario = dados as Usuarios | null;
        if (!usuario) return of([] as Usuarios[]);
        const ref = collection(this.firestore, 'usuarios');
        if (acesso.global) return collectionData(ref, { idField: 'uid' }) as Observable<Usuarios[]>;
        if (!setor || !contexto.podeEntrar(setor)) return of([] as Usuarios[]);
        const perfis = ['instrutor', 'encarregado', 'secretario', 'regional'];
        const gestor = usuario.perfil === 'gestor';
        if (!this.temPermissao('usuarios', 'read')) return of([] as Usuarios[]);
        const permitidos = gestor ? perfis : perfis.slice(0, perfis.indexOf(usuario.perfil) + 1);
        const local = ['instrutor', 'encarregado'].includes(usuario.perfil);
        if (!permitidos.length || (local && !contexto.idComum)) return of([] as Usuarios[]);
        return combineLatest(permitidos.map(perfil => {
          const filtros = [where('idSetor', '==', setor), where('perfil', '==', perfil)];
          if (local) filtros.push(where('idComum', '==', contexto.idComum));
          return collectionData(query(ref, ...filtros), { idField: 'uid' }) as Observable<Usuarios[]>;
        })).pipe(map(listas => listas.flat()));
      })
    );
  }

  async updateUsuario(uid: string, dados: any, original?: Usuarios) {
    if (!this.temPermissao('usuarios', 'update') || uid === this.usuario?.uid) throw new Error('Operação não autorizada.');
    const ref = doc(this.firestore, 'usuarios', uid);
    return runTransaction(this.firestore, async tx => {
      const atual = await tx.get(ref);
      if (!atual.exists()) throw new Error('Usuário não encontrado.');
      const antes = atual.data();
      if (!original) {
        // Compatibilidade com outros chamadores; não sobrescreve o CRUD de gabaritos.
        const acessos = { ...dados.acessos };
        if (antes['acessos']?.gabaritos !== undefined) acessos.gabaritos = antes['acessos'].gabaritos;
        else delete acessos.gabaritos;
        if (antes['acessos']?.relatorioGabaritos !== undefined) acessos.relatorioGabaritos = antes['acessos'].relatorioGabaritos;
        else delete acessos.relatorioGabaritos;
        // Outros fluxos de atualizacao nao podem sobrescrever a nova autorizacao.
        if (antes['acessos']?.historicoAluno !== undefined) acessos.historicoAluno = antes['acessos'].historicoAluno;
        else delete acessos.historicoAluno;
        if (antes['acessos']?.tiposExames !== undefined) acessos.tiposExames = antes['acessos'].tiposExames;
        else delete acessos.tiposExames;
        tx.update(ref, { perfil: dados.perfil, idSetor: dados.idSetor || '', idComum: dados.idComum || '', acessos });
        return;
      }
      if (uid === this.usuario?.uid || original.uid !== uid) throw new Error('Operação não autorizada.');
      if (antes['perfil'] !== original.perfil || (antes['idSetor'] ?? '') !== (original.idSetor ?? '') ||
          JSON.stringify(antes['idSetores'] ?? []) !== JSON.stringify(original.idSetores ?? [])) throw new Error('Usuário alterado. Atualize a lista.');
      const acessos = { ...(antes['acessos'] ?? {}) };
      const alterados = dados.acessosAlterados as Record<string, PermissoesCRUD>;
      for (const [modulo, crud] of Object.entries(alterados)) {
        if (modulo === 'tiposExames' && !this.globalAutorizado) throw new Error('Operacao nao autorizada.');
        const anterior = original.acessos?.[modulo as keyof Acessos];
        const corrente = acessos[modulo];
        if (['read','create','update','delete'].some(k => corrente?.[k] !== anterior?.[k as keyof PermissoesCRUD])) throw new Error('Permissões alteradas em outra sessão.');
        acessos[modulo] = crud;
      }
      const setor = dados.idSetor || '';
      const comum = dados.idComum || '';
      const mudouOrigem = setor !== (antes['idSetor'] ?? '') || comum !== (antes['idComum'] ?? '');
      const mudouPerfil = dados.perfil !== antes['perfil'];
      const patch: Partial<Pick<Usuarios, 'acessos' | 'perfil' | 'idSetor' | 'idComum' | 'idSetores' | 'igrejasPorSetor'>> = { acessos };
      if (mudouOrigem || mudouPerfil) {
        if ((antes['idComum'] ?? '') !== (original.idComum ?? '') ||
          JSON.stringify(antes['igrejasPorSetor'] ?? {}) !== JSON.stringify(original.igrejasPorSetor ?? {})) throw new Error('Comum alterada em outra sessão. Atualize a lista.');
        if (!setor || !comum) throw new Error('Setor e comum obrigatórios.');
        const igreja = await tx.get(doc(this.firestore, 'igrejas', comum));
        if (!igreja.exists() || igreja.data()['idSetor'] !== setor) throw new Error('Comum incompatível com o setor.');
        const ids: string[] = antes['idSetores'] ?? [];
        const novosIds = ids.length ? [...new Set(ids.map(id => id === antes['idSetor'] ? setor : id).concat(setor))] : [];
        const local = ['encarregado','instrutor'].includes(dados.perfil);
        const mapa: Record<string,string> = { ...(antes['igrejasPorSetor'] ?? {}) };
        if (antes['idSetor'] !== setor) delete mapa[antes['idSetor']];
        if (local && novosIds.length) mapa[setor] = comum;
        const igrejas = local && novosIds.length ? Object.fromEntries(Object.entries(mapa).filter(([id]) => novosIds.includes(id))) : {};
        patch['idSetor'] = setor;
        patch['idComum'] = comum;
        if (ids.length && JSON.stringify(ids) !== JSON.stringify(novosIds)) patch['idSetores'] = novosIds;
        if (JSON.stringify(igrejas) !== JSON.stringify(antes['igrejasPorSetor'] ?? {})) patch['igrejasPorSetor'] = igrejas;
      }
      if (mudouPerfil) patch['perfil'] = dados.perfil;
      tx.update(ref, patch);
    });
  }

  get usuarioEmail() {
    return this.auth.currentUser;
  }

  async reautenticarEAlterarSenha(
    email: string,
    senhaAtual: string,
    novaSenha: string,
  ) {
    const usuario = this.auth.currentUser;

    if (!usuario) {
      throw new Error('Usuário não está logado.');
    }

    const credencial = EmailAuthProvider.credential(email, senhaAtual);

    await reauthenticateWithCredential(usuario, credencial);
    await updatePassword(usuario, novaSenha);
  }

  // ⚙️ Cadastro com perfil
  // async cadastrar(email: string, senha: string, dadosExtras: any) {
  //   const secondaryApp =
  //     getApps().find((app) => app.name === 'secondary') ||
  //     initializeApp(firebaseConfig, 'secondary');

  //   const secondaryAuth = getAuth(secondaryApp);
  //   const cred = await createUserWithEmailAndPassword(
  //     secondaryAuth,
  //     email,
  //     senha,
  //   );
  //   const ref = doc(this.firestore, 'usuarios', cred.user.uid);
  //   await setDoc(ref, {
  //     uid: cred.user.uid,
  //     email,
  //     ...dadosExtras,
  //   });

  //   // limpa sessão secundária
  //   await signOut(secondaryAuth);
  //   return cred;
  // }

  async cadastrar(email: string, senha: string, dadosExtras: any) {
    if (!this.temPermissao('usuarios', 'create')) throw new Error('Operação não autorizada.');
    const secondaryApp =
      getApps().find((app) => app.name === 'secondary') ||
      initializeApp(firebaseConfig, 'secondary');

    const secondaryAuth = getAuth(secondaryApp);

    const cred = await createUserWithEmailAndPassword(
      secondaryAuth,
      email,
      senha,
    );

    const ref = doc(this.firestore, 'usuarios', cred.user.uid);

    await setDoc(ref, {
      uid: cred.user.uid,
      email: email.toLowerCase().trim(),
      ...dadosExtras,
    });

    await signOut(secondaryAuth);

    return cred;
  }

  temAcessoAoRegistro(registro: any): boolean {
    const usuario = this.usuario;

    if (!usuario) return false;

    const contexto = this.injector.get(ContextoSetorService);
    if (this.globalAutorizado || usuario.perfil === 'gestor') {
      return !!contexto.idSetor && contexto.podeEntrar(contexto.idSetor) && registro.idSetor === contexto.idSetor;
    }

    // Regional e Secretário veem o setor inteiro
    if (usuario.perfil === 'regional' || usuario.perfil === 'secretario') {
      return !!contexto.idSetor && contexto.podeEntrar(contexto.idSetor) && registro.idSetor === contexto.idSetor;
    }

    // Encarregado e Instrutor veem somente a comum
    if (usuario.perfil === 'encarregado' || usuario.perfil === 'instrutor') {
      return !!contexto.idSetor && contexto.podeEntrar(contexto.idSetor) && registro.idSetor === contexto.idSetor && registro.idComum === contexto.idComum;
    }

    return false;
  }

  // podeVerRegistro(registro: any, tabela: keyof Acessos): boolean {
  //   return (
  //     this.temPermissao(tabela, 'read') && this.temAcessoAoRegistro(registro)
  //   );
  // }

  podeVerRegistro(registro: any, tabela: keyof Acessos): boolean {
    // precisa ter permissão de leitura na tabela
    const temPermissao = this.temPermissao(tabela, 'read');
    // precisa respeitar o vínculo do usuário (comum/setor/admin)
    const temAcesso = this.temAcessoAoRegistro(registro);

    return temPermissao && temAcesso;
  }
}
