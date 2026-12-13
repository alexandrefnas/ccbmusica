import { projetarExameCalculado, obterConfiguracoesExame } from '../../services/exame-resultado';
import { CommonModule } from '@angular/common';
import { Component, DestroyRef, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { combineLatest, switchMap, of, map, catchError } from 'rxjs';
import { Firestore, collection, collectionData, query, where } from '@angular/fire/firestore';
import { ContextoSetorService } from '../../services/contexto-setor.service';
import { GestaoGlobalService } from '../../services/gestao-global.service';
import { AuthService } from '../../services/auth.service';
import { Candidatos, Exames, GrupoExames, Igrejas, Setor, FirestoreService } from '../../services/firestore.service';
import { exameEstaAusente } from '../../services/exame-ausencia';
import { listaPeriodo, listaPeriodoPratico } from '../../services/select.service';
import { recuperarConsultaTemporaria } from '../../services/firestore-retry';

type Linha = { nome: string; total: number; aprovado: number; reprovado: number; ausente: number; agendado: number; andamento: number; recuperacao: number; cancelado: number; outros: number };
@Component({selector: 'app-dashboard', standalone: true, imports: [CommonModule], templateUrl: './dashboard.component.html', styleUrl: './dashboard.component.css'})
export class DashboardComponent implements OnInit {
  private destroyRef = inject(DestroyRef);
  private db = inject(Firestore);
  private contexto = inject(ContextoSetorService);
  private gestao = inject(GestaoGlobalService);
  tituloContexto = '';
  podeSelecionar = false;
  setorAtivo: string | null = null;
  selecionarSetor(): void { void this.router.navigate(['/selecionar-setor']); }
  sairSetor(): void { this.contexto.sair(); }
  private consultar<T>(colecao: string, ids: string[]) {
    // Indicadores: as regras de exames permitem leitura com CRUD de Alunos ou Exames.
    // Isso nao libera o modulo Exames nem suas operacoes.
    if (!ids.length || (colecao === 'exames' && !this.auth.temPermissao('exames', 'read') && !this.auth.temPermissao('candidatos', 'read')) ||
        (colecao === 'candidatos' && !this.auth.temPermissao('candidatos', 'read'))) return of([] as T[]);
    return combineLatest(ids.map(id => {
      const ref = collection(this.db, colecao);
      const local = this.contexto.restritoComum && ['candidatos', 'exames'].includes(colecao);
      const comum = this.contexto.igrejaDoSetor(id);
      if (local && !comum) return of([] as T[]);
      const q = local ? query(ref, where('idSetor', '==', id), where('idComum', '==', comum)) : query(ref, where('idSetor', '==', id));
      return (collectionData(q, { idField: 'id' }) as unknown as import('rxjs').Observable<T[]>).pipe(recuperarConsultaTemporaria());
    })).pipe(map(listas => listas.flat()));
  }
  private consultarAuxiliar<T>(colecao: string, ids: string[]) {
    return this.consultar<T>(colecao, ids).pipe(catchError(erro => {
      // Os totais cadastrais da visao global dependem destas consultas.
      if (this.visaoGlobal) throw erro;
      console.error('Dashboard: consulta auxiliar indisponivel', colecao, erro);
      this.avisoAuxiliar = true;
      return of([] as T[]);
    }));
  }
  avisoAuxiliar = false;
  visaoGlobal = false;
  porCidade = false;
  private setoresPainel: Setor[] = [];
  private examesAtuais: Exames[] = [];
  private examesHistoricos: Exames[] = [];
  linhasSetores: (Linha & { cidade: string; alunos: number; igrejas: number; setores: number })[] = [];
  linhasCidades: (Linha & { cidade: string; alunos: number; igrejas: number; setores: number })[] = [];
  readonly coresCidades = ['#2463a7','#24966c','#e6a43b','#9563ce','#4c9cae','#df6464'];
  get totalAlunos(): number { return this.alunos.length; }
  get totalIgrejas(): number { return this.igrejas.length; }
  get totalInstrumentos(): number { return new Set(this.alunos.map(a => a.idInstrumento).filter(Boolean)).size; }
  get fundoCidades(): string {
    if (!this.totalAlunos) return '#e2e8f0';
    let inicio = 0;
    const fatias = this.linhasCidades.map((c,i) => {
      const fim = inicio + this.percentual(c.alunos,this.totalAlunos);
      const fatia = `${this.coresCidades[i % this.coresCidades.length]} ${inicio}% ${fim}%`;
      inicio = fim;
      return fatia;
    });
    return fatias.length ? `conic-gradient(${fatias.join(',')})` : '#e2e8f0';
  }
  atualizarMacro(): void {
    if (!this.visaoGlobal) return;
    const exames = this.verHistorico ? this.examesHistoricos : this.examesAtuais;
    const alunoSetor = new Map(this.alunos.map(a => [a.id,a.idSetor]));
    const cidade = (s: Setor) => [s.nomeCidade?.trim(),s.estado?.trim()].filter(Boolean).join(' - ') || 'Cidade não informada';
    const linha = (nome: string, local: string, ids: string[]) => {
      const conjunto = new Set(ids);
      return { ...this.resumo(nome, exames.filter(e => conjunto.has(e.idSetor || alunoSetor.get(e.idAluno) || ''))), cidade: local, alunos: this.alunos.filter(a => conjunto.has(a.idSetor)).length, igrejas: this.igrejas.filter(i => conjunto.has(i.idSetor)).length, setores: ids.length };
    };
    this.linhasSetores = this.setoresPainel.filter(s => !!s.id).map(s => linha(s.nomeSetor,cidade(s),[s.id!])).sort((a,b) => a.cidade.localeCompare(b.cidade,'pt-BR') || a.nome.localeCompare(b.nome,'pt-BR'));
    const cidades = [...new Set(this.setoresPainel.map(cidade))].sort((a,b) => a.localeCompare(b,'pt-BR'));
    this.linhasCidades = cidades.map(c => linha(c,c,this.setoresPainel.filter(s => cidade(s) === c && !!s.id).map(s => s.id!)));
  }
  verHistorico = false;
  carregando = true;
  erro = false;
  permitido = false;
  pendentes = 0;
  atual = this.resumo('Exames atuais', []);
  historico = this.resumo('Histórico', []);
  grupos: Linha[] = [];
  gruposHistoricos: Linha[] = [];
  tipos: Linha[] = [];
  tiposHistoricos: Linha[] = [];
  igrejasAtuais: Linha[] = [];
  igrejasHistoricas: Linha[] = [];
  anos: string[] = [];
  ano = String(new Date().getFullYear());
  private examesFechados: Exames[] = [];
  private mapaGrupos = new Map<string, GrupoExames>();
  private alunos: Candidatos[] = [];
  private igrejas: Igrejas[] = [];
  constructor(private firestore: FirestoreService, private auth: AuthService, private router: Router) {}
  ngOnInit(): void {
    combineLatest([this.auth.getUsuarioAtualObservable(), this.gestao.acesso$, this.contexto.setorAtivo$, this.firestore.getSetor()]).pipe(switchMap(([usuario, acesso, setor, setores]) => {
      this.erro = false;
      this.avisoAuxiliar = false;
      this.setorAtivo = setor;
      this.visaoGlobal = acesso.global && !setor;
      this.setoresPainel = setores.filter(s => !!s.id && this.contexto.podeEntrar(s.id) && (!setor || s.id === setor));
      this.podeSelecionar = !!usuario && (acesso.global || this.contexto.podeSelecionar);
      this.tituloContexto = setor ? (setores.find(s => s.id === setor)?.nomeSetor || 'Setor ativo') : acesso.global ? 'Gestao global' : 'Setores autorizados';
      this.permitido = !!usuario && (this.auth.temPermissao('exames', 'read') || this.auth.temPermissao('candidatos', 'read'));
      this.carregando = this.permitido;
      if (!this.permitido || !usuario) return of(null);
      const ids = [...new Set(setores.map(s => s.id).filter((id): id is string => !!id && this.contexto.podeEntrar(id) && (!setor || id === setor)))];
      if (!setor && !this.podeSelecionar) return of(null);
      return combineLatest([
        this.consultar<Exames>('exames', ids),
        this.consultarAuxiliar<Candidatos>('candidatos', ids),
        this.consultarAuxiliar<Igrejas>('igrejas', ids),
        this.consultar<GrupoExames>('grupoExames', ids)
      ]).pipe(catchError(() => { this.erro = true; return of(null); }));
    }), takeUntilDestroyed(this.destroyRef)).subscribe({next: dados => {
      this.carregando = false;
      if (!dados) {
        this.examesAtuais = []; this.examesHistoricos = []; this.linhasSetores = []; this.linhasCidades = []; this.alunos = []; this.igrejas = []; this.mapaGrupos.clear(); this.examesFechados = [];
        this.pendentes = 0; this.atual = this.resumo('Exames atuais', []);
        this.grupos = []; this.tipos = []; this.igrejasAtuais = []; this.anos = [];
        this.filtrarAno(this.ano); return;
      }
      const [exames, alunos, igrejas, grupos] = dados;
      this.alunos = alunos;
      this.igrejas = igrejas;
      // O exame ja foi consultado no setor/comum autorizado. O cadastro
      // do aluno serve para identificacao, nao para decidir se a nota existe.
      const permitidos = exames;
      this.mapaGrupos = new Map(grupos.filter(g => !!g.id).map(g => [g.id!, g]));
      const atuais = permitidos.filter(e => e.status !== 'solicitado' && !!e.idGrupoExame && this.mapaGrupos.has(e.idGrupoExame) && this.mapaGrupos.get(e.idGrupoExame)?.concluido !== true);
      this.pendentes = permitidos.filter(e => e.status === 'solicitado').length;
      this.examesFechados = permitidos.filter(e => e.status !== 'solicitado' && !!e.idGrupoExame && this.mapaGrupos.get(e.idGrupoExame)?.concluido === true);
      this.examesAtuais = atuais;
      this.atual = this.resumo('Exames atuais', atuais);
      this.grupos = this.porGrupo(atuais);
      this.tipos = this.porTipo(atuais);
      this.igrejasAtuais = this.porIgreja(atuais);
      this.anos = [...new Set([String(new Date().getFullYear()), ...this.examesFechados.map(e => this.anoGrupo(e))])].sort().reverse();
      this.filtrarAno(this.ano);
    }, error: () => { this.carregando = false; this.erro = true; }});
  }
  get liberaAcessoExames(): boolean { return !!this.setorAtivo && this.auth.temPermissao('exames', 'read'); }
  abrirExames(): void { if (this.liberaAcessoExames) this.router.navigate(['/exames']); }
  private anoGrupo(e: Exames): string {
    const g = this.mapaGrupos.get(e.idGrupoExame || '');
    return `${g?.grupoExame || ''} ${g?.descricao || ''}`.match(/\b(?:19|20)\d{2}\b/)?.[0] || g?.criadoEm?.match(/^\d{4}/)?.[0] || 'Sem ano';
  }
  filtrarAno(ano: string): void {
    this.ano = ano;
    const lista = this.examesFechados.filter(e => ano === 'todos' || this.anoGrupo(e) === ano);
    this.historico = this.resumo('Histórico', lista);
    this.gruposHistoricos = this.porGrupo(lista);
    this.tiposHistoricos = this.porTipo(lista);
    this.igrejasHistoricas = this.porIgreja(lista);
    this.examesHistoricos = lista;
    this.atualizarMacro();
  }
  get recuperacoes() {
    const exames = this.verHistorico ? this.examesHistoricos : this.examesAtuais;
    const nomes = new Map(this.alunos.map(a => [a.id, a.nomeAluno]));
    return exames.filter(e => this.statusEfetivo(e) === 'recuperacao').map(e => {
      const grupo = this.mapaGrupos.get(e.idGrupoExame || '');
      const calculado = projetarExameCalculado(e, grupo);

      const avaliacao = obterConfiguracoesExame(e, grupo)
        .find(a => a.ordem === calculado?.etapaAtual);
      const data = typeof avaliacao?.dataRecuperacao === 'string' ? avaliacao.dataRecuperacao.match(/^(\d{4})-(\d{2})-(\d{2})/) : null;
      return {
        aluno: nomes.get(e.idAluno) || 'Aluno não identificado',
        categoria: (e.tipoExame === '001' ? listaPeriodo : listaPeriodoPratico).find(p => p.value === e.categoriaExame)?.label || e.categoriaExame,
        etapa: avaliacao?.nome || `Etapa ${calculado?.etapaAtual ?? 0}`,
        data: data ? `${data[3]}/${data[2]}/${data[1]}` : 'A definir',
      };
    }).sort((a, b) => a.aluno.localeCompare(b.aluno, 'pt-BR'));
  }
  private statusEfetivo(e: Exames): string {
    const grupo = this.mapaGrupos.get(e.idGrupoExame || '');

    const calculado = projetarExameCalculado(e, grupo);

    if (!calculado) return 'indeterminado';

    return exameEstaAusente(calculado, grupo)
      ? 'ausente'
      : calculado.status;
  }
  fundoResultados(r: Linha): string {
    if (!r.total) return '#e2e8f0';
    const partes: [string, number][] = [
      ['#24966c', r.aprovado], ['#df6464', r.reprovado], ['#94a3b8', r.ausente],
      ['#60a5fa', r.agendado + r.andamento], ['#a78bfa', r.recuperacao], ['#e2e8f0', r.cancelado + r.outros],
    ];
    let acumulado = 0;
    const fatias = partes.filter(([, n]) => n > 0).map(([cor, n]) => {
      const inicio = this.percentual(acumulado, r.total);
      acumulado += n;
      return `${cor} ${inicio}% ${this.percentual(acumulado, r.total)}%`;
    });
    return fatias.length === 1 ? partes.find(([, n]) => n > 0)![0] : `conic-gradient(${fatias.join(', ')})`;
  }
  private resumo(nome: string, exames: Exames[]): Linha {
    const r: Linha = {nome, total: exames.length, aprovado: 0, reprovado: 0, ausente: 0, agendado: 0, andamento: 0, recuperacao: 0, cancelado: 0, outros: 0};
    for (const e of exames) {
      const status = this.statusEfetivo(e);
      switch (status) {
        case 'aprovado': case 'reprovado': case 'ausente': case 'agendado': case 'recuperacao': case 'cancelado': r[status]++; break;
        case 'emAndamento': r.andamento++; break;
        default: r.outros++;
      }
    }
    return r;
  }
  private agrupar(exames: Exames[], chave: (e: Exames) => string, nome: (id: string) => string): Linha[] {
    const mapa = new Map<string, Exames[]>();
    for (const e of exames) { const id = chave(e); const lista = mapa.get(id) || []; lista.push(e); mapa.set(id, lista); }
    return Array.from(mapa, ([id, lista]) => this.resumo(nome(id), lista)).sort((a,b) => a.nome.localeCompare(b.nome));
  }
  private porGrupo(exames: Exames[]): Linha[] { return this.agrupar(exames, e => e.idGrupoExame || '', id => { const g = this.mapaGrupos.get(id); return `${g?.grupoExame || ''} ${g?.descricao || ''}`.trim(); }); }
  private porTipo(exames: Exames[]): Linha[] { return this.agrupar(exames, e => `${e.tipoExame}|${e.categoriaExame}`, id => { const [tipo, categoria] = id.split('|'); const msa = tipo === '001'; return `${msa ? 'MSA' : tipo === '002' ? 'Instrumento' : tipo} · ${(msa ? listaPeriodo : listaPeriodoPratico).find(p => p.value === categoria)?.label || categoria}`; }); }
  private porIgreja(exames: Exames[]): Linha[] { const alunos = new Map(this.alunos.map(a => [a.id, a.idComum])); const igrejas = new Map(this.igrejas.map(i => [i.id, i.nomeCongregacao])); return this.agrupar(exames, e => e.idComum || alunos.get(e.idAluno) || '', id => igrejas.get(id) || 'Igreja não identificada'); }
  percentual(n: number, total: number): number { return total ? n / total * 100 : 0; }
}
