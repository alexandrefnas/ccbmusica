import { inject, Injectable } from '@angular/core';
import { BehaviorSubject, combineLatest } from 'rxjs';
import { AuthService, Usuarios } from './auth.service';
import { GestaoGlobalService } from './gestao-global.service';

@Injectable({ providedIn: 'root' })
export class ContextoSetorService {
  private auth = inject(AuthService);
  private gestao = inject(GestaoGlobalService);
  private usuario: Usuarios | null = null;
  private global = false;
  private chave = '';
  private ativo = new BehaviorSubject<string | null>(null);
  readonly setorAtivo$ = this.ativo.asObservable();
  get idSetor(): string | null { return this.ativo.value; }

  get restritoComum(): boolean { return !this.global && ['encarregado', 'instrutor'].includes(this.usuario?.perfil ?? ''); }
  get idComum(): string | null { return this.restritoComum ? this.usuario?.idComum || null : null; }

  constructor() {
    combineLatest([this.auth.getUsuarioAtualObservable(), this.gestao.acesso$]).subscribe(([usuario, acesso]) => {
      this.usuario = usuario ?? null;
      this.global = acesso.global;
      const chave = usuario?.uid ? `ccbmusica:setor:${usuario.uid}` : '';
      if (chave !== this.chave) {
        if (this.chave) sessionStorage.removeItem(this.chave);
        this.chave = chave;
        this.ativo.next(null);
      }
      const salvo = chave ? sessionStorage.getItem(chave) : null;
      const operacional = ['regional', 'secretario', 'encarregado', 'instrutor'].includes(usuario?.perfil ?? '');
      const candidato = salvo || (operacional && !this.global ? usuario?.idSetor : null);
      if (candidato && this.podeEntrar(candidato)) this.entrar(candidato);
      else this.sair();
    });
  }

  podeEntrar(idSetor: string): boolean {
    if (!idSetor || !this.usuario) return false;
    if (this.global) return true;
    if (this.usuario.perfil === 'gestor') return this.usuario.idSetores?.includes(idSetor) === true;
    return ['regional', 'secretario', 'encarregado', 'instrutor'].includes(this.usuario.perfil) && this.usuario.idSetor === idSetor;
  }

  entrar(idSetor: string): void {
    if (!this.podeEntrar(idSetor)) throw new Error('Setor nao autorizado.');
    if (this.chave) sessionStorage.setItem(this.chave, idSetor);
    this.ativo.next(idSetor);
  }

  sair(): void {
    if (this.chave) sessionStorage.removeItem(this.chave);
    this.ativo.next(null);
  }
}