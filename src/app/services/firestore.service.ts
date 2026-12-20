import { projetarExameCalculado, obterConfiguracoesExame } from './exame-resultado';
import { GestaoGlobalService } from './gestao-global.service';
import type { RegistroCorrecaoGabarito } from '../component/leitor-gabarito/gabarito-oficial';
import { AuthService } from './auth.service';
import { Injectable } from '@angular/core';
import { Auth } from '@angular/fire/auth';
import {
  addDoc,
  arrayUnion,
  arrayRemove,
  collection,
  collectionData,
  writeBatch,
  runTransaction,
  WriteBatch,
  docData,
  deleteDoc,
  deleteField,
  doc,
  Firestore,
  getDoc,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from '@angular/fire/firestore';
import { Observable, map, switchMap, of, combineLatest } from 'rxjs';
import { ContextoSetorService } from './contexto-setor.service';
import { listaPeriodo } from './select.service';

export interface LogSistema {
  idSetor?: string;
  idComum?: string;
  id?: string;
  colecao: string;
  documentoId: string;
  acao: 'cadastro' | 'alteracao' | 'exclusao';
  usuarioUid?: string;
  usuarioEmail?: string;
  dataHora?: any;
  dadosAntes?: any;
  dadosDepois?: any;
}

export interface GrupoExames {
  id?: string;
  grupoExame: string;
  descricao: string;
  idSetor: string;
  idComum: string;
  criteriosSelecionados: string[];
  tipoExame: string;
  concluido: boolean;
  criadoEm?: string;
  periodos: any[];
  usuarioCriador: string;
}

export interface Criterio {
  id?: string;
  idSetor?: string; // opcional apenas para compatibilidade com criterios antigos
  tipoExame: string;
  nomeCriterio: string;
}

export interface AvaliacaoCriterio {
  idCriterio: string;
  nomeCriterio: string;
  nota: number | null;
  /** Dispensa explicita. Uma nota nula sem esta marca e pendencia. */
  naoAvaliado?: boolean;
}

export interface LicaoAvaliada {
  id: string;
  nomeLicao: string;
  criterios: AvaliacaoCriterio[];
  /** Campos usados somente na apresentacao (nao persistidos para fichas novas). */
  somaPontos?: number;
  pontuacaoFinal?: number;
}

export type StatusExame =
  | 'solicitado'
  | 'agendado'
  | 'emAndamento'
  | 'recuperacao'
  | 'aprovado'
  | 'reprovado'
  | 'cancelado';

export type ResultadoEtapa =
  | 'pendente'
  | 'bloqueado'
  | 'recuperacao'
  | 'aprovado'
  | 'reprovado';

// export interface EtapaExame {
//   nome: string;
//   ordem: number;
//   nota: number | null;
//   notaMinima: number;
//   notaMaxima: number;
//   resultado: ResultadoEtapa;
//   dataAgendada: string;
//   dataLancamento: string;
//   professorLancamento: string;
// }

export interface EtapaExame {
  ordem: number;
  nota: number | null;
  resultado: ResultadoEtapa;
  dataLancamento: string;
  professorLancamento: string;
  observacaoLancamento: string;

  licoesAvaliadas?: LicaoAvaliada[];

  // Referências, sem respostas no documento principal ou nos logs.
  idCorrecaoGabarito?: string;
  idCorrecaoGabaritoRecuperacao?: string;

  // Dados da recuperação
  notaRecuperacao?: number | null;
  dataRecuperacao?: string;
  professorRecuperacao?: string;
  observacaoRecuperacao?: string;
}

export interface Exames {
  id?: string;
  idSetor?: string; // legado: preencher na migracao
  idComum?: string; // derivado do aluno
  idAluno: string;
  idGrupoExame?: string;
  tipoExame: string;
  status: StatusExame;
  categoriaExame: string;
  dataSolicitacao: string;
  // dataAgendada: string;
  // professorResponsavel: string;
  observacao: string;
  etapaAtual: number;
  etapas: EtapaExame[];

  motivoCancelamento?: string;
  dataCancelamento?: string;
  usuarioCancelamento?: string;
}

export interface Setor {
  id?: string;
  nomeSetor: string;
  nomeCidade: string;
  estado: string;
}

export interface Igrejas {
  id?: string;
  nomeCongregacao: string;
  idSetor: string;
  localizacao: string;
}

export interface Instrumentos {
  id?: string;
  nomeInstrumento: string;
  familia: string;
  vozAlternativa: string;
  vozPrincipal: string;
  ativo?: boolean;
}

export interface Candidatos {
  id?: string;
  nomeAluno: string;
  dataNascimento: string;
  idSetor: string;
  idComum: string;
  idInstrumento: string;
  afinacao: string;
  desativado?: boolean;
}

@Injectable({
  providedIn: 'root',
})
export class FirestoreService {
  constructor(
    private firestore: Firestore,
    private auth: Auth,
    private contexto: ContextoSetorService,
    private authService: AuthService,
    private gestao: GestaoGlobalService,
  ) {}

  private setorObrigatorio(): string {
    const setor = this.contexto.idSetor;
    if (!setor || !this.contexto.podeEntrar(setor))
      throw new Error('Selecione um setor autorizado.');
    return setor;
  }

  private listarPorSetor<T extends { idSetor?: string }>(
    colecao: string,
  ): Observable<T[]> {
    return this.contexto.setorAtivo$.pipe(
      switchMap((setor) => {
        if (!setor || !this.contexto.podeEntrar(setor)) return of([] as T[]);
        const ref = collection(this.firestore, colecao);
        const local =
          ['candidatos', 'exames', 'logs'].includes(colecao) &&
          this.contexto.restritoComum;
        const comum = this.contexto.idComum;
        if (local && !comum) return of([] as T[]);
        const q = local
          ? query(
              ref,
              where('idSetor', '==', setor),
              where('idComum', '==', comum),
            )
          : query(ref, where('idSetor', '==', setor));
        return collectionData(q, { idField: 'id' }) as Observable<T[]>;
      }),
    );
  }

  private colecaoOperacional(colecao: string): boolean {
    return ['candidatos', 'criterios', 'grupoExames'].includes(colecao);
  }

  //// LOGS
  private registrarLog(batch: { set: (ref: import('@angular/fire/firestore').DocumentReference, data: import('@angular/fire/firestore').DocumentData) => unknown }, log: Omit<LogSistema, 'dataHora'>) {
    const usuario = this.auth.currentUser;
    if (!usuario) throw new Error('Usuario nao autenticado.');
    const dados = { ...log.dadosAntes, ...log.dadosDepois };
    const idSetor =
      log.colecao === 'setores' ? log.documentoId : (dados.idSetor ?? '');
    const idComum = dados.idComum ?? '';
    batch.set(doc(collection(this.firestore, 'logs')), {
      ...log,
      idSetor,
      idComum,
      usuarioUid: usuario.uid,
      usuarioEmail: usuario.email || 'sem-email',
      dataHora: serverTimestamp(),
    });
  }

  private async criarComLog<T extends object>(colecao: string, dados: T) {
    const refCollection = collection(this.firestore, colecao);
    const docRef = doc(refCollection);

    if (
      colecao === 'candidatos' &&
      this.contexto.restritoComum &&
      (!this.contexto.idComum ||
        (dados as Partial<Candidatos>).idComum !== this.contexto.idComum)
    )
      throw new Error('Comum nao autorizada.');
    const dadosComId = {
      ...dados,
      ...(this.colecaoOperacional(colecao)
        ? { idSetor: this.setorObrigatorio() }
        : {}),
      id: docRef.id,
    };

    const batch = writeBatch(this.firestore);
    batch.set(docRef, dadosComId as any);

    this.registrarLog(batch, {
      colecao,
      documentoId: docRef.id,
      acao: 'cadastro',
      dadosDepois: dadosComId,
    });
    await batch.commit();

    return docRef;
  }

  private async atualizarComLog<T extends object>(
    colecao: string,
    id: string,
    dados: Partial<T>,
  ) {
    const setor = this.colecaoOperacional(colecao)
      ? this.setorObrigatorio()
      : null;
    const docRef = doc(this.firestore, colecao, id);

    const snapAntes = await getDoc(docRef);
    const dadosAntes = snapAntes.exists() ? snapAntes.data() : null;
    if (
      setor &&
      (dadosAntes?.['idSetor'] !== setor || this.setorObrigatorio() !== setor)
    )
      throw new Error('Registro fora do setor ativo.');
    if (
      colecao === 'candidatos' &&
      this.contexto.restritoComum &&
      (!this.contexto.idComum ||
        dadosAntes?.['idComum'] !== this.contexto.idComum)
    )
      throw new Error('Comum nao autorizada.');
    if (setor && 'idSetor' in dados && dados.idSetor !== setor)
      throw new Error('Transferencia de setor nao permitida.');

    if (
      colecao === 'candidatos' &&
      this.contexto.restritoComum &&
      'idComum' in dados &&
      dados.idComum !== this.contexto.idComum
    )
      throw new Error('Transferencia de comum nao autorizada.');
    const batch = writeBatch(this.firestore);
    // Remove o campo legado apenas no exame que esta sendo atualizado.
    // O sentinel nao entra no log.
    batch.update(docRef, (colecao === 'exames'
      ? { ...dados, etapaAtual: deleteField() }
      : dados) as any);

    this.registrarLog(batch, {
      colecao,
      documentoId: id,
      acao: 'alteracao',
      dadosAntes,
      dadosDepois: dados,
    });
    await batch.commit();
  }

  private async excluirComLog(colecao: string, id: string) {
    const setor = this.colecaoOperacional(colecao)
      ? this.setorObrigatorio()
      : null;
    const docRef = doc(this.firestore, colecao, id);

    const snapAntes = await getDoc(docRef);
    const dadosAntes = snapAntes.exists() ? snapAntes.data() : null;
    if (
      setor &&
      (dadosAntes?.['idSetor'] !== setor || this.setorObrigatorio() !== setor)
    )
      throw new Error('Registro fora do setor ativo.');
    if (
      colecao === 'candidatos' &&
      this.contexto.restritoComum &&
      (!this.contexto.idComum ||
        dadosAntes?.['idComum'] !== this.contexto.idComum)
    )
      throw new Error('Comum nao autorizada.');

    const batch = writeBatch(this.firestore);
    batch.delete(docRef);

    this.registrarLog(batch, {
      colecao,
      documentoId: id,
      acao: 'exclusao',
      dadosAntes,
    });
    await batch.commit();
  }
  /// FIM LOGS

  ////ModeloExame
  // private modelosExameCollection = collection(this.firestore, 'grupoExames');

  // addSemestres(data: GrupoExames) {
  //   return addDoc(collection(this.firestore, 'grupoExames'), data);
  // }

  // getSemestres(): Observable<GrupoExames[]> {
  //   const q = query(
  //     collection(this.firestore, 'grupoExames'),
  //     orderBy('grupoExame', 'desc'),
  //   );

  //   return collectionData(q, { idField: 'id' }) as Observable<GrupoExames[]>;
  // }

  // updateSemestres(id: string, data: Partial<GrupoExames>) {
  //   const ref = doc(this.firestore, `grupoExames/${id}`);
  //   return updateDoc(ref, data);
  // }

  // deleteSemestres(id: string) {
  //   const ref = doc(this.firestore, `grupoExames/${id}`);
  //   return deleteDoc(ref);
  // }
  // GRUPO EXAMES

  addSemestres(data: GrupoExames) {
    return this.criarComLog<GrupoExames>('grupoExames', data);
  }

  getSemestres(): Observable<GrupoExames[]> {
    return this.listarPorSetor<GrupoExames>('grupoExames').pipe(
      map((lista) =>
        [...lista].sort((a, b) => b.grupoExame.localeCompare(a.grupoExame)),
      ),
    );
  }

  updateSemestres(id: string, data: Partial<GrupoExames>) {
    return this.atualizarComLog<GrupoExames>('grupoExames', id, data);
  }

  deleteSemestres(id: string) {
    return this.excluirComLog('grupoExames', id);
  }
  // FIM

  // CRITÉRIOS

  getCriterios(idSetor?: string): Observable<Criterio[]> {
    return this.listarPorSetor<Criterio>('criterios').pipe(
      map((lista) =>
        idSetor && idSetor !== this.contexto.idSetor ? [] : lista,
      ),
    );
  }

  async getCriterioPorId(id: string): Promise<Criterio | null> {
    const snap = await getDoc(doc(this.firestore, 'criterios', id));
    return snap.exists() ? ({ ...snap.data(), id: snap.id } as Criterio) : null;
  }

  addCriterio(data: Criterio & { idSetor: string }) {
    return this.criarComLog<Criterio>('criterios', data);
  }

  updateCriterio(id: string, data: Partial<Criterio>) {
    if (data.idSetor !== undefined) {
      throw new Error('Nao e permitido transferir criterios entre setores.');
    }
    return this.atualizarComLog<Criterio>('criterios', id, data);
  }

  deleteCriterio(id: string) {
    return this.excluirComLog('criterios', id);
  }

  // FIM CRITÉRIOS

  //// Exames
  // async addExame(dados: Exames) {
  //   const dadosRef = collection(this.firestore, 'exames');
  //   const docRef = await addDoc(dadosRef, dados);

  //   await setDoc(docRef, { ...dados, id: docRef.id }, { merge: true });

  //   return docRef;
  // }
  // async addExame(dados: Exames) {
  //   const dadosRef = collection(this.firestore, 'exames');

  //   const docRef = doc(dadosRef);

  //   await setDoc(docRef, {
  //     ...dados,
  //     id: docRef.id,
  //   });

  //   return docRef;
  // }

  // getExames() {
  //   const dadosCollection = collection(this.firestore, 'exames');
  //   return collectionData(dadosCollection, {
  //     idField: 'id',
  //   }) as Observable<Exames[]>;
  // }

  // // async deleteExame(id: string) {
  // //   const dadosDocRef = doc(this.firestore, 'exames', id);
  // //   return deleteDoc(dadosDocRef);
  // // }

  // async deleteExame(id: string) {
  //   const dadosDocRef = doc(this.firestore, 'exames', id);

  //   const snapAntes = await getDoc(dadosDocRef);
  //   const dadosAntes = snapAntes.exists() ? snapAntes.data() : null;

  //   await deleteDoc(dadosDocRef);

  //   await this.registrarLog({
  //     colecao: 'exames',
  //     documentoId: id,
  //     acao: 'exclusao',
  //     dadosAntes,
  //   });
  // }

  // // async updateExame(id: string, dados: Partial<Exames>) {
  // //   const dadosDocRef = doc(this.firestore, 'exames', id);
  // //   return updateDoc(dadosDocRef, dados);
  // // }
  // async updateExame(id: string, dados: Partial<Exames>) {
  //   const dadosDocRef = doc(this.firestore, 'exames', id);

  //   const snapAntes = await getDoc(dadosDocRef);
  //   const dadosAntes = snapAntes.exists() ? snapAntes.data() : null;

  //   await updateDoc(dadosDocRef, dados);

  //   await this.registrarLog({
  //     colecao: 'exames',
  //     documentoId: id,
  //     acao: 'alteracao',
  //     dadosAntes,
  //     dadosDepois: dados,
  //   });
  // }

  // EXAMES

  private async vinculoDoAluno(
    idAluno: string,
  ): Promise<{ idSetor: string; idComum: string }> {
    const aluno = await getDoc(doc(this.firestore, 'candidatos', idAluno));
    const idSetor = aluno.data()?.['idSetor'];
    const idComum = aluno.data()?.['idComum'];
    if (
      typeof idSetor !== 'string' ||
      !idSetor ||
      typeof idComum !== 'string' ||
      !idComum
    )
      throw new Error('Aluno sem setor ou comum valida.');
    if (this.contexto.restritoComum && idComum !== this.contexto.idComum)
      throw new Error('Aluno fora da comum autorizada.');
    return { idSetor, idComum };
  }

  private async validarExame(id: string) {
    const setor = this.setorObrigatorio();
    const snap = await getDoc(doc(this.firestore, 'exames', id));
    if (!snap.exists()) throw new Error('Exame inexistente.');
    const exame = snap.data() as Exames;
    const vinculo = await this.vinculoDoAluno(exame.idAluno);
    if (
      exame.idSetor !== setor ||
      vinculo.idSetor !== setor ||
      exame.idComum !== vinculo.idComum ||
      this.setorObrigatorio() !== setor
    )
      throw new Error('Vinculo de exame inconsistente.');
    return { exame, setor };
  }

  /** Fronteira de persistencia: resultados academicos nunca sao gravados. */
  private dadosExameParaGravar(dados: Partial<Exames>, statusAnterior?: StatusExame) {
    const { etapaAtual: _etapaAtual, etapas, status, ...campos } = dados;
    const situacao = status ?? statusAnterior;

    if (!situacao || ![
      'solicitado', 'agendado', 'emAndamento', 'recuperacao',
      'aprovado', 'reprovado', 'cancelado',
    ].includes(situacao)) {
      throw new Error('Situacao administrativa do exame invalida.');
    }

    const statusAdministrativo: 'solicitado' | 'agendado' | 'cancelado' =
      situacao === 'solicitado' || situacao === 'cancelado'
        ? situacao : 'agendado';

    return {
      ...campos,
      status: statusAdministrativo,
      ...(etapas !== undefined ? {
        etapas: etapas.map(({ resultado: _resultado, ...etapa }) => {
          if (!etapa.licoesAvaliadas?.length) return etapa;
          return {
            ...etapa,
            // Ficha salva avaliacao; o motor calcula nota pela regra atual.
            nota: null,
            licoesAvaliadas: etapa.licoesAvaliadas.map(
              ({ somaPontos: _soma, pontuacaoFinal: _media, ...licao }) => ({
                ...licao,
                criterios: licao.criterios.map(criterio => ({
                  ...criterio,
                  nota: criterio.naoAvaliado ? null : criterio.nota,
                })),
              }),
            ),
          };
        }),
      } : {}),
    };
  }

  async addExame(dados: Exames) {
    const setor = this.setorObrigatorio();
    const vinculo = await this.vinculoDoAluno(dados.idAluno);
    if (vinculo.idSetor !== setor || this.setorObrigatorio() !== setor)
      throw new Error('Aluno fora do setor ativo.');
    return this.criarComLog('exames', this.dadosExameParaGravar({ ...dados, ...vinculo }));
  }

  getExames(): Observable<Exames[]> {
    return this.listarPorSetor<Exames>('exames');
  }

  /** Mantém só referências de notas que continuam válidas. */
  private referenciasCorrecoes(antes: Exames, dados: Partial<Exames>): Partial<Exames> {
    const invalida = (dados.idAluno !== undefined && dados.idAluno !== antes.idAluno) ||
      (dados.idGrupoExame !== undefined && dados.idGrupoExame !== antes.idGrupoExame) ||
      (dados.idComum !== undefined && dados.idComum !== antes.idComum) ||
      (dados.tipoExame !== undefined && dados.tipoExame !== antes.tipoExame) ||
      (dados.categoriaExame !== undefined && dados.categoriaExame !== antes.categoriaExame) ||
      dados.status === 'cancelado';
    if (!dados.etapas && (!invalida || !antes.etapas?.some(e => e.idCorrecaoGabarito || e.idCorrecaoGabaritoRecuperacao))) return dados;
    const etapas = (dados.etapas ?? antes.etapas ?? []).map(e => {
      const a = antes.etapas?.find(x => x.ordem === e.ordem);
      const etapa = { ...e };
      delete etapa.idCorrecaoGabarito;
      delete etapa.idCorrecaoGabaritoRecuperacao;
      if (!invalida && a) {
        if (a.idCorrecaoGabarito && e.nota != null && e.nota === a.nota &&
            e.dataLancamento === a.dataLancamento) etapa.idCorrecaoGabarito = a.idCorrecaoGabarito;
        if (a.idCorrecaoGabaritoRecuperacao && e.notaRecuperacao != null &&
            e.notaRecuperacao === a.notaRecuperacao && e.dataRecuperacao === a.dataRecuperacao)
          etapa.idCorrecaoGabaritoRecuperacao = a.idCorrecaoGabaritoRecuperacao;
      }
      return etapa;
    });
    return { ...dados, etapas };
  }

  async updateExame(id: string, dados: Partial<Exames>,
    optica?: { registro: RegistroCorrecaoGabarito; original: Exames }) {
    const { exame, setor } = await this.validarExame(id);

    // Uma solicitacao ja aceita nao pode ser reinicializada
    // pela edicao dos dados cadastrais.
    if (exame.status !== 'solicitado' &&
        dados.status === 'solicitado') {
      if (
        exame.status === 'cancelado' ||
        (dados.idAluno !== undefined &&
          dados.idAluno !== exame.idAluno) ||
        (dados.tipoExame !== undefined &&
          dados.tipoExame !== exame.tipoExame) ||
        (dados.categoriaExame !== undefined &&
          dados.categoriaExame !== exame.categoriaExame)
      ) {
        throw new Error(
          'Nao e permitido alterar o vinculo de um exame ja aceito.',
        );
      }

      dados = dados.observacao !== undefined
        ? { observacao: dados.observacao }
        : {};
    }

    const vinculo = await this.vinculoDoAluno(dados.idAluno ?? exame.idAluno);
    if (vinculo.idSetor !== setor || this.setorObrigatorio() !== setor)
      throw new Error('Aluno fora do setor ativo.');
    if (dados.idSetor !== undefined && dados.idSetor !== setor)
      throw new Error('Transferencia de setor nao permitida.');
    const atualizacao = this.referenciasCorrecoes(exame, { ...dados, ...vinculo });
    if (!optica) return this.atualizarComLog('exames', id, this.dadosExameParaGravar(atualizacao, exame.status));

    const r = optica.registro;
    const ref = doc(this.firestore, 'exames', id);
    const correcao = doc(collection(ref, 'correcoesGabarito'));
    const campos: (keyof Exames)[] = ['idAluno','idSetor','idComum','idGrupoExame','tipoExame','categoriaExame','etapaAtual','status','etapas'];
    // Mapas do Firestore não têm ordem de campos garantida; a ordem dos arrays importa.
    const canonico = (valor: unknown) => JSON.stringify(valor, (_chave, item) =>
      item !== null && typeof item === 'object' && !Array.isArray(item)
        ? Object.fromEntries(Object.keys(item).sort().map(chave => [chave, item[chave]]))
        : item);
    const iguais = (a: Exames, b: Exames) => campos.every(k => canonico(a[k]) === canonico(b[k]));
    if (!exame.idGrupoExame || !atualizacao.etapas ||
        exame.tipoExame !== '001')
      throw new Error('Etapa da correção inválida.');

    if (!listaPeriodo.some(p => p.value === exame.categoriaExame))
      throw new Error('Categoria do exame inválida.');

    const grupoRef = doc(
      this.firestore,
      'grupoExames',
      exame.idGrupoExame,
    );

    // A nota, o grupo vigente, o registro protegido e o log
    // sao validados na mesma transacao.
    await runTransaction(this.firestore, async tx => {
      const snap = await tx.get(ref);
      const snapGrupo = await tx.get(grupoRef);

      if (!snap.exists() ||
          !iguais(snap.data() as Exames, exame) ||
          this.setorObrigatorio() !== setor)
        throw new Error('Exame alterado em outra sessão. Refaça a correção.');

      if (!snapGrupo.exists())
        throw new Error('Grupo de avaliação não encontrado.');

      const grupo = {
        ...snapGrupo.data(),
        id: snapGrupo.id,
      } as GrupoExames;

      const calculado = projetarExameCalculado(exame, grupo);

      if (!calculado || grupo.concluido ||
          !iguais(calculado, optica.original))
        throw new Error('Exame ou regras alteradas. Refaça a correção.');

      if (r.ordem !== calculado.etapaAtual)
        throw new Error('Etapa da correção inválida.');

      const config = obterConfiguracoesExame(
        exame, grupo,
      ).find(c => c.ordem === r.ordem);

      if (!config ||
          config.nome !== 'PARTE TEÓRICA' ||
          config.notaMaxima !== r.notaMaxima ||
          !Number.isFinite(r.nota) ||
          r.nota < 0 ||
          r.nota > config.notaMaxima)
        throw new Error('Configuração da nota alterada.');

      const etapaAntes = calculado.etapas.find(
        e => e.ordem === r.ordem,
      );

      const indice = atualizacao.etapas!.findIndex(
        e => e.ordem === r.ordem,
      );

      const etapaDepois = atualizacao.etapas![indice];
      const recuperacao = r.tentativa === 'recuperacao';

      if (!etapaAntes || !etapaDepois ||
          (recuperacao
            ? calculado.status !== 'recuperacao' ||
              etapaAntes.resultado !== 'recuperacao' ||
              etapaAntes.notaRecuperacao != null ||
              etapaDepois.notaRecuperacao !== r.nota
            : !['agendado', 'emAndamento'].includes(calculado.status) ||
              etapaAntes.resultado !== 'pendente' ||
              etapaAntes.nota != null ||
              etapaDepois.nota !== r.nota))
        throw new Error('Nota ou tentativa alterada. Refaça a correção.');

      // Valida o resultado, sem persistir a classificacao.
      const resultadoFinal = projetarExameCalculado(
        { ...exame, ...atualizacao },
        grupo,
      );

      if (!resultadoFinal)
        throw new Error('Resultado final inválido.');

      const etapaGravada = atualizacao.etapas![indice];

      if (recuperacao)
        etapaGravada.idCorrecaoGabaritoRecuperacao = correcao.id;
      else
        etapaGravada.idCorrecaoGabarito = correcao.id;

      const dataLancamento = recuperacao
        ? etapaGravada.dataRecuperacao
        : etapaGravada.dataLancamento;

      if (!dataLancamento)
        throw new Error('Data de lançamento inválida.');

      const dadosGravados = this.dadosExameParaGravar(atualizacao, exame.status);
      tx.update(ref, { ...dadosGravados, etapaAtual: deleteField() });
      tx.set(correcao, { ...r, indiceEtapa: indice, idAluno: exame.idAluno, categoriaExame: exame.categoriaExame,
        idSetor: vinculo.idSetor, idComum: vinculo.idComum, idGrupoExame: exame.idGrupoExame ?? '',
        dataLancamento, criadoEm: serverTimestamp(), criadoPor: this.auth.currentUser?.uid ?? '' });
      this.registrarLog(tx, { colecao: 'exames', documentoId: id, acao: 'alteracao',
        dadosAntes: snap.data(), dadosDepois: dadosGravados });
    });
  }

  async deleteExame(id: string) {
    await this.validarExame(id);
    return this.excluirComLog('exames', id);
  }
  // Fim

  //// Igreja
  // // Adicionar
  // async addIgrejas(dados: Igrejas) {
  //   const dadosfasRef = collection(this.firestore, 'igrejas');
  //   const docRef = await addDoc(dadosfasRef, dados);

  //   // Atualiza o documento adicionando o ID dentro dele:
  //   await setDoc(docRef, { ...dados, id: docRef.id }, { merge: true });

  //   return docRef;
  // }

  // // Pesquisar
  // getIgrejas() {
  //   const dadosCollection = collection(this.firestore, 'igrejas');
  //   return collectionData(dadosCollection, {
  //     idField: 'id',
  //   }) as Observable<Igrejas[]>;
  // }

  // // Deletar
  // async deleteIgrejas(id: string) {
  //   const dadosDocRef = doc(this.firestore, 'igrejas', id);
  //   return deleteDoc(dadosDocRef);
  // }

  // // Atualizar
  // async updateIgrejas(id: string, dados: Partial<Igrejas>) {
  //   const dadosDocRef = doc(this.firestore, 'igrejas', id);
  //   return updateDoc(dadosDocRef, dados);
  // }

  // IGREJAS

  async addIgrejas(dados: Igrejas) {
    return this.criarComLog<Igrejas>('igrejas', dados);
  }

  getIgrejas(todasNaGestaoGlobal = false): Observable<Igrejas[]> {
    return combineLatest([this.gestao.acesso$, this.contexto.setorAtivo$]).pipe(
      switchMap(([acesso, setor]) =>
        acesso.global && (!setor || todasNaGestaoGlobal)
          ? (collectionData(collection(this.firestore, 'igrejas'), {
              idField: 'id',
            }) as Observable<Igrejas[]>)
          : this.listarPorSetor<Igrejas>('igrejas'),
      ),
    );
  }

  async updateIgrejas(id: string, dados: Partial<Igrejas>) {
    return this.atualizarComLog<Igrejas>('igrejas', id, dados);
  }

  async deleteIgrejas(id: string) {
    return this.excluirComLog('igrejas', id);
  }

  // Fim

  //// Setor
  // // Adicionar
  // async addSetor(dados: Setor) {
  //   const dadosfasRef = collection(this.firestore, 'setores');
  //   const docRef = await addDoc(dadosfasRef, dados);

  //   // Atualiza o documento adicionando o ID dentro dele:
  //   await setDoc(docRef, { ...dados, id: docRef.id }, { merge: true });

  //   return docRef;
  // }

  // // Pesquisar
  // getSetor() {
  //   const dadosCollection = collection(this.firestore, 'setores');
  //   return collectionData(dadosCollection, {
  //     idField: 'id',
  //   }) as Observable<Setor[]>;
  // }

  // // Deletar
  // async deleteSetor(id: string) {
  //   const dadosDocRef = doc(this.firestore, 'setores', id);
  //   return deleteDoc(dadosDocRef);
  // }

  // // Atualizar
  // async updateSetor(id: string, dados: Partial<Setor>) {
  //   const dadosDocRef = doc(this.firestore, 'setores', id);
  //   return updateDoc(dadosDocRef, dados);
  // }

  // SETORES

  async addSetor(dados: Setor) {
    const global = this.authService.globalAutorizado;
    dados = { ...dados, nomeCidade: dados.nomeCidade.trim(), estado: dados.estado.trim() };
    const indice = this.indiceCidadeSetor(dados);
    if (global) {
      const ref = doc(collection(this.firestore, 'setores'));
      const registro = { ...dados, id: ref.id };
      const batch = writeBatch(this.firestore);
      batch.set(ref, registro);
      batch.set(indice, { setores: arrayUnion(ref.id) }, { merge: true });
      this.registrarLog(batch, { colecao: 'setores', documentoId: ref.id, acao: 'cadastro', dadosDepois: registro });
      await batch.commit();
      return ref;
    }
    const uid = this.auth.currentUser?.uid;
    if (!uid || this.authService.usuario?.perfil !== 'gestor')
      throw new Error('Cadastro de setor não autorizado.');
    const ref = doc(collection(this.firestore, 'setores'));
    const usuario = doc(this.firestore, 'usuarios', uid);
    await runTransaction(this.firestore, async tx => {
      const snap = await tx.get(usuario);
      const u = snap.data();
      if (!u || u['perfil'] !== 'gestor' || u['desativado'] === true)
        throw new Error('Gestor não autorizado.');
      const ids: string[] = u['idSetores'] || [];
      if (!ids.length) throw new Error('Gestor sem vínculos válidos.');
      const registro = { ...dados, id: ref.id };
      tx.set(ref, registro);
      tx.set(indice, { setores: arrayUnion(ref.id) }, { merge: true });
      tx.update(usuario, { idSetores: [...ids, ref.id] });
      this.registrarLog(tx, { colecao: 'setores', documentoId: ref.id,
        acao: 'cadastro', dadosDepois: registro });
    });
    return ref;
  }

  getSetor(): Observable<Setor[]> { return this.contexto.setores$; }

  private indiceCidadeSetor(dados: { nomeCidade: string; estado: string }) {
    const cidade = `${dados.nomeCidade.trim()} - ${dados.estado.trim()}`;
    if (!dados.nomeCidade.trim() || !dados.estado.trim() || cidade.length > 150 || cidade.includes('/'))
      throw new Error('Cidade ou UF inválida.');
    return doc(this.firestore, 'cidadesGabaritos', cidade);
  }

  async updateSetor(id: string, dados: Partial<Setor>) {
    const ref = doc(this.firestore, 'setores', id);
    await runTransaction(this.firestore, async tx => {
      const snap = await tx.get(ref);
      if (!snap.exists()) throw new Error('Setor inexistente.');
      const antes = snap.data() as Setor;
      const depois = { ...antes, ...dados, nomeCidade: (dados.nomeCidade ?? antes.nomeCidade).trim(), estado: (dados.estado ?? antes.estado).trim() };
      const origem = this.indiceCidadeSetor(antes), destino = this.indiceCidadeSetor(depois);
      if (origem.path !== destino.path) {
        if (!this.authService.globalAutorizado) throw new Error('Apenas a gestão global pode alterar a cidade ou UF.');
        tx.set(origem, { setores: arrayRemove(id) }, { merge:true });
        tx.set(destino, { setores: arrayUnion(id) }, { merge:true });
      }
      const patch = { ...dados, nomeCidade: depois.nomeCidade, estado: depois.estado };
      tx.update(ref, patch);
      this.registrarLog(tx, { colecao:'setores', documentoId:id, acao:'alteracao', dadosAntes:antes, dadosDepois:patch });
    });
  }

  async deleteSetor(id: string) {
    const ref = doc(this.firestore, 'setores', id);
    await runTransaction(this.firestore, async tx => {
      const snap = await tx.get(ref);
      if (!snap.exists()) throw new Error('Setor inexistente.');
      const antes = snap.data() as Setor;
      tx.set(this.indiceCidadeSetor(antes), { setores: arrayRemove(id) }, { merge:true });
      tx.delete(ref);
      this.registrarLog(tx, { colecao:'setores', documentoId:id, acao:'exclusao', dadosAntes:antes });
    });
  }

  // Fim

  //// Instrumentos
  // // Adicionar
  // async addInstrumento(dados: Instrumentos) {
  //   const dadosfasRef = collection(this.firestore, 'instrumentos');
  //   const docRef = await addDoc(dadosfasRef, dados);

  //   // Atualiza o documento adicionando o ID dentro dele:
  //   await setDoc(docRef, { ...dados, id: docRef.id }, { merge: true });

  //   return docRef;
  // }

  // // Pesquisar
  // getInstrumento() {
  //   const dadosCollection = collection(this.firestore, 'instrumentos');
  //   return collectionData(dadosCollection, {
  //     idField: 'id',
  //   }) as Observable<Instrumentos[]>;
  // }

  // // Deletar
  // async deleteInstrumento(id: string) {
  //   const dadosDocRef = doc(this.firestore, 'instrumentos', id);
  //   return deleteDoc(dadosDocRef);
  // }

  // // Atualizar
  // async updateInstrumento(id: string, dados: Partial<Instrumentos>) {
  //   const dadosDocRef = doc(this.firestore, 'instrumentos', id);
  //   return updateDoc(dadosDocRef, dados);
  // }

  // INSTRUMENTOS

  async addInstrumento(dados: Instrumentos) {
    return this.criarComLog<Instrumentos>('instrumentos', dados);
  }

  getInstrumento() {
    const dadosCollection = collection(this.firestore, 'instrumentos');
    return collectionData(dadosCollection, {
      idField: 'id',
    }) as Observable<Instrumentos[]>;
  }

  async updateInstrumento(id: string, dados: Partial<Instrumentos>) {
    return this.atualizarComLog<Instrumentos>('instrumentos', id, dados);
  }

  async deleteInstrumento(id: string) {
    return this.excluirComLog('instrumentos', id);
  }

  // Fim

  //// Candidato
  //  // CANDIDATOS

  async addCandidato(dados: Candidatos) {
    return this.criarComLog<Candidatos>('candidatos', {
      ...dados,
      desativado: false,
    });
  }

  getCandidato(): Observable<Candidatos[]> {
    return this.listarPorSetor<Candidatos>('candidatos');
  }

  async updateCandidato(id: string, dados: Partial<Candidatos>) {
    return this.atualizarComLog<Candidatos>('candidatos', id, dados);
  }

  async deleteCandidato(id: string) {
    return this.excluirComLog('candidatos', id);
  }
  // Fim

  //// Acessos
  // // Pesquisar
  // getAcessos() {
  //   const dadosCollection = collection(this.firestore, 'usuarios');
  //   return collectionData(dadosCollection, {
  //     idField: 'id',
  //   }) as Observable<Candidatos[]>;
  // }

  // // Deletar
  // async deleteAcessos(id: string) {
  //   const dadosDocRef = doc(this.firestore, 'usuarios', id);
  //   return deleteDoc(dadosDocRef);
  // }

  // // Atualizar
  // async updateAcessos(id: string, dados: Partial<Candidatos>) {
  //   const dadosDocRef = doc(this.firestore, 'usuarios', id);
  //   return updateDoc(dadosDocRef, dados);
  // }

  // USUÁRIOS / ACESSOS

  getAcessos() {
    return this.authService
      .getUsuario()
      .pipe(map((usuarios) => usuarios.map((u) => ({ ...u, id: u.uid }))));
  }

  async updateAcessos(id: string, dados: Partial<any>) {
    return this.atualizarComLog<any>('usuarios', id, dados);
  }

  async deleteAcessos(id: string) {
    return this.excluirComLog('usuarios', id);
  }
  // Fim

  // LOGS

  getLogs(): Observable<LogSistema[]> {
    return this.gestao.acesso$.pipe(
      switchMap((acesso) =>
        acesso.global
          ? (collectionData(collection(this.firestore, 'logs'), {
              idField: 'id',
            }) as Observable<LogSistema[]>)
          : this.listarPorSetor<LogSistema>('logs'),
      ),
      map((logs) =>
        [...logs].sort(
          (a, b) =>
            (b.dataHora?.toMillis?.() ?? 0) - (a.dataHora?.toMillis?.() ?? 0),
        ),
      ),
    );
  }
}
