import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { Firestore, collection, collectionData, doc, docData } from '@angular/fire/firestore';
import { combineLatest, of, switchMap, map, catchError } from 'rxjs';
import { AuthService } from '../services/auth.service';
import { GestaoGlobalService } from '../services/gestao-global.service';
import { ContextoSetorService } from '../services/contexto-setor.service';

@Component({
  standalone: true,
  imports: [CommonModule],
  template: `
    <main class="selecao">
      <h2>Selecionar setor</h2>
      <p>Escolha o setor em que deseja trabalhar.</p>
      <p *ngIf="erro" role="alert">{{ erro }}</p>
      <ng-container *ngIf="setores$ | async as setores; else carregando">
        <p *ngIf="!setores.length">Nenhum setor autorizado encontrado.</p>
        <div class="setores">
          <button type="button" *ngFor="let setor of setores" (click)="entrar(setor.id)">{{ setor.nome }}</button>
        </div>
      </ng-container>
      <ng-template #carregando>Carregando setores...</ng-template>
      <button type="button" (click)="auth.logout()">Sair do sistema</button>
    </main>`,
  styles: [`.selecao{max-width:960px;margin:24px auto;padding:16px}.setores{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;margin:16px 0}button{padding:12px;cursor:pointer;text-align:left}`]
})
export class SelecaoSetorComponent {
  readonly auth = inject(AuthService);
  private db = inject(Firestore);
  private gestao = inject(GestaoGlobalService);
  private contexto = inject(ContextoSetorService);
  private router = inject(Router);
  erro = '';
  readonly setores$ = combineLatest([this.auth.getUsuarioAtualObservable(), this.gestao.acesso$]).pipe(
    switchMap(([usuario, acesso]) => {
      if (!usuario) return of([]);
      if (acesso.global) return collectionData(collection(this.db, 'setores'), { idField: 'id' });
      const ids: string[] = usuario.perfil === 'gestor' ? (usuario.idSetores ?? []) : (usuario.idSetor ? [usuario.idSetor] : []);
      return ids.length ? combineLatest([...new Set(ids)].map(id => docData(doc(this.db, 'setores', id), { idField: 'id' }))) : of([]);
    }),
    map(setores => setores.filter(s => !!s && typeof s['id'] === 'string').map(s => ({ id: s!['id'] as string, nome: String((s as Record<string, unknown>)['nome'] ?? (s as Record<string, unknown>)['nomeSetor'] ?? (s as Record<string, unknown>)['setor'] ?? s!['id']) }))),
    catchError(() => { this.erro = 'Nao foi possivel consultar os setores autorizados.'; return of([]); })
  );
  entrar(id: string) {
    try { this.contexto.entrar(id); void this.router.navigateByUrl('/home'); }
    catch { this.erro = 'Setor nao autorizado.'; }
  }
}