import { Injectable, inject } from '@angular/core';
import { Firestore, collection, collectionData, doc, runTransaction } from '@angular/fire/firestore';
import { Observable } from 'rxjs';
import { TipoExameCadastro, CategoriaExameCadastro, TIPOS_EXAMES_INICIAIS, CATEGORIAS_EXAMES_INICIAIS, SEQUENCIAS_EXAMES_INICIAIS } from './tipos-exames.model';

@Injectable({ providedIn: 'root' })
export class TiposExamesService {
  private readonly firestore = inject(Firestore);
  private readonly sequencias = doc(this.firestore, 'configuracoes', 'sequenciasExames');

  listarTipos(): Observable<TipoExameCadastro[]> {
    return collectionData(collection(this.firestore, 'tiposExames'), { idField: 'id' }) as Observable<TipoExameCadastro[]>;
  }

  listarCategorias(): Observable<CategoriaExameCadastro[]> {
    return collectionData(collection(this.firestore, 'categoriasExames'), { idField: 'id' }) as Observable<CategoriaExameCadastro[]>;
  }

  async inicializar(): Promise<void> {
    const registros = [
      ...TIPOS_EXAMES_INICIAIS.map(dados => ({ ref: doc(this.firestore, 'tiposExames', dados.id), dados })),
      ...CATEGORIAS_EXAMES_INICIAIS.map(dados => ({ ref: doc(this.firestore, 'categoriasExames', dados.id), dados })),
    ];
    await runTransaction(this.firestore, async tx => {
      const contador = await tx.get(this.sequencias);
      const existentes = await Promise.all(registros.map(r => tx.get(r.ref)));
      if (contador.exists()) {
        if (existentes.some(s => !s.exists())) throw new Error('Cadastro inicial incompleto.');
        return;
      }
      if (existentes.some(s => s.exists())) throw new Error('Cadastro parcial sem contador. Verifique antes de inicializar.');
      registros.forEach(r => tx.set(r.ref, r.dados));
      tx.set(this.sequencias, { ...SEQUENCIAS_EXAMES_INICIAIS });
    });
  }

  private descricao(valor: string): string {
    const nome = valor.trim().replace(/\s+/g, ' ').toUpperCase();
    if (!nome || nome.length > 120) throw new Error('Descricao invalida.');
    return nome;
  }

  private proximo(valor: unknown, minimo: number): number {
    if (typeof valor !== 'number' || !Number.isSafeInteger(valor) || valor < minimo || valor >= Number.MAX_SAFE_INTEGER) throw new Error('Sequencia invalida.');
    return valor + 1;
  }

  async criarTipo(dados: Omit<TipoExameCadastro, 'id' | 'ativo'>): Promise<string> {
    const descricao = this.descricao(dados.descricao);
    if (!['msa', 'instrumento'].includes(dados.modeloAvaliacao) || !Number.isSafeInteger(dados.ordem) || dados.ordem < 1) throw new Error('Tipo invalido.');
    return runTransaction(this.firestore, async tx => {
      const contador = await tx.get(this.sequencias);
      const numero = this.proximo(contador.data()?.['tipo'], 2);
      const id = String(numero).padStart(3, '0');
      const ref = doc(this.firestore, 'tiposExames', id);
      if ((await tx.get(ref)).exists()) throw new Error('Codigo ja utilizado.');
      tx.set(ref, { id, descricao, modeloAvaliacao: dados.modeloAvaliacao, ordem: dados.ordem, ativo: true });
      tx.update(this.sequencias, { tipo: numero });
      return id;
    });
  }

  async criarCategoria(dados: Omit<CategoriaExameCadastro, 'id' | 'ativo'>): Promise<string> {
    const descricao = this.descricao(dados.descricao);
    if (!/^\d+$/.test(dados.tipoExame) || !Number.isSafeInteger(dados.ordem) || dados.ordem < 1) throw new Error('Categoria invalida.');
    return runTransaction(this.firestore, async tx => {
      const contador = await tx.get(this.sequencias);
      const pai = await tx.get(doc(this.firestore, 'tiposExames', dados.tipoExame));
      if (pai.data()?.['ativo'] !== true) throw new Error('Tipo inexistente ou inativo.');
      const numero = this.proximo(contador.data()?.['categoria'], 1004);
      const id = String(numero);
      const ref = doc(this.firestore, 'categoriasExames', id);
      if ((await tx.get(ref)).exists()) throw new Error('Codigo ja utilizado.');
      tx.set(ref, { id, descricao, tipoExame: dados.tipoExame, ordem: dados.ordem, cronogramaMinimo: dados.cronogramaMinimo.trim(), ativo: true });
      tx.update(this.sequencias, { categoria: numero });
      return id;
    });
  }
  async editarTipo(id: string, dados: Pick<TipoExameCadastro, 'descricao' | 'ordem' | 'ativo'>): Promise<void> {
    const descricao = this.descricao(dados.descricao);
    if (!Number.isSafeInteger(dados.ordem) || dados.ordem < 1 || typeof dados.ativo !== 'boolean') throw new Error('Tipo invalido.');
    await runTransaction(this.firestore, async tx => {
      const ref = doc(this.firestore, 'tiposExames', id);
      if (!(await tx.get(ref)).exists()) throw new Error('Tipo inexistente.');
      tx.update(ref, { descricao, ordem: dados.ordem, ativo: dados.ativo });
    });
  }

  async editarCategoria(id: string, dados: Pick<CategoriaExameCadastro, 'descricao' | 'ordem' | 'ativo' | 'cronogramaMinimo'>): Promise<void> {
    const descricao = this.descricao(dados.descricao);
    if (!Number.isSafeInteger(dados.ordem) || dados.ordem < 1 || typeof dados.ativo !== 'boolean') throw new Error('Categoria invalida.');
    await runTransaction(this.firestore, async tx => {
      const ref = doc(this.firestore, 'categoriasExames', id);
      const atual = await tx.get(ref);
      if (!atual.exists()) throw new Error('Categoria inexistente.');
      if (dados.ativo && atual.data()?.['ativo'] !== true) {
        const pai = await tx.get(doc(this.firestore, 'tiposExames', atual.data()?.['tipoExame']));
        if (pai.data()?.['ativo'] !== true) throw new Error('Tipo inativo.');
      }
      tx.update(ref, { descricao, ordem: dados.ordem, ativo: dados.ativo, cronogramaMinimo: dados.cronogramaMinimo.trim() });
    });
  }
}
