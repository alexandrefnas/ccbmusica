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

  async definirSetores(uid: string, ids: string[]): Promise<void> {
    const setores = [...new Set(ids.filter(Boolean))];
    if (!setores.length) throw new Error('Selecione pelo menos um setor.');
    await runTransaction(this.db, async tx => {
      const atual = this.auth.currentUser?.uid;
      if (!atual || atual === uid) throw new Error('Operação não autorizada.');
      const gestor = await tx.get(this.membro(atual));
      const alvo = await tx.get(this.membro(uid));
      const usuario = await tx.get(doc(this.db, 'usuarios', uid));
      const documentos = await Promise.all(setores.map(id => tx.get(doc(this.db, 'setores', id))));
      if (gestor.data()?.['ativo'] !== true || alvo.exists() || !usuario.exists() || documentos.some(s => !s.exists())) throw new Error('Vínculo não autorizado ou setor inexistente.');
      tx.update(usuario.ref, { perfil: 'gestor', idSetores: setores, idSetor: '', idComum: '' });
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