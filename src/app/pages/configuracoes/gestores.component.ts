import { Auth, EmailAuthProvider, reauthenticateWithCredential } from '@angular/fire/auth';
import { AlertService } from '../../services/alert.service';
import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AuthService, Usuarios } from '../../services/auth.service';
import { GestaoGlobalService } from '../../services/gestao-global.service';
import { FirestoreService } from '../../services/firestore.service';
import { combineLatest, map, switchMap, of, catchError } from 'rxjs';
@Component({
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './gestores.component.html',
  styleUrl: './gestores.component.css',
})
export class GestoresComponent {
  private auth = inject(AuthService);
  private gestao = inject(GestaoGlobalService);
  private firestore = inject(FirestoreService);
  busca = '';
  selecionado: Usuarios | null = null;
  vinculos: string[] = [];
  igrejasPorSetor: Record<string, string> = {};
  get perfilLocal(): boolean { return ['instrutor', 'encarregado'].includes(this.selecionado?.perfil ?? ''); }
  readonly igrejas$ = this.firestore.getIgrejas();
  igrejasDoSetor(igrejas: import('../../services/firestore.service').Igrejas[], setor: string) {
    return igrejas.filter(i => i.idSetor === setor).sort((a,b) => a.nomeCongregacao.localeCompare(b.nomeCongregacao, 'pt-BR'));
  }
  get igrejasCompletas(): boolean { return !this.perfilLocal || this.vinculos.every(id => !!this.igrejasPorSetor[id]); }
  cidadeVinculo = '';
  ocupado = false;
  mensagem = '';
  manterAnterior = true;
  private firebaseAuth = inject(Auth);
  private alert = inject(AlertService);
  acaoGlobal: 'autorizar' | 'revogar' | 'transferir' | null = null;
  senhaConfirmacao = '';
  erroAcao = '';

  fecharVinculos(): void {
    this.selecionado = null;
    this.cancelarAcao();
  }
  cancelarAcao(): void {
    this.acaoGlobal = null;
    this.senhaConfirmacao = '';
    this.erroAcao = '';
    this.manterAnterior = true;
  }
  async confirmarAcaoGlobal(): Promise<void> {
    const uid = this.selecionado?.uid;
    const acao = this.acaoGlobal;
    const atual = this.firebaseAuth.currentUser;
    if (!uid || !acao || !atual?.email || !this.senhaConfirmacao || this.ocupado || !this.escritaLiberada) return;
    this.ocupado = true;
    this.erroAcao = '';
    try {
      await reauthenticateWithCredential(atual, EmailAuthProvider.credential(atual.email, this.senhaConfirmacao));
      if (acao === 'transferir') await this.gestao.transferirTitularidade(uid, this.manterAnterior);
      else await this.gestao.definirAcesso(uid, acao === 'autorizar');
      this.fecharVinculos();
      this.notificarSucesso();
    } catch (e) {
      this.alert.erro('Não foi possível concluir. Verifique a senha e as permissões.');
    } finally {
      this.senhaConfirmacao = '';
      this.ocupado = false;
    }
  }
  private notificarSucesso(): void {
    this.alert.sucesso('Alteração concluída.');
  }
  perfil = '';
  setor = '';
  readonly perfis = [
    'admin',
    'gestor',
    'regional',
    'secretario',
    'encarregado',
    'instrutor',
  ];
  // Escritas liberadas somente na etapa de publicacao coordenada das regras.
  readonly escritaLiberada = false;
  restaurarGestor = false;
  get perfilAnterior(): string {
    return (this.selecionado as (Usuarios & { perfilAnteriorGestor?: string }) | null)?.perfilAnteriorGestor ?? '';
  }
  get restauracaoLocal(): boolean {
    return this.restaurarGestor && ['instrutor','encarregado'].includes(this.perfilAnterior);
  }
  async promoverGestor(): Promise<void> {
    const uid = this.selecionado?.uid;
    if (!uid || !this.escritaLiberada || this.ocupado || this.vinculosAlterados) return;
    if (this.selecionado?.perfil === 'gestor') {
      if (!['regional','secretario','encarregado','instrutor'].includes(this.perfilAnterior)) {
        this.alert.aviso('Perfil anterior não registrado. Regularize o cadastro antes de remover a função.');
        return;
      }
      if (!this.restaurarGestor && ['instrutor','encarregado'].includes(this.perfilAnterior)) {
        const u = this.selecionado as Usuarios & { igrejasAnterioresGestor?: Record<string,string>; setorAnteriorGestor?: string; comumAnteriorGestor?: string };
        this.igrejasPorSetor = { ...u.igrejasAnterioresGestor };
        if (u.setorAnteriorGestor && u.comumAnteriorGestor && !this.igrejasPorSetor[u.setorAnteriorGestor]) this.igrejasPorSetor[u.setorAnteriorGestor] = u.comumAnteriorGestor;
        this.restaurarGestor = true;
        return;
      }
      if (this.restauracaoLocal && !this.vinculos.every(id => !!this.igrejasPorSetor[id])) return;
      const igrejas = { ...this.igrejasPorSetor };
      if (await this.alert.confirmar('Remover a função de gestor e restaurar o perfil anterior?')) {
        if (this.selecionado?.uid !== uid) return;
        await this.executar(() => this.gestao.removerGestor(uid, igrejas));
      }
      return;
    }
    if (await this.alert.confirmar('Promover este usuário a gestor dos setores já autorizados? Esta ação amplia suas permissões administrativas.')) {
      if (this.selecionado?.uid !== uid) return;
      await this.executar(() => this.gestao.promoverGestor(uid));
    }
  }
  readonly dados$ = this.gestao.acesso$.pipe(
    switchMap((acesso) =>
      acesso.global
        ? combineLatest([
            this.auth.getUsuario(),
            this.firestore.getSetor(),
            this.gestao.listar().pipe(
              map((membros) => ({ membros, erro: false })),
              catchError(() => of({ membros: [], erro: true })),
            ),
          ]).pipe(
            map(([usuarios, setores, resultado]) => ({
              acesso,
              usuarios: [...usuarios].sort((a, b) =>
                (a.nome || '').localeCompare(b.nome || '', 'pt-BR'),
              ),
              setores,
              ...resultado,
            })),
          )
        : of(null),
    ),
  );
  editarVinculos(u: Usuarios, setores: { id?: string; nomeCidade?: string; estado?: string }[]): void {
    this.cancelarAcao();
    this.restaurarGestor = false;
    this.selecionado = u;
    this.igrejasPorSetor = { ...u.igrejasPorSetor };
    if (u.idSetor && u.idComum && !this.igrejasPorSetor[u.idSetor]) this.igrejasPorSetor[u.idSetor] = u.idComum;
    const atual = setores.find(s => s.id === u.idSetor) ?? setores.find(s => !!s.id && u.idSetores?.includes(s.id));
    this.cidadeVinculo = atual ? this.cidadeSetor(atual) : '';
    this.vinculos = [
      ...(u.idSetores?.length ? u.idSetores : u.idSetor ? [u.idSetor] : []),
    ];
    this.mensagem = '';
  }
  alternar(id: string, marcado: boolean): void {
    this.vinculos = marcado
      ? [...new Set([...this.vinculos, id])]
      : this.vinculos.filter((s) => s !== id);
  }
  async executar(acao: () => Promise<void>): Promise<void> {
    if (!this.escritaLiberada || this.ocupado) return;
    this.ocupado = true;
    this.mensagem = '';
    try {
      await acao();
      this.selecionado = null;
      this.notificarSucesso();
    } catch (e) {
      this.alert.erro(e instanceof Error ? e.message : 'Falha na alteração.');
    } finally {
      this.ocupado = false;
    }
  }
  get vinculosAlterados(): boolean {
    const u = this.selecionado;
    if (!u) return false;
    const anteriores = new Set(u.idSetores?.length ? u.idSetores : u.idSetor ? [u.idSetor] : []);
    return anteriores.size !== this.vinculos.length || this.vinculos.some(id => !anteriores.has(id) || (this.perfilLocal && this.igrejasPorSetor[id] !== (u.igrejasPorSetor?.[id] || (id === u.idSetor ? u.idComum : undefined))));
  }
  async salvarVinculos(): Promise<void> {
    if (!this.escritaLiberada || !this.vinculosAlterados || !this.igrejasCompletas) return;
    const uid = this.selecionado?.uid;
    if (!uid || !this.vinculos.length || !this.escritaLiberada) return;
    if (await this.alert.confirmar('Confirmar os setores selecionados, mantendo o perfil atual?'))
      void this.executar(() => this.gestao.definirSetores(uid, this.vinculos, this.igrejasPorSetor));
  }
  corresponde(u: import('../../services/auth.service').Usuarios): boolean {
    const normalizar = (v: string) =>
      v
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
    return (
      normalizar((u.nome || '') + ' ' + (u.email || '')).includes(
        normalizar(this.busca.trim()),
      ) &&
      (!this.perfil || u.perfil === this.perfil) &&
      (!this.setor ||
        u.idSetor === this.setor ||
        u.idSetores?.includes(this.setor) === true)
    );
  }
  cidadeSetor(s: { nomeCidade?: string; estado?: string }): string {
    return [s.nomeCidade?.trim(), s.estado?.trim()].filter(Boolean).join(' - ') || 'Cidade não informada';
  }
  agruparSetores<T extends { nomeCidade?: string; estado?: string; nomeSetor: string }>(setores: T[]) {
    return [...new Set(setores.map(s => this.cidadeSetor(s)))].sort((a,b) => a.localeCompare(b,'pt-BR')).map(cidade => ({ cidade, itens: setores.filter(s => this.cidadeSetor(s) === cidade).sort((a,b) => a.nomeSetor.localeCompare(b.nomeSetor,'pt-BR')) }));
  }
  limpar(): void {
    this.busca = '';
    this.perfil = '';
    this.setor = '';
  }
  global(uid: string | undefined, membros: Record<string, unknown>[]): boolean {
    return (
      !!uid && membros.some((m) => m['uid'] === uid && m['ativo'] === true)
    );
  }
  titular(uid: string | undefined, acesso: { principal: boolean }): boolean {
    return !!uid && acesso.principal && uid === this.auth.usuario?.uid;
  }
}
