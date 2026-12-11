import { Injectable, inject } from '@angular/core';
import { Auth } from '@angular/fire/auth';
import { Firestore, collection, doc, getDocsFromServer, runTransaction, serverTimestamp } from '@angular/fire/firestore';
import { validarGabaritoOficial, type GabaritoOficial } from '../component/leitor-gabarito/gabarito-oficial';

@Injectable({ providedIn: 'root' })
export class GabaritosOficiaisService {
  private readonly db = inject(Firestore);
  private readonly auth = inject(Auth);
  private readonly colecao = collection(this.db, 'gabaritosOficiais');

  async listar(): Promise<GabaritoOficial[]> {
    const snapshot = await getDocsFromServer(this.colecao);
    return snapshot.docs.map(item => {
      const dados = item.data();
      const g = { id: item.id, nome: dados['nome'], descricao: dados['descricao'], ativo: dados['ativo'], respostas: dados['respostas'] };
      if (!validarGabaritoOficial(g)) throw new Error('Gabarito inválido no banco: ' + item.id);
      return g;
    }).sort((a,b) => a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true }));
  }

  async salvar(g: GabaritoOficial, anterior?: GabaritoOficial): Promise<void> {
    const uid = this.auth.currentUser?.uid;
    if (!uid || !validarGabaritoOficial(g)) throw new Error('Gabarito inválido ou sessão encerrada.');
    if (anterior && anterior.id !== g.id) throw new Error('Identificador incompatível.');
    const ref = doc(this.colecao, g.id);
    await runTransaction(this.db, async tx => {
      const atual = await tx.get(ref);
      if (!anterior) {
        if (atual.exists()) throw new Error('Identificador já utilizado. Crie outro gabarito.');
        tx.set(ref, { nome: g.nome, descricao: g.descricao, ativo: g.ativo, respostas: [...g.respostas],
          criadoEm: serverTimestamp(), criadoPor: uid, atualizadoEm: serverTimestamp(), atualizadoPor: uid });
        return;
      }
      const dados = atual.data();
      if (!dados || dados['nome'] !== anterior.nome || dados['descricao'] !== anterior.descricao || dados['ativo'] !== anterior.ativo ||
          !Array.isArray(dados['respostas']) || dados['respostas'].length !== 40 ||
          anterior.respostas.some((a,i) => a !== dados['respostas'][i])) {
        throw new Error('Gabarito alterado em outra sessão. Volte e atualize a lista.');
      }
      if (g.respostas.some((a,i) => a !== anterior.respostas[i])) throw new Error('Respostas definitivas não podem ser alteradas. Duplique o gabarito.');
      tx.update(ref, { nome: g.nome, descricao: g.descricao, ativo: g.ativo, atualizadoEm: serverTimestamp(), atualizadoPor: uid });
    });
  }
}
