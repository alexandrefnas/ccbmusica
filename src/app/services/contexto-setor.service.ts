import { inject, Injectable } from '@angular/core';
import { BehaviorSubject, combineLatest, of, switchMap, map, catchError, shareReplay } from 'rxjs';
import { Firestore, collection, collectionData, doc, docData, query, where } from '@angular/fire/firestore';
import type { Setor } from './firestore.service';
import { AuthService, Usuarios } from './auth.service';

@Injectable({ providedIn: 'root' })
export class ContextoSetorService {
  private auth = inject(AuthService);
  private usuario: Usuarios | null = null;
  private global = false;
  private db = inject(Firestore);
  private setores: Setor[] = [];
  private chave = '';
  private uidSetoresCarregados: string | null = null;
  contextoPronto(uid: string): boolean { return this.uidSetoresCarregados === uid && this.auth.usuario?.uid === uid; }
  private ativo = new BehaviorSubject<string | null>(null);
  readonly setorAtivo$ = this.ativo.asObservable();
  get idSetor(): string | null {
    return this.ativo.value;
  }

  get setoresAutorizados(): string[] { return this.setores.map(s => s.id!); }
  get podeSelecionar(): boolean {
    return this.global || this.setoresAutorizados.length > 1 ||
      (this.usuario?.perfil === 'gestor' && (this.usuario.cidadesGabaritos?.length ?? 0) > 0);
  }

  private consultarSetores(u: Usuarios | null, global: boolean) {
    const ref = collection(this.db, 'setores');
    if (!u) return of([] as Setor[]);
    if (global) return collectionData(ref, { idField: 'id' }) as import('rxjs').Observable<Setor[]>;
    const local = ['encarregado','instrutor'].includes(u.perfil);
    const ids = local ? [...new Set([...(u.idSetor && u.idComum ? [u.idSetor] : []), ...Object.keys(u.igrejasPorSetor ?? {}).filter(id => !!u.igrejasPorSetor?.[id])])] :
      ['gestor','regional','secretario'].includes(u.perfil) ? [...new Set(u.idSetores?.length ? u.idSetores : u.idSetor ? [u.idSetor] : [])] : [];
    const fontes = ids.map(id => (docData(doc(ref, id), { idField: 'id' }) as import('rxjs').Observable<Setor | undefined>).pipe(
      map(s => s ? [s] : []), catchError(e => { console.error('Setor indisponível', id, e); return of([] as Setor[]); })));
    // Apenas o novo campo explicitamente autorizado pelas regras V2. Legados
    // continuam limitados aos IDs até a regularização de seus vínculos.
    if (u.perfil === 'gestor' && Array.isArray(u.cidadesGabaritos)) {
      for (const cidade of new Set(u.cidadesGabaritos)) {
        if (typeof cidade !== 'string') continue;
        const i = cidade.lastIndexOf(' - ');
        if (i <= 0 || i + 3 >= cidade.length) continue;
        const q = query(ref, where('nomeCidade','==',cidade.slice(0,i)), where('estado','==',cidade.slice(i+3)));
        fontes.push((collectionData(q, { idField:'id' }) as import('rxjs').Observable<Setor[]>).pipe(
          catchError(e => { console.error('Cidade indisponível', cidade, e); return of([] as Setor[]); })));
      }
    }
    return fontes.length ? combineLatest(fontes).pipe(map(grupos => [...new Map(grupos.flat().filter(s => !!s.id).map(s => [s.id!,s])).values()])) : of([] as Setor[]);
  }

  readonly setores$ = this.auth.getUsuarioAtualObservable().pipe(
    switchMap(usuario => {
      this.usuario = usuario ?? null;
      this.global = !!usuario && this.auth.globalAutorizado;
      this.uidSetoresCarregados = null;
      this.setores = [];
      const chave = usuario?.uid ? `ccbmusica:setor:${usuario.uid}` : '';
      if (chave !== this.chave) {
        if (this.chave) sessionStorage.removeItem(this.chave);
        this.chave = chave;
        this.ativo.next(null);
      }
      return this.consultarSetores(this.usuario, this.global).pipe(
        catchError(e => { console.error('Consulta de setores indisponível', e); return of([] as Setor[]); }));
    }),
    map(setores => {
      this.setores = setores;
      this.uidSetoresCarregados = this.usuario?.uid ?? null;
      const salvo = this.chave ? sessionStorage.getItem(this.chave) : null;
      const candidato = salvo && this.podeEntrar(salvo) && setores.some(s => s.id === salvo) ? salvo :
        !this.podeSelecionar && setores.length === 1 ? setores[0].id! : null;
      if (candidato !== this.ativo.value) {
        if (candidato) this.entrar(candidato); else this.sair();
      } else if (!candidato && this.chave) sessionStorage.removeItem(this.chave);
      return setores;
    }),
    shareReplay({ bufferSize:1, refCount:true }),
  );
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

  constructor() { this.setores$.subscribe(); }

  podeEntrar(idSetor: string): boolean {
    if (!idSetor || !this.usuario?.uid || !this.contextoPronto(this.usuario.uid)) return false;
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
