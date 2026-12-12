import { Auth, EmailAuthProvider, reauthenticateWithCredential } from '@angular/fire/auth';
import { AlertService } from '../../services/alert.service';
import { Component, EventEmitter, Output, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AuthService, Usuarios, cidadesGabaritosDoUsuario } from '../../services/auth.service';
import { GestaoGlobalService } from '../../services/gestao-global.service';
import { FirestoreService, type Setor } from '../../services/firestore.service';
import { AbrangenciaGabaritosService } from '../../services/abrangencia-gabaritos.service';
import { combineLatest, map, switchMap, of, catchError } from 'rxjs';
@Component({
  selector: 'tcx-gestores',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './gestores.component.html',
  styleUrl: './gestores.component.css',
  styles: [`
    .vinculo-busca { box-sizing:border-box;width:100%;height:32px;padding:6px 9px;border:1px solid #b9c4d0;border-radius:5px;background:var(--cor-input-fundo,#fff);color:var(--cor-texto,#24374c) }
    .vinculo-resumo { display:flex;gap:6px 18px;flex-wrap:wrap;margin:8px 0;font-size:12px;color:var(--cor-texto,#40556d) }
    .vinculo-grupo { border:1px solid var(--cor-borda,#dce3eb);border-radius:5px;margin:6px 0;overflow:hidden }
    .editor .vinculo-grupo button.cidade-toggle:not(:disabled) { display:flex;align-items:center;justify-content:space-between;gap:8px;text-align:left;width:100%;border:0;margin:0;padding:8px 10px;background:var(--cor-input-fundo,#fff);color:var(--cor-texto,#24374c);border-radius:0 }
    .cidade-toggle span { display:flex;flex-wrap:wrap;align-items:center;gap:4px 12px;min-width:0 }
    .cidade-toggle small { font-size:11px;font-weight:normal;color:var(--cor-texto,#596675) }
    .cidade-itens { border-top:1px solid var(--cor-borda,#dce3eb);padding:4px 10px 6px }
    .cidade-integral { display:flex;align-items:center;gap:6px;font-size:13px;font-weight:600;margin:5px 0 }
    .cidade-integral input { margin:0 }
    .editor .cidade-itens .vinculos { margin:3px 0;gap:4px 18px }
    .editor .vinculo-acoes { display:flex;flex-wrap:wrap;gap:4px;margin-top:8px }
    .editor:has(.vinculo-grupo) { max-height:65% }
    @media(max-width:650px) { .editor:has(.vinculo-grupo) { max-height:65% } }
  `],
})
export class GestoresComponent {
  @Output() editarUsuario = new EventEmitter<Usuarios>();
  podeEditar(u: Usuarios, dados: { acesso: { principal: boolean }; membros: Record<string, unknown>[]; erro: boolean }): boolean {
    return !!u.uid && u.uid !== this.auth.usuario?.uid && !dados.erro &&
      (dados.acesso.principal || !dados.membros.some(m => m['uid'] === u.uid));
  }
  private auth = inject(AuthService);
  private gestao = inject(GestaoGlobalService);
  private firestore = inject(FirestoreService);
  private abrangencia = inject(AbrangenciaGabaritosService);
  busca = '';
  selecionado: Usuarios | null = null;
  vinculos: string[] = [];
  igrejasPorSetor: Record<string, string> = {};
  get perfilLocal(): boolean { return ['instrutor', 'encarregado'].includes(this.selecionado?.perfil ?? ''); }
  readonly igrejas$ = this.firestore.getIgrejas(true);
  igrejasDoSetor(igrejas: import('../../services/firestore.service').Igrejas[], setor: string) {
    return igrejas.filter(i => i.idSetor === setor).sort((a,b) => a.nomeCongregacao.localeCompare(b.nomeCongregacao, 'pt-BR'));
  }
  get igrejasCompletas(): boolean { return !this.perfilLocal || this.vinculos.every(id => !!this.igrejasPorSetor[id]); }
  cidadesMunicipais: string[] = [];
  buscaVinculo = '';
  cidadesAbertas: string[] = [];
  municipioPendente = false;
  private setoresVinculo: Setor[] = [];
  private gruposVinculo: { cidade: string; itens: Setor[] }[] = [];
  private idsDaCidade(cidade: string): string[] {
    return [...new Set(this.setoresVinculo.filter(s => !!s.id && !!s.nomeCidade?.trim() && !!s.estado?.trim() && this.cidadeSetor(s) === cidade).map(s => s.id!))];
  }
  private normalizarVinculo(v: string): string { return v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
  get gruposFiltrados() {
    const busca = this.normalizarVinculo(this.buscaVinculo.trim());
    return this.gruposVinculo.filter(g => !busca || this.normalizarVinculo([g.cidade, ...g.itens.map(s => s.nomeSetor)].join(' ')).includes(busca));
  }
  cidadeAberta(cidade: string): boolean { return !!this.buscaVinculo.trim() || this.cidadesAbertas.includes(cidade); }
  alternarCidadeAberta(cidade: string): void {
    this.cidadesAbertas = this.cidadesAbertas.includes(cidade) ? this.cidadesAbertas.filter(c => c !== cidade) : [...this.cidadesAbertas, cidade];
  }
  quantidadeCidade(cidade: string): number {
    return this.gruposVinculo.find(g => g.cidade === cidade)?.itens.filter(s => !!s.id && this.vinculos.includes(s.id)).length ?? 0;
  }
  get quantidadeIndividuais(): number {
    const municipais = new Set(this.cidadesMunicipais.flatMap(c => this.idsDaCidade(c)));
    return this.vinculos.filter(id => !municipais.has(id)).length;
  }
  podeMunicipal(cidade: string): boolean {
    return this.selecionado?.perfil === 'gestor' && this.idsDaCidade(cidade).length > 0;
  }
  get vinculosValidos(): boolean {
    return this.vinculos.length > 0 && this.igrejasCompletas &&
      this.vinculos.every(id => this.setoresVinculo.some(s => s.id === id)) &&
      this.cidadesMunicipais.every(c => this.podeMunicipal(c) && this.idsDaCidade(c).every(id => this.vinculos.includes(id)));
  }
  alterarMunicipal(cidade: string, municipal: boolean): void {
    if (this.ocupado || this.restaurarGestor || !this.podeMunicipal(cidade)) return;
    this.cidadesMunicipais = municipal ? [...new Set([...this.cidadesMunicipais, cidade])].sort() : this.cidadesMunicipais.filter(c => c !== cidade);
    if (municipal) this.vinculos = [...new Set([...this.vinculos, ...this.idsDaCidade(cidade)])];
  }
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
  readonly escritaLiberada = true;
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
    if (!this.selecionado?.idSetor || !this.selecionado?.idComum) { this.alert.aviso('Informe setor e comum em Editar usuário.'); return; }
    if (this.selecionado?.perfil === 'gestor') {
      if (!['regional','secretario','encarregado','instrutor'].includes(this.perfilAnterior)) {
        this.alert.aviso('Perfil anterior não registrado. Regularize o cadastro antes de remover a função.');
        return;
      }
      if (!this.restaurarGestor && ['instrutor','encarregado'].includes(this.perfilAnterior)) {
        const u = this.selecionado as Usuarios & { igrejasAnterioresGestor?: Record<string,string>; setorAnteriorGestor?: string; comumAnteriorGestor?: string };
        this.igrejasPorSetor = { ...u.igrejasAnterioresGestor };
        if (u.idSetor && u.idComum) this.igrejasPorSetor[u.idSetor] = u.idComum;
        // A origem permanece a atual; comuns extras anteriores continuam opcionais.
        this.restaurarGestor = true;
        if (this.vinculos.some(id => id !== u.idSetor && !this.igrejasPorSetor[id])) return;
      }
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
  editarVinculos(u: Usuarios, setores: Setor[]): void {
    this.cancelarAcao();
    this.restaurarGestor = false;
    this.selecionado = u;
    this.igrejasPorSetor = { ...u.igrejasPorSetor };
    if (u.idSetor && u.idComum) this.igrejasPorSetor[u.idSetor] = u.idComum;
    this.vinculos = [...new Set([...(u.idSetores ?? []), ...(u.idSetor ? [u.idSetor] : [])])];
    this.setoresVinculo = setores;
    this.gruposVinculo = this.agruparSetores(setores);
    this.buscaVinculo = '';
    const salvas = cidadesGabaritosDoUsuario(u);
    this.cidadesMunicipais = salvas.filter(c => {
      const ids = this.idsDaCidade(c);
      return ids.length > 0 && (Array.isArray(u.cidadesGabaritos) ||
        (ids.every(id => this.vinculos.includes(id)) && ids.length === this.vinculos.length));
    });
    this.vinculos = [...new Set([...this.vinculos, ...this.cidadesMunicipais.flatMap(c => this.idsDaCidade(c))])];
    this.municipioPendente = salvas.length !== this.cidadesMunicipais.length;
    this.cidadesAbertas = this.gruposVinculo.filter(g => salvas.includes(g.cidade) || this.quantidadeCidade(g.cidade) > 0).map(g => g.cidade);
    if (!this.cidadesAbertas.length && this.gruposVinculo.length) this.cidadesAbertas = [this.gruposVinculo[0].cidade];
    this.mensagem = '';
  }
  alternar(id: string, marcado: boolean): void {
    if (this.ocupado || this.restaurarGestor || !id || id === this.selecionado?.idSetor || this.cidadesMunicipais.some(c => this.idsDaCidade(c).includes(id))) return;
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
    const anteriores = new Set([...(u.idSetores ?? []), ...(u.idSetor ? [u.idSetor] : []), ...(Array.isArray(u.cidadesGabaritos) ? u.cidadesGabaritos.flatMap(c => this.idsDaCidade(c)) : [])]);
    return this.municipioPendente || JSON.stringify(cidadesGabaritosDoUsuario(u)) !== JSON.stringify([...this.cidadesMunicipais].sort()) || anteriores.size !== this.vinculos.length || this.vinculos.some(id => !anteriores.has(id) || (this.perfilLocal && this.igrejasPorSetor[id] !== (u.igrejasPorSetor?.[id] || (id === u.idSetor ? u.idComum : undefined))));
  }
  async salvarVinculos(): Promise<void> {
    if (!this.escritaLiberada || this.ocupado || this.restaurarGestor || !this.vinculosAlterados || !this.vinculosValidos) return;
    const original = this.selecionado;
    const uid = original?.uid;
    if (!uid || !original) return;
    const ids = [...this.vinculos];
    const igrejas = { ...this.igrejasPorSetor };
    const cidades = [...this.cidadesMunicipais].sort();
    const mensagem = `Confirmar ${cidades.length} cidade(s) integral(is) e ${this.quantidadeIndividuais} setor(es) individual(is), total de ${ids.length} setores?`;
    if (!(await this.alert.confirmar(mensagem)) || this.selecionado?.uid !== uid) return;
    await this.executar(async () => {
      if (cidades.length) await this.abrangencia.sincronizarCidades();
      await this.gestao.definirSetores(uid, ids, igrejas, cidades, original);
    });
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
