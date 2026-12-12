import { Injectable, inject } from '@angular/core';
import { Firestore, collection, doc, getDocFromServer, getDocsFromServer, runTransaction } from '@angular/fire/firestore';
import { firstValueFrom, take } from 'rxjs';
import { AuthService, cidadesGabaritosDoUsuario, type Usuarios } from './auth.service';
import { ContextoSetorService } from './contexto-setor.service';
import { FirestoreService, type Setor } from './firestore.service';
import type { GabaritoOficial } from '../component/leitor-gabarito/gabarito-oficial';

export interface CidadeGabaritos { id: string; setores: string[]; }
export interface AbrangenciasGabaritos { setores: Setor[]; cidades: CidadeGabaritos[]; }
export type EscopoGabarito = Pick<GabaritoOficial, 'abrangencia' | 'cidade' | 'idSetor'>;

@Injectable({ providedIn: 'root' })
export class AbrangenciaGabaritosService {
  private db = inject(Firestore);
  private auth = inject(AuthService);
  private contexto = inject(ContextoSetorService);
  private firestore = inject(FirestoreService);
  private colecao = collection(this.db, 'cidadesGabaritos');
  get global(): boolean { return this.auth.globalAutorizado; }
  get cidadesGestor(): string[] { return cidadesGabaritosDoUsuario(this.auth.usuario); }
  get setorAtivo(): string | null { return this.contexto.idSetor; }
  cidadeSetor(s: Setor): string { return `${(s.nomeCidade ?? '').trim()} - ${(s.estado ?? '').trim()}`; }
  private chaveValida(s: string): boolean { return !!s && s.length <= 150 && !s.includes('/') && s !== '.' && s !== '..'; }
  private mapearCidade(id: string, dados: Record<string, unknown>): CidadeGabaritos {
    if (!Array.isArray(dados['setores']) || !dados['setores'].every(s => typeof s === 'string')) throw new Error('Cidade de gabaritos inválida: ' + id);
    return { id, setores: dados['setores'] as string[] };
  }
  async carregar(correcao = false): Promise<AbrangenciasGabaritos> {
    const setores = await firstValueFrom(this.firestore.getSetor().pipe(take(1)));
    if (this.global && correcao) {
      const snap = await getDocsFromServer(this.colecao);
      return { setores, cidades: snap.docs.map(d => this.mapearCidade(d.id, d.data())) };
    }
    if (this.global) {
      const grupos = new Map<string, string[]>();
      for (const s of setores) {
        const id = this.cidadeSetor(s);
        if (s.id && s.nomeCidade?.trim() && s.estado?.trim() && this.chaveValida(id)) grupos.set(id, [...(grupos.get(id) ?? []), s.id]);
      }
      return { setores, cidades: [...grupos].map(([id, setores]) => ({ id, setores })) };
    }
    const chaves = [...new Set([...setores.map(s => this.cidadeSetor(s)), ...this.cidadesGestor])].filter(s => this.chaveValida(s));
    const cidades = await Promise.all(chaves.map(async id => {
      try {
        const d = await getDocFromServer(doc(this.colecao, id));
        return d.exists() ? this.mapearCidade(d.id, d.data()) : null;
      } catch (e) {
        if ((e as { code?: string }).code === 'permission-denied') return null;
        throw e;
      }
    }));
    return { setores, cidades: cidades.filter((c): c is CidadeGabaritos => !!c) };
  }
  podeGerir(g: EscopoGabarito, dados: AbrangenciasGabaritos): boolean {
    const a = g.abrangencia ?? 'global';
    if (a === 'global') return this.global;
    if (a === 'cidade') return !!g.cidade && dados.cidades.some(c => {
      if (c.id !== g.cidade) return false;
      if (!c.setores.length && !Array.isArray(this.auth.usuario?.cidadesGabaritos)) return false;
      if (this.global) return true;
      const ids = this.contexto.setoresAutorizados;
      if (Array.isArray(this.auth.usuario?.cidadesGabaritos)) return this.cidadesGestor.includes(c.id);
      return this.cidadesGestor.includes(c.id) && ids.length === c.setores.length && c.setores.every(id => ids.includes(id) &&
        dados.setores.some(s => s.id === id && !!s.nomeCidade?.trim() && !!s.estado?.trim() && this.cidadeSetor(s) === c.id));
    });
    return a === 'setor' && !!g.idSetor && dados.setores.some(s => s.id === g.idSetor) && this.contexto.podeEntrar(g.idSetor) && (this.global || Array.isArray(this.auth.usuario?.cidadesGabaritos) || !this.cidadesGestor.length || dados.cidades.some(c => this.cidadesGestor.includes(c.id) && c.setores.includes(g.idSetor!)));
  }
  disponivelNoSetor(g: EscopoGabarito, dados: AbrangenciasGabaritos, setor: string): boolean {
    if (!this.contexto.podeEntrar(setor)) return false;
    const a = g.abrangencia ?? 'global';
    const atual = dados.setores.find(s => s.id === setor);
    return !!atual && (a === 'global' || (a === 'setor' && g.idSetor === setor) ||
      (a === 'cidade' && !!atual.nomeCidade?.trim() && !!atual.estado?.trim() &&
        g.cidade === this.cidadeSetor(atual) && dados.cidades.some(c => c.id === g.cidade && c.setores.includes(setor))));
  }
  // Registro municipal separado: somente gestão global pode certificar a associação cidade/setores.
  async sincronizarCidades(): Promise<void> {
    if (!this.global) throw new Error('Operação restrita à gestão global.');
    const atuais = await getDocsFromServer(this.colecao);
    const snap = await getDocsFromServer(collection(this.db, 'setores'));
    const setores = snap.docs.map(d => ({ ...d.data(), id: d.id }) as Setor);
    const grupos = new Map<string, string[]>();
    for (const s of setores) {
      const id = this.cidadeSetor(s);
      if (!s.id || !s.nomeCidade?.trim() || !s.estado?.trim() || !this.chaveValida(id)) throw new Error('Regularize os dados de cidade e UF dos setores.');
      grupos.set(id, [...(grupos.get(id) ?? []), s.id]);
    }
    for (const d of atuais.docs) if (!grupos.has(d.id)) grupos.set(d.id, []);
    if (grupos.size > 500) throw new Error('Limite de cidades para uma atualização única excedido.');
    const anteriores = new Map(atuais.docs.map(d => [d.id, this.mapearCidade(d.id, d.data()).setores.sort()]));
    await runTransaction(this.db, async tx => {
      const refs = [...grupos.keys()].map(id => doc(this.colecao, id));
      const atuaisTx = await Promise.all(refs.map(ref => tx.get(ref)));
      for (const d of atuaisTx) {
        const antes = anteriores.get(d.id);
        const agora = d.exists() ? this.mapearCidade(d.id, d.data()).setores.sort() : undefined;
        if (JSON.stringify(antes) !== JSON.stringify(agora)) throw new Error('Os setores mudaram durante a sincronização. Atualize e tente novamente.');
      }
      for (const ref of refs) {
        const setores = [...new Set(grupos.get(ref.id)!)].sort();
        if (JSON.stringify(setores) !== JSON.stringify(anteriores.get(ref.id))) tx.set(ref, { setores });
      }
    });
  }
  podeConceder(alvo: Usuarios): boolean {
    const u = this.auth.usuario;
    if (!u?.uid || !alvo.uid || u.uid === alvo.uid) return false;
    if (this.global) return true;
    if (u.perfil !== 'gestor' || !['regional','secretario','encarregado','instrutor'].includes(alvo.perfil)) return false;
    const ids = alvo.idSetores?.length ? alvo.idSetores : alvo.idSetor ? [alvo.idSetor] : [];
    return ids.length > 0 && ids.every(id => this.contexto.podeEntrar(id));
  }
}
