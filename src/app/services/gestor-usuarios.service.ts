import { Injectable, isDevMode } from '@angular/core';
import { getApp } from 'firebase/app';
import { connectFunctionsEmulator, getFunctions, httpsCallable } from 'firebase/functions';

type AcessosGestor = Record<string, {
  read: boolean;
  create: boolean;
  update: boolean;
  delete: boolean;
}>;
type CriarGestorDados = {
  nome: string;
  email: string;
  senha: string;
  idSetores: string[];
  acessos?: AcessosGestor;
};

type AtualizarGestorDados = {
  uid: string;
  nome: string;
  idSetores: string[];
  acessos?: AcessosGestor;
};

@Injectable({ providedIn: 'root' })
export class GestorUsuariosService {
  private conectadoAoEmulador = false;

  // Protecao adicional: projeto DEMO, localhost e compilacao de desenvolvimento.
  get permitidoNoEmulador(): boolean {
    if (!isDevMode() || typeof window === 'undefined') return false;
    if (!['localhost', '127.0.0.1'].includes(window.location.hostname)) return false;
    try {
      return getApp().options.projectId === 'demo-ccbmusica-gestor-5e2c';
    } catch {
      return false;
    }
  }

  private funcoesLocais() {
    if (!this.permitidoNoEmulador) {
      throw new Error('Gestores: operacao permitida somente com Firebase DEMO e Functions Emulator.');
    }
    const funcoes = getFunctions(getApp(), 'us-central1');
    if (!this.conectadoAoEmulador) {
      connectFunctionsEmulator(funcoes, '127.0.0.1', 5002);
      this.conectadoAoEmulador = true;
    }
    return funcoes;
  }

  async criarGestor(dados: CriarGestorDados): Promise<{ uid: string }> {
    const chamada = httpsCallable<CriarGestorDados, { uid: string }>(this.funcoesLocais(), 'criarGestor');
    return (await chamada(dados)).data;
  }

  async atualizarGestor(dados: AtualizarGestorDados): Promise<{ uid: string }> {
    const chamada = httpsCallable<AtualizarGestorDados, { uid: string }>(this.funcoesLocais(), 'atualizarGestor');
    return (await chamada(dados)).data;
  }
}
