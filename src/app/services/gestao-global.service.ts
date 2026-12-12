import { inject, Injectable } from '@angular/core';
import { Auth } from '@angular/fire/auth';
import {
  Firestore,
  doc,
  docData,
  collection,
  collectionData,
  runTransaction,
} from '@angular/fire/firestore';
import { authState } from '@angular/fire/auth';
import { cidadesGabaritosDoUsuario, type Usuarios } from './auth.service';
import { catchError, map, of, switchMap, shareReplay } from 'rxjs';

@Injectable({ providedIn: 'root' })
export class GestaoGlobalService {
  private auth = inject(Auth);
  private db = inject(Firestore);
  private config = doc(this.db, 'configuracoes', 'gestaoGlobal');
  private membro(uid: string) {
    return doc(this.db, 'gestoresGlobais', uid);
  }

  readonly acesso$ = authState(this.auth).pipe(
    switchMap((user) =>
      !user
        ? of({ global: false, principal: false })
        : docData(this.membro(user.uid)).pipe(
            switchMap((member) => {
              console.log('[GestaoGlobal] UID:', user.uid);
              console.log('[GestaoGlobal] Membro:', member);

              if (member?.['ativo'] !== true) {
                return of({ global: false, principal: false });
              }

              return docData(this.config).pipe(
                map((config) => {
                  console.log('[GestaoGlobal] Config:', config);

                  return {
                    global: true,
                    principal: config?.['uidPrincipal'] === user.uid,
                  };
                }),
              );
            }),
            catchError((erro) => {
              console.error('[GestaoGlobal]', erro);
              return of({ global: false, principal: false });
            }),
          ),
    ),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  listar() {
    return collectionData(collection(this.db, 'gestoresGlobais'), {
      idField: 'uid',
    });
  }

  async definirSetores(uid: string, ids: string[], igrejas: Record<string, string> = {}, cidades?: string[], original?: Usuarios): Promise<void> {
    const setores = [...new Set(ids.filter(Boolean))];
    if (!setores.length) throw new Error('Selecione pelo menos um setor.');
    await runTransaction(this.db, async tx => {
      const atual = this.auth.currentUser?.uid;
      if (!atual || atual === uid) throw new Error('Operação não autorizada.');
      const gestor = await tx.get(this.membro(atual));
      const alvo = await tx.get(this.membro(uid));
      const usuario = await tx.get(doc(this.db, 'usuarios', uid));
      const documentos = await Promise.all(setores.map(id => tx.get(doc(this.db, 'setores', id))));
      if (gestor.data()?.['ativo'] !== true || alvo.data()?.['ativo'] === true || !usuario.exists() || documentos.some(s => !s.exists())) throw new Error('Vínculo não autorizado ou setor inexistente.');
      const dados = usuario.data()!;
      const perfil = dados['perfil'];
      if (!['gestor', 'regional', 'secretario', 'encarregado', 'instrutor'].includes(perfil)) throw new Error('Perfil não autorizado para vínculos setoriais.');
      if (original && (original.uid !== uid || perfil !== original.perfil || (dados['cidadeGabaritos'] ?? '') !== (original.cidadeGabaritos ?? '') ||
          JSON.stringify(dados['cidadesGabaritos'] ?? null) !== JSON.stringify(original.cidadesGabaritos ?? null) ||
          (dados['idSetor'] ?? '') !== (original.idSetor ?? '') || JSON.stringify(dados['idSetores'] ?? []) !== JSON.stringify(original.idSetores ?? []) ||
          JSON.stringify(dados['igrejasPorSetor'] ?? {}) !== JSON.stringify(original.igrejasPorSetor ?? {}) || (dados['idComum'] ?? '') !== (original.idComum ?? ''))) {
        throw new Error('Vínculos alterados em outra sessão. Atualize a lista.');
      }
      const municipios = [...new Set(cidades ?? cidadesGabaritosDoUsuario(dados as Usuarios))].sort();
      if (municipios.length && perfil !== 'gestor') throw new Error('Responsabilidade municipal restrita a gestores.');
      for (const municipio of municipios) {
        if (typeof municipio !== 'string' || !municipio || municipio.length > 150 || municipio.includes('/') || municipio === '.' || municipio === '..') throw new Error('Responsabilidade municipal inválida.');
        const cadastro = await tx.get(doc(this.db, 'cidadesGabaritos', municipio));
        const idsCidade = cadastro.data()?.['setores'];
        const idsReais = documentos.filter(s => {
          const d = s.data();
          return typeof d?.['nomeCidade'] === 'string' && typeof d?.['estado'] === 'string' && !!d['nomeCidade'].trim() && !!d['estado'].trim() &&
            `${d['nomeCidade'].trim()} - ${d['estado'].trim()}` === municipio;
        }).map(s => s.id);
        if (!Array.isArray(idsCidade) || !idsCidade.length || idsCidade.length !== idsReais.length || !idsCidade.every(id => idsReais.includes(id))) {
          throw new Error('Confira todos os setores de ' + municipio + ' antes de salvar.');
        }
      }
      const local = ['encarregado', 'instrutor'].includes(perfil);
      const principal = dados['idSetor'] || '';
      const idSetor = setores.includes(principal) ? principal : setores[0];
      const mapa: Record<string, string> = {};
      if (local) {
        for (const setor of setores) {
          const igreja = igrejas[setor];
          if (!igreja) throw new Error('Selecione uma igreja para cada setor.');
          const registro = await tx.get(doc(this.db, 'igrejas', igreja));
          if (!registro.exists() || registro.data()['idSetor'] !== setor) throw new Error('Igreja incompatível com o setor.');
          mapa[setor] = igreja;
        }
      }
      tx.update(usuario.ref, { idSetores: setores, idSetor, igrejasPorSetor: mapa, idComum: local ? mapa[idSetor] : '',
        cidadesGabaritos: municipios, cidadeGabaritos: '' });
    });
  }

  async promoverGestor(uid: string): Promise<void> {
    await runTransaction(this.db, async tx => {
      const atual = this.auth.currentUser?.uid;
      if (!atual || atual === uid) throw new Error('Operação não autorizada.');
      const gestor = await tx.get(this.membro(atual));
      const alvo = await tx.get(this.membro(uid));
      const usuario = await tx.get(doc(this.db, 'usuarios', uid));
      const dados = usuario.data();
      if (gestor.data()?.['ativo'] !== true || alvo.data()?.['ativo'] === true || !dados || dados['desativado'] === true || !['regional','secretario','encarregado','instrutor'].includes(dados['perfil'])) throw new Error('Promoção não autorizada.');
      const ids: string[] = [...new Set<string>(dados['idSetores']?.length ? dados['idSetores'] : dados['idSetor'] ? [dados['idSetor']] : [])];
      if (!ids.length) throw new Error('Usuário sem setor autorizado.');
      const setores = await Promise.all(ids.map(id => tx.get(doc(this.db, 'setores', id))));
      if (setores.some(s => !s.exists())) throw new Error('Setor inexistente.');
      tx.update(usuario.ref, { perfilAnteriorGestor: dados['perfil'], igrejasAnterioresGestor: dados['igrejasPorSetor'] ?? {}, comumAnteriorGestor: dados['idComum'] ?? '', setorAnteriorGestor: dados['idSetor'] ?? '', perfil: 'gestor', idSetores: ids, idSetor: ids.includes(dados['idSetor']) ? dados['idSetor'] : ids[0], idComum: '', igrejasPorSetor: {} });
    });
  }

  async removerGestor(uid: string, igrejas: Record<string, string> = {}): Promise<void> {
    await runTransaction(this.db, async tx => {
      const atual = this.auth.currentUser?.uid;
      if (!atual || atual === uid) throw new Error('Operação não autorizada.');
      const gestor = await tx.get(this.membro(atual));
      const alvo = await tx.get(this.membro(uid));
      const usuario = await tx.get(doc(this.db, 'usuarios', uid));
      const dados = usuario.data();
      if (gestor.data()?.['ativo'] !== true || alvo.data()?.['ativo'] === true || !dados || dados['perfil'] !== 'gestor') throw new Error('Operação não autorizada.');
      const perfil = dados['perfilAnteriorGestor'];
      if (!['regional','secretario','encarregado','instrutor'].includes(perfil)) throw new Error('Perfil anterior não registrado.');
      const ids: string[] = dados['idSetores'] ?? [];
      if (!ids.length) throw new Error('Usuário sem setor autorizado.');
      const idSetor = ids.includes(dados['idSetor']) ? dados['idSetor'] : ids[0];
      const local = ['encarregado','instrutor'].includes(perfil);
      const mapa: Record<string, string> = {};
      if (local) {
        for (const setor of ids) {
          const igreja = igrejas[setor] || dados['igrejasAnterioresGestor']?.[setor] || (setor === dados['setorAnteriorGestor'] ? dados['comumAnteriorGestor'] : '');
          if (!igreja) throw new Error('Selecione uma igreja para cada setor.');
          const registro = await tx.get(doc(this.db, 'igrejas', igreja));
          if (!registro.exists() || registro.data()['idSetor'] !== setor) throw new Error('Igreja incompatível com o setor.');
          mapa[setor] = igreja;
        }
      }
      tx.update(usuario.ref, { perfil, idSetor, idComum: local ? mapa[idSetor] : '', igrejasPorSetor: mapa, perfilAnteriorGestor: '', igrejasAnterioresGestor: {}, comumAnteriorGestor: '', setorAnteriorGestor: '', cidadeGabaritos: '', cidadesGabaritos: [] });
    });
  }

  async definirAcesso(uid: string, ativo: boolean): Promise<void> {
    await runTransaction(this.db, async (tx) => {
      const config = await tx.get(this.config);
      const usuario = await tx.get(doc(this.db, 'usuarios', uid));
      if (
        !config.exists() ||
        config.data()['uidPrincipal'] !== this.auth.currentUser?.uid
      )
        throw new Error('Sem autorizacao.');
      if (!usuario.exists()) throw new Error('Usuario inexistente.');
      if (!ativo && config.data()['uidPrincipal'] === uid)
        throw new Error('Transfira a titularidade primeiro.');
      tx.set(this.membro(uid), { ativo });
    });
  }

  async transferirTitularidade(
    uid: string,
    manterAnterior: boolean,
  ): Promise<void> {
    await runTransaction(this.db, async (tx) => {
      const config = await tx.get(this.config);
      const anterior = this.auth.currentUser?.uid;
      const destino = await tx.get(this.membro(uid));
      if (
        !anterior ||
        !config.exists() ||
        config.data()['uidPrincipal'] !== anterior
      )
        throw new Error('Sem autorizacao.');
      if (uid === anterior || destino.data()?.['ativo'] !== true)
        throw new Error('Selecione outro gestor global ativo.');
      tx.update(this.config, { uidPrincipal: uid });
      if (!manterAnterior) tx.set(this.membro(anterior), { ativo: false });
    });
  }
}
