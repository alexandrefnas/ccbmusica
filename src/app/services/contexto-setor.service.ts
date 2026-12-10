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
  get idSetor(): string | null {
    return this.ativo.value;
  }

  get setoresAutorizados(): string[] {
    const u = this.usuario;
    if (!u) return [];
    if (this.restritoComum)
      return [
        ...new Set([
          ...(u.idSetor && u.idComum ? [u.idSetor] : []),
          ...Object.keys(u.igrejasPorSetor ?? {}).filter(
            (id) => !!u.igrejasPorSetor?.[id],
          ),
        ]),
      ];
    if (!['gestor', 'regional', 'secretario'].includes(u.perfil)) return [];
    return [
      ...new Set(
        u.idSetores?.length ? u.idSetores : u.idSetor ? [u.idSetor] : [],
      ),
    ];
  }
  get podeSelecionar(): boolean {
    return (
      this.global ||
      this.usuario?.perfil === 'gestor' ||
      this.setoresAutorizados.length > 1
    );
  }
  get restritoComum(): boolean {
    return (
      !this.global &&
      ['encarregado', 'instrutor'].includes(this.usuario?.perfil ?? '')
    );
  }
  get idComum(): string | null {
    return this.igrejaDoSetor(this.idSetor);
  }

  igrejaDoSetor(setor: string | null): string | null {
    const u = this.usuario;

    if (!this.restritoComum || !u || !setor) return null;

    return (
      u.igrejasPorSetor?.[setor] ||
      (setor === u.idSetor ? u.idComum : null) ||
      null
    );
  }

  constructor() {
    combineLatest([
      this.auth.getUsuarioAtualObservable(),
      this.gestao.acesso$,
    ]).subscribe(([usuario, acesso]) => {
      this.usuario = usuario ?? null;
      this.global = acesso.global;
      const chave = usuario?.uid ? `ccbmusica:setor:${usuario.uid}` : '';
      if (chave !== this.chave) {
        if (this.chave) sessionStorage.removeItem(this.chave);
        this.chave = chave;
        this.ativo.next(null);
      }
      const salvo = chave ? sessionStorage.getItem(chave) : null;
      const operacional =
        !this.podeSelecionar && this.setoresAutorizados.length === 1;
      const candidato =
        salvo ||
        (operacional && !this.global ? this.setoresAutorizados[0] : null);
      if (candidato && this.podeEntrar(candidato)) this.entrar(candidato);
      else this.sair();
    });
  }

  podeEntrar(idSetor: string): boolean {
    if (!idSetor || !this.usuario) return false;
    if (this.global) return true;
    return this.setoresAutorizados.includes(idSetor);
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
