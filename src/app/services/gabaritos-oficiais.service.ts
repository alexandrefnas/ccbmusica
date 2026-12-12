import { Injectable, inject } from '@angular/core';
import { Auth } from '@angular/fire/auth';
import { Firestore, collection, doc, getDocFromServer, getDocsFromServer, query, where, runTransaction, serverTimestamp, type QueryConstraint } from '@angular/fire/firestore';
import { validarGabaritoOficial, type GabaritoOficial } from '../component/leitor-gabarito/gabarito-oficial';
import { AuthService, type PermissoesCRUD } from './auth.service';
import { AbrangenciaGabaritosService, type AbrangenciasGabaritos } from './abrangencia-gabaritos.service';

@Injectable({ providedIn: 'root' })
export class GabaritosOficiaisService {
  private readonly db = inject(Firestore);
  private readonly auth = inject(Auth);
  private readonly acesso = inject(AuthService);
  private readonly escopos = inject(AbrangenciaGabaritosService);
  private readonly colecao = collection(this.db, 'gabaritosOficiais');
  private exigir(acao: keyof PermissoesCRUD): void {
    if (!this.acesso.temPermissao('gabaritos', acao)) throw new Error('Permissão de gabaritos não concedida.');
  }
  private async consultar(dados: AbrangenciasGabaritos, correcao: boolean): Promise<GabaritoOficial[]> {
    this.exigir('read');
    const setor = this.escopos.setorAtivo;
    if (correcao && !setor) throw new Error('Selecione um setor antes da correção.');
    if (setor && !dados.setores.some(s => s.id === setor)) throw new Error('Setor ativo indisponível. Selecione o setor novamente.');
    const filtros: QueryConstraint[][] = [[where('abrangencia', '==', 'global')]];
    for (const s of dados.setores) {
      if (s.id && (!setor || s.id === setor)) filtros.push([where('abrangencia', '==', 'setor'), where('idSetor', '==', s.id)]);
    }
    for (const c of dados.cidades) {
      if (!setor || this.escopos.disponivelNoSetor({ abrangencia: 'cidade', cidade: c.id }, dados, setor)) filtros.push([where('abrangencia', '==', 'cidade'), where('cidade', '==', c.id)]);
    }
    const consultas = !correcao && !setor && this.escopos.global ? [getDocsFromServer(this.colecao)] : filtros.map(f =>
      getDocsFromServer(query(this.colecao, ...f, ...(correcao ? [where('consolidado', '==', true)] : []))));
    const snaps = await Promise.all(consultas);
    const lista = [...new Map(snaps.flatMap(s => s.docs.map(d => [d.id, this.mapear(d.id, d.data())] as const))).values()];
    if (this.escopos.setorAtivo !== setor) throw new Error('O setor ativo foi alterado. Atualize a lista.');
    return lista.filter(g => (!setor || this.escopos.disponivelNoSetor(g, dados, setor)) && (!correcao || g.consolidado !== false))
      .sort((a,b) => a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true }));
  }
  async listar(): Promise<GabaritoOficial[]> {
    this.exigir('read');
    return this.consultar(await this.escopos.carregar(true), true);
  }
  async listarGestao(dados?: AbrangenciasGabaritos): Promise<GabaritoOficial[]> {
    this.exigir('read');
    return this.consultar(dados ?? await this.escopos.carregar(), false);
  }
  async buscarPorId(id: string): Promise<GabaritoOficial | null> {
    this.exigir('read');
    if (!/^[a-f0-9]{32}$/.test(id)) throw new Error('Identificador inválido.');
    const setor = this.escopos.setorAtivo;
    if (!setor) throw new Error('Selecione o setor da correção.');
    const dados = await this.escopos.carregar(true);
    const item = await getDocFromServer(doc(this.colecao, id));
    if (!item.exists()) return null;
    const g = this.mapear(item.id, item.data());
    if (this.escopos.setorAtivo !== setor || !this.escopos.disponivelNoSetor(g, dados, setor) || g.consolidado === false) return null;
    return g;
  }
  private mapear(id: string, dados: Record<string, unknown>): GabaritoOficial {
    const g = { id, nome: dados['nome'], descricao: dados['descricao'], ativo: dados['ativo'], consolidado: dados['consolidado'], respostas: dados['respostas'], abrangencia: dados['abrangencia'], cidade: dados['cidade'], idSetor: dados['idSetor'] };
    if (!validarGabaritoOficial(g)) throw new Error('Gabarito inválido no banco: ' + id);
    return g;
  }
  private iguais(a: GabaritoOficial, b: GabaritoOficial): boolean {
    return a.id === b.id && a.nome === b.nome && a.descricao === b.descricao && a.ativo === b.ativo && a.consolidado === b.consolidado && a.abrangencia === b.abrangencia && a.cidade === b.cidade && a.idSetor === b.idSetor && a.respostas.length === b.respostas.length && a.respostas.every((v,i) => v === b.respostas[i]);
  }
  async salvar(g: GabaritoOficial, anterior?: GabaritoOficial): Promise<void> {
    this.exigir(anterior ? 'update' : 'create');
    const uid = this.auth.currentUser?.uid;
    if (!uid || !validarGabaritoOficial(g) || !g.abrangencia || typeof g.consolidado !== 'boolean') throw new Error('Gabarito inválido ou sessão encerrada.');
    if (anterior && anterior.id !== g.id) throw new Error('Identificador incompatível.');
    if (!anterior && g.consolidado) throw new Error('Salve o rascunho antes de consolidar.');
    const escopos = await this.escopos.carregar();
    if (!this.escopos.podeGerir(g, escopos) || (anterior && !this.escopos.podeGerir(anterior, escopos))) throw new Error('Abrangência fora da responsabilidade do usuário.');
    if (this.escopos.global && g.abrangencia === 'cidade') await this.escopos.sincronizarCidades();
    const ref = doc(this.colecao, g.id);
    await runTransaction(this.db, async tx => {
      const atual = await tx.get(ref);
      const campos = { nome: g.nome, descricao: g.descricao, ativo: g.ativo, consolidado: g.consolidado, respostas: [...g.respostas], abrangencia: g.abrangencia, cidade: g.cidade ?? '', idSetor: g.idSetor ?? '', atualizadoEm: serverTimestamp(), atualizadoPor: uid };
      if (!anterior) {
        if (atual.exists()) throw new Error('Identificador já utilizado. Crie outro gabarito.');
        tx.set(ref, { ...campos, criadoEm: serverTimestamp(), criadoPor: uid });
        return;
      }
      if (!atual.exists() || !this.iguais(this.mapear(atual.id, atual.data()), anterior)) throw new Error('Gabarito alterado em outra sessão. Atualize a lista.');
      const respostasMudaram = g.respostas.length !== anterior.respostas.length || g.respostas.some((a,i) => a !== anterior.respostas[i]);
      if (anterior.consolidado !== false && (g.consolidado !== true || respostasMudaram)) throw new Error('Gabarito consolidado não pode voltar a rascunho nem ter respostas alteradas.');
      tx.update(ref, campos);
    });
  }
  async excluir(g: GabaritoOficial): Promise<void> {
    this.exigir('delete');
    if (g.consolidado !== false || !this.escopos.podeGerir(g, await this.escopos.carregar())) throw new Error('Somente rascunhos autorizados podem ser excluídos.');
    const ref = doc(this.colecao, g.id);
    await runTransaction(this.db, async tx => {
      const atual = await tx.get(ref);
      if (!atual.exists() || atual.data()['consolidado'] !== false || !this.iguais(this.mapear(atual.id, atual.data()), g)) throw new Error('Gabarito alterado. Atualize a lista.');
      tx.delete(ref);
    });
  }
}
