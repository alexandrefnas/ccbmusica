import { CommonModule } from '@angular/common';
import { Component, DestroyRef, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Firestore, doc, getDocFromServer, collection, query, where, getDocsFromServer } from '@angular/fire/firestore';
import { combineLatest, map, distinctUntilChanged } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AuthService } from '../../services/auth.service';
import { ContextoSetorService } from '../../services/contexto-setor.service';
import { GestaoGlobalService } from '../../services/gestao-global.service';
import { listaPeriodo } from '../../services/select.service';
import type { Exames, Candidatos, Igrejas, GrupoExames } from '../../services/firestore.service';
import { questoesRegistradas, type RegistroCorrecaoGabarito } from '../../component/leitor-gabarito/gabarito-oficial';

interface Tentativa extends RegistroCorrecaoGabarito {
  id: string; idExame: string; idAluno: string; idSetor: string; idComum: string;
  idGrupoExame: string; dataLancamento: string; categoriaExame: string;
}
interface OpcaoFiltro { id: string; nome: string; }
interface QuestaoEstatistica { questao: number; correta: string; acertos: number; erros: number; brancos: number; multiplas: number; alternativas: Record<string, number>; }
export function resumirQuestoes(provas: readonly (RegistroCorrecaoGabarito & { categoriaExame: string })[]): QuestaoEstatistica[] {
  if (!provas.length) return [];
  const primeira = provas[0];
  if (!listaPeriodo.some(p => p.value === primeira.categoriaExame) || provas.some(p => p.categoriaExame !== primeira.categoriaExame))
    throw new Error('Categorias de exame diferentes ou não identificadas.');
  const linhas = primeira.respostasCorretas.map((correta,i) => ({questao:i+1, correta, acertos:0, erros:0, brancos:0, multiplas:0, alternativas:{A:0,B:0,C:0,D:0}} as QuestaoEstatistica));
  for (const prova of provas) {
    if (prova.idGabarito !== primeira.idGabarito || prova.respostasCorretas.join('') !== primeira.respostasCorretas.join('')) throw new Error('Respostas de gabaritos diferentes.');
    for (const q of questoesRegistradas(prova)) {
      const l = linhas[q.questao-1];
      if (q.status === 'acerto') l.acertos++;
      else if (q.status === 'erro') l.erros++;
      else if (q.status === 'em-branco') l.brancos++;
      else if (q.status === 'multipla') l.multiplas++;
      if (q.resposta) l.alternativas[q.resposta]++;
    }
  }
  return linhas;
}
@Component({
  selector: 'tcx-relatorio-gabaritos', standalone: true, imports: [CommonModule, FormsModule],
  template: `
  <div class="container__tela">
    <div id="tela__barra-menu"><div id="barra-titulo__container"><h2>DESEMPENHO POR GABARITO</h2></div>
      <button class="acao" type="button" (click)="carregar()" [disabled]="carregando || !permitido">Atualizar</button></div>
    <div id="tela__container-tabela">
    <div class="painel" *ngIf="permitido; else semAcesso">
      <p class="muted">Setor ativo · consulte somente as provas com respostas registradas e notas válidas.</p>
      <div class="abas"><button type="button" [class.ativa]="modo==='gabarito'" (click)="modo='gabarito'; alterarCategoria()">Estatística por gabarito</button><button type="button" [class.ativa]="modo==='aluno'" (click)="modo='aluno'">Histórico por aluno</button></div>
      <p *ngIf="carregando">Consultando respostas autorizadas...</p>
      <p role="alert" *ngIf="erro">{{erro}}</p>
      <ng-container *ngIf="!carregando && !erro">
        <div class="filtros">
          <label>Categoria do exame<select [ngModel]="categoria" (ngModelChange)="selecionarCategoria($event)"><option value="">{{modo==='gabarito'?'Selecione':'Todas'}}</option><option *ngFor="let p of periodos; trackBy: identificarPeriodo" [value]="p.value">{{p.label}}</option></select></label>
          <label>Gabarito<select [ngModel]="gabarito" (ngModelChange)="selecionarGabarito($event)" [disabled]="modo==='gabarito' && !categoria"><option value="">{{modo==='gabarito'?'Selecione':'Todos'}}</option><option *ngFor="let g of gabaritos; trackBy: identificarOpcao" [value]="g.id">{{g.nome}} ({{g.id.slice(0,8)}})</option></select></label>
          <label>Grupo de avaliações<select [(ngModel)]="grupo"><option value="">Todos</option><option *ngFor="let g of grupos; trackBy: identificarOpcao" [value]="g.id">{{g.nome}}</option></select></label>
          <label>Comum<select [(ngModel)]="comum"><option value="">Todas autorizadas</option><option *ngFor="let c of comuns; trackBy: identificarOpcao" [value]="c.id">{{c.nome}}</option></select></label>
          <label>De<input type="date" [(ngModel)]="inicio"></label><label>Até<input type="date" [(ngModel)]="fim"></label>
          <label>Tentativa<select [(ngModel)]="tentativa"><option value="">Todas</option><option value="normal">Normal</option><option value="recuperacao">Recuperação</option></select></label>
          <label *ngIf="modo==='aluno'">Aluno<select [(ngModel)]="aluno"><option value="">Selecione</option><option *ngFor="let a of alunos; trackBy: identificarOpcao" [value]="a.id">{{a.nome}}</option></select></label>
          <label *ngIf="modo==='gabarito'">Ordem<select [(ngModel)]="ordem"><option value="erros">Mais erradas</option><option value="naoAcertos">Mais não acertadas</option><option value="questao">Questão</option></select></label>
        </div>
        <small *ngIf="inicio && fim && inicio > fim" role="alert">Período inválido.</small>
        <p *ngIf="modo==='gabarito' && !categoria && registros.length">Selecione a categoria do exame para consultar as estatísticas por questão.</p>
        <p *ngIf="modo==='gabarito' && categoria && !gabaritos.length && registros.length">Nenhuma resposta registrada para {{nomeCategoria(categoria)}}.</p>
        <p *ngIf="modo==='gabarito' && categoria && gabaritos.length && !gabarito">Selecione o gabarito utilizado nesta categoria.</p>
        <small *ngIf="modo==='gabarito' && semCategoria">{{semCategoria}} tentativa(s) sem categoria identificada: disponíveis no histórico, não incluídas nas estatísticas.</small>
        <ng-container *ngIf="modo==='gabarito' && categoria && gabarito">
          <ng-container *ngIf="estatistica as e">
            <div class="resumo"><div>Provas <b>{{e.provas}}</b></div><div>Acertos <b class="verde">{{e.acertos | number:'1.0-1'}}%</b></div><div>Erros <b class="vermelho">{{e.erros | number:'1.0-1'}}%</b></div><div>Não acertos <b class="vermelho">{{(e.provas ? 100-e.acertos : 0) | number:'1.0-1'}}%</b></div><div>Mais difícil <b>{{e.linhas[0] && e.provas ? 'Q'+e.pior : '—'}}</b></div></div>
            <div class="rolagem" *ngIf="e.provas; else vazio"><table><thead><tr><th>Questão</th><th>Correta</th><th>Acertos</th><th>Erros</th><th>Em branco</th><th>Múltiplas</th><th>Não acertos</th></tr></thead><tbody><tr *ngFor="let l of e.linhas" (click)="questao=l.questao"><td><button class="link" type="button" (click)="questao=l.questao">{{l.questao}}</button></td><td>{{l.correta}}</td><td class="verde">{{l.acertos}} ({{percentual(l.acertos,e.provas) | number:'1.0-1'}}%)</td><td class="vermelho">{{l.erros}} ({{percentual(l.erros,e.provas) | number:'1.0-1'}}%)</td><td>{{l.brancos}}</td><td>{{l.multiplas}}</td><td><div class="barra" [title]="percentual(e.provas-l.acertos,e.provas)+'%'" ><span [style.width.%]="percentual(l.acertos,e.provas)"></span></div>{{percentual(e.provas-l.acertos,e.provas) | number:'1.0-1'}}%</td></tr></tbody></table></div>
            <ng-container *ngIf="e.provas && questao"><ng-container *ngIf="detalhe(e.linhas) as d"><h3>Questão {{d.questao}} — alternativa correta {{d.correta}}</h3><div class="alternativas"><span *ngFor="let a of alternativas" [class.verde]="a===d.correta">{{a}}: <b>{{d.alternativas[a]}}</b></span><span>Em branco: <b>{{d.brancos}}</b></span><span>Múltiplas: <b>{{d.multiplas}}</b></span></div></ng-container></ng-container>
          </ng-container>
        </ng-container>
        <ng-container *ngIf="modo==='aluno' && aluno">
          <ng-container *ngIf="historico.length; else vazio">
            <details *ngFor="let p of historico"><summary>{{p.nomeGabarito}} · {{nomeCategoria(p.categoriaExame)}} · {{p.dataLancamento | date:'dd/MM/yyyy':'UTC'}} · {{p.tentativa==='normal'?'Normal':'Recuperação'}} · Nota {{p.nota}}/{{p.notaMaxima}}</summary>
              <div class="rolagem"><table><thead><tr><th>Questão</th><th>Correta</th><th>Resposta</th><th>Resultado</th></tr></thead><tbody><tr *ngFor="let q of questoes(p)"><td>{{q.questao}}</td><td>{{q.esperada}}</td><td>{{q.resposta || '—'}}</td><td [class.verde]="q.status==='acerto'" [class.vermelho]="q.status!=='acerto'">{{status(q.status)}}</td></tr></tbody></table></div>
            </details>
          </ng-container>
        </ng-container>
        <p *ngIf="!registros.length && !gabarito && !aluno">Nenhuma resposta registrada neste setor.</p>
      </ng-container>
    </div>
    <ng-template #vazio><p>Nenhuma tentativa registrada atende aos filtros selecionados.</p></ng-template><ng-template #semAcesso><p>Selecione um setor autorizado e confira as permissões de leitura de Exames e Desempenho por gabarito.</p></ng-template>
    </div>
  </div>`,
  styles:[`
    
    :host { display:flex; width:100%; height:100%; min-height:0; min-width:0; box-sizing:border-box; }
    .container__tela { display:flex; flex-direction:column; padding:0 40px 15px; width:100%; height:100%; min-height:0; min-width:0; overflow:hidden; box-sizing:border-box; }
    #tela__barra-menu { display:flex; align-items:center; justify-content:space-between; flex-shrink:0; gap:8px; width:100%; margin-top:20px; padding:8px 0; box-sizing:border-box; border-bottom:2px solid #ccc; box-shadow:inset 0 -1px 0 #dcdcdc,inset 0 -2px 0 #999; }
    #barra-titulo__container { display:flex; align-items:center; min-width:0; }
    #barra-titulo__container h2 { margin:0; font-weight:normal; color:grey; }
    #tela__container-tabela { width:100%; flex:1; min-height:0; min-width:0; margin:10px 0; overflow:auto; border:1px solid #ccc; padding:10px; box-sizing:border-box; }
    @media(max-width:768px) { .container__tela { padding:0 15px 15px; } }
    .painel{padding:12px 16px;max-width:1200px;margin:auto}.muted{font-size:12px;margin:4px 0 10px}.filtros{display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:8px;margin:12px 0}.filtros label{font-size:12px;display:flex;flex-direction:column;gap:3px}.filtros select,.filtros input{min-width:0;width:100%;height:32px;border:1px solid #b3c0ce;border-radius:4px;background:var(--cor-input-fundo,#fff);color:var(--cor-texto,#25384a);padding:3px 6px}.abas{display:flex;gap:5px;flex-wrap:wrap}.abas button,.acao{padding:7px 10px;border:1px solid #728ba5;border-radius:4px;background:var(--cor-input-fundo,#fff);color:var(--cor-texto,#25384a);cursor:pointer}.abas button.ativa{background:#24548e;color:#fff}.resumo{display:grid;grid-template-columns:repeat(auto-fit,minmax(125px,1fr));gap:6px;margin:12px 0}.resumo div{border:1px solid #a9b6c5;padding:7px;border-radius:4px;font-size:12px}.resumo b{display:block;font-size:20px}.rolagem{overflow:auto}table{width:100%;border-collapse:collapse;font-size:13px}th,td{text-align:center;padding:5px 8px;border-bottom:1px solid #d3dce5;white-space:nowrap}th{font-size:12px}.verde{color:#19834b}.vermelho{color:#c23b3b}.barra{height:5px;background:#cf5353;min-width:70px;border-radius:3px;overflow:hidden}.barra span{display:block;height:100%;background:#299659}.link{border:0;background:transparent;text-decoration:underline;color:inherit;cursor:pointer}details{border:1px solid #b9c4d0;border-radius:5px;margin:5px 0;padding:7px}summary{font-size:13px;font-weight:600;cursor:pointer}.alternativas{display:flex;gap:12px;flex-wrap:wrap;font-size:13px}h3{font-size:14px;margin:12px 0 6px}@media(max-width:600px){.painel{padding:8px}.filtros{grid-template-columns:repeat(2,minmax(0,1fr))}th,td{padding:5px}}
  `]
})
export class RelatorioGabaritosComponent {
  private db=inject(Firestore); private auth=inject(AuthService); private contexto=inject(ContextoSetorService); private gestao=inject(GestaoGlobalService); private destroy=inject(DestroyRef);
  private ciclo=0; permitido=false; carregando=false; erro=''; registros:Tentativa[]=[];
  private escopoAnterior='';
  gabaritos: OpcaoFiltro[]=[]; grupos: OpcaoFiltro[]=[]; comuns: OpcaoFiltro[]=[]; alunos: OpcaoFiltro[]=[];
  identificarOpcao(_indice:number, item:OpcaoFiltro):string { return item.id; }
  identificarPeriodo(_indice:number, item:{value:string}):string { return item.value; }
  private nomesAlunos:Record<string,string>={}; private nomesComuns:Record<string,string>={}; private nomesGrupos:Record<string,string>={};
  modo:'gabarito'|'aluno'='gabarito'; categoria=''; gabarito=''; grupo=''; comum=''; inicio=''; fim=''; aluno=''; tentativa=''; ordem='erros'; questao=0;
  readonly periodos=listaPeriodo;
  readonly alternativas=['A','B','C','D']; readonly questoes=questoesRegistradas;
  constructor(){
    this.destroy.onDestroy(()=>this.ciclo++);
    combineLatest([this.auth.getUsuarioAtualObservable(),this.gestao.acesso$,this.contexto.setorAtivo$,this.contexto.setores$]).pipe(
      map(()=>{
        const escopo=JSON.stringify([this.auth.usuario?.uid??'',this.contexto.idSetor,this.contexto.restritoComum?this.contexto.idComum:null]);
        return {escopo, permitido:this.autorizado(), leituraAlunos:this.auth.temPermissao('candidatos','read')};
      }),
      distinctUntilChanged((a,b)=>a.escopo===b.escopo && a.permitido===b.permitido && a.leituraAlunos===b.leituraAlunos),
      takeUntilDestroyed(this.destroy)
    ).subscribe(({escopo})=>{
      if(this.escopoAnterior!==escopo){
        this.escopoAnterior=escopo;
        this.categoria=''; this.gabarito=''; this.grupo=''; this.comum=''; this.aluno=''; this.questao=0;
      }
      void this.carregar();
    });
  }
  private autorizado():boolean { const s=this.contexto.idSetor; return !!s && this.contexto.podeEntrar(s) && !!this.auth.usuario && this.auth.temPermissao('relatorioGabaritos','read') && this.auth.temPermissao('exames','read'); }
  async carregar():Promise<void>{
    const ciclo=++this.ciclo; this.registros=[]; this.erro=''; this.carregando=false; this.nomesAlunos={};this.nomesComuns={};this.nomesGrupos={};
    this.gabaritos=[]; this.grupos=[]; this.comuns=[]; this.alunos=[];
    this.permitido=this.autorizado(); if(!this.permitido)return;
    const setor=this.contexto.idSetor!; const comum=this.contexto.restritoComum?this.contexto.idComum:null;
    if(this.contexto.restritoComum&&!comum){this.erro='Comum não autorizada.';return;}
    this.carregando=true;
    const atual=()=>ciclo===this.ciclo && this.autorizado() && this.contexto.idSetor===setor && (!this.contexto.restritoComum || this.contexto.idComum===comum);
    let etapaConsulta='exames';
    try {
      const filtros=[where('idSetor','==',setor)]; if(comum)filtros.push(where('idComum','==',comum));
      const exames=await getDocsFromServer(query(collection(this.db,'exames'),...filtros));
      if(!atual())return;
      const refs=new Map<string,{idExame:string;id:string;categoriaExame:string}>();
      for(const d of exames.docs){const e=d.data() as Exames;if(e.status==='cancelado'||e.tipoExame!=='001')continue;
        for(const etapa of e.etapas??[]){for(const id of [etapa.idCorrecaoGabarito,etapa.idCorrecaoGabaritoRecuperacao])if(id)refs.set(d.id+'/'+id,{idExame:d.id,id,categoriaExame:e.categoriaExame});}}
      etapaConsulta='respostas registradas dos gabaritos';
      const lista=[...refs.values()]; const registros:Tentativa[]=[];
      for(let i=0;i<lista.length;i+=12){
        if(!atual())return;
        const lote=await Promise.all(lista.slice(i,i+12).map(async r=>{const d=await getDocFromServer(doc(this.db,'exames',r.idExame,'correcoesGabarito',r.id));if(!d.exists())throw new Error('Resposta referenciada não encontrada.');const dados=d.data(); const categoria=dados['categoriaExame'] ?? r.categoriaExame; const p={...dados,id:r.id,idExame:r.idExame,categoriaExame:this.periodos.some(x=>x.value===categoria)?categoria:''} as Tentativa;questoesRegistradas(p);return p;}));
        registros.push(...lote);
      }
      if(!atual())return;
      if(!registros.length){this.atualizarOpcoes();return;}
      etapaConsulta='nomes de comuns, grupos e alunos';
      const [igrejas,grupos,alunos]=await Promise.all([
        getDocsFromServer(query(collection(this.db,'igrejas'),where('idSetor','==',setor))),
        getDocsFromServer(query(collection(this.db,'grupoExames'),where('idSetor','==',setor))),
        this.auth.temPermissao('candidatos','read')?getDocsFromServer(query(collection(this.db,'candidatos'),...filtros)):Promise.resolve(null)
      ]);
      if(!atual())return;
      this.nomesComuns=Object.fromEntries(igrejas.docs.map(d=>[d.id,(d.data() as Igrejas).nomeCongregacao]));
      this.nomesGrupos=Object.fromEntries(grupos.docs.map(d=>[d.id,(d.data() as GrupoExames).grupoExame]));
      this.nomesAlunos=Object.fromEntries((alunos?.docs??[]).map(d=>[d.id,(d.data() as Candidatos).nomeAluno]));
      etapaConsulta='integridade das respostas registradas';
      const respostasPorGabarito=new Map<string,string>();
      for(const p of registros){const assinatura=p.respostasCorretas.join('');const anterior=respostasPorGabarito.get(p.idGabarito);if(anterior!==undefined&&anterior!==assinatura)throw new Error('Respostas divergentes para o mesmo gabarito.');respostasPorGabarito.set(p.idGabarito,assinatura);}
      this.registros=registros;
      this.atualizarOpcoes();
    }catch(e){if(atual()){
      console.error('Relatório de gabaritos:',etapaConsulta,e);
      this.erro=this.mensagemErro(etapaConsulta,e);
      this.registros=[]; this.gabaritos=[]; this.grupos=[]; this.comuns=[]; this.alunos=[];
    }}
    finally{if(ciclo===this.ciclo)this.carregando=false;}
  }
  private opcoes(ids:string[],nomes:Record<string,string>){return [...new Set(ids.filter(Boolean))].map(id=>({id,nome:nomes[id]||id})).sort((a,b)=>a.nome.localeCompare(b.nome,'pt-BR'));}
  nomeCategoria(categoria:string){return this.periodos.find(p=>p.value===categoria)?.label??'Categoria não identificada';}
  get semCategoria(){return this.registros.filter(p=>!p.categoriaExame).length;}
  private mensagemErro(etapa:string,erro:unknown):string {
    const codigo=String((erro as {code?:string}|null)?.code??'').replace(/^firestore\//,'');
    if(codigo==='permission-denied' || codigo==='unauthenticated')return `Acesso negado ao consultar ${etapa}. Confira as permissões e as regras do Firestore.`;
    if(['unavailable','deadline-exceeded','aborted','resource-exhausted'].includes(codigo))return `Falha temporária ao consultar ${etapa}. Confira a conexão e clique em Atualizar.`;
    if(erro instanceof Error && ['Resposta referenciada não encontrada.','Respostas divergentes para o mesmo gabarito.','Registro de respostas incompleto.'].includes(erro.message))return `${erro.message} O relatório não foi gerado para evitar estatísticas incompletas.`;
    return `Não foi possível consultar ${etapa}. Clique em Atualizar; se persistir, confira o console.`;
  }
  selecionarCategoria(categoria:string):void {
    this.categoria=this.periodos.some(p=>p.value===categoria)?categoria:'';
    this.alterarCategoria();
  }
  selecionarGabarito(id:string):void {
    this.gabarito=this.gabaritos.some(g=>g.id===id)?id:'';
    this.questao=0;
  }
  alterarCategoria():void {
    this.questao=0;
    const provas=this.registros.filter(p=>!this.categoria||p.categoriaExame===this.categoria);
    this.gabaritos=this.opcoes(provas.map(p=>p.idGabarito),Object.fromEntries(provas.map(p=>[p.idGabarito,p.nomeGabarito])));
    if(!this.gabaritos.some(g=>g.id===this.gabarito))this.gabarito='';
    if(this.modo==='gabarito' && this.categoria && !this.gabarito)this.gabarito=this.gabaritos[0]?.id??'';
  }
  private atualizarOpcoes():void {
    this.grupos=this.opcoes(this.registros.map(p=>p.idGrupoExame),this.nomesGrupos);
    this.comuns=this.opcoes(this.registros.map(p=>p.idComum),this.nomesComuns);
    this.alunos=this.opcoes(this.registros.map(p=>p.idAluno),this.nomesAlunos);
    this.alterarCategoria();
    if(!this.alunos.some(a=>a.id===this.aluno))this.aluno='';
    if(!this.grupos.some(g=>g.id===this.grupo))this.grupo='';
    if(!this.comuns.some(c=>c.id===this.comum))this.comum='';
  }
  get filtrados(){return this.registros.filter(p=>(!this.categoria||p.categoriaExame===this.categoria)&&(!this.gabarito||p.idGabarito===this.gabarito)&&(!this.grupo||p.idGrupoExame===this.grupo)&&(!this.comum||p.idComum===this.comum)&&(!this.inicio||p.dataLancamento>=this.inicio)&&(!this.fim||p.dataLancamento<=this.fim)&&(!this.tentativa||p.tentativa===this.tentativa));}
  get historico(){return this.aluno?this.filtrados.filter(p=>p.idAluno===this.aluno).sort((a,b)=>b.dataLancamento.localeCompare(a.dataLancamento)):[];}
  get estatistica(){const provas=this.gabarito&&this.periodos.some(p=>p.value===this.categoria)?this.filtrados:[];const linhas=resumirQuestoes(provas);const mais=[...linhas].sort((a,b)=>b.erros-a.erros||a.questao-b.questao);const nao=[...linhas].sort((a,b)=>a.acertos-b.acertos||a.questao-b.questao);const total=provas.length*linhas.length;return {provas:provas.length,acertos:this.percentual(linhas.reduce((t,l)=>t+l.acertos,0),total),erros:this.percentual(linhas.reduce((t,l)=>t+l.erros,0),total),pior:nao[0]?.questao,linhas:this.ordem==='erros'?mais:this.ordem==='naoAcertos'?nao:linhas};}
  detalhe(linhas:QuestaoEstatistica[]){return linhas.find(l=>l.questao===this.questao);}
  percentual(n:number,total:number){return total?100*n/total:0;}
  status(s:string){return ({acerto:'Correta',erro:'Errada','em-branco':'Em branco',multipla:'Múltipla'} as Record<string,string>)[s]??s;}
}
