import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { Firestore, collection, collectionData, doc, docData } from '@angular/fire/firestore';
import { combineLatest, of, switchMap, map, catchError, tap } from 'rxjs';
import { AuthService } from '../services/auth.service';
import { GestaoGlobalService } from '../services/gestao-global.service';
import { ContextoSetorService } from '../services/contexto-setor.service';

@Component({
  standalone: true,
  imports: [CommonModule],
  template: `
    <main class="selecao">
      <header><div><h2><i class="bi bi-buildings"></i> Selecionar setor</h2><p>Escolha seu ambiente de trabalho.</p></div></header>
      <p *ngIf="erro" role="alert">{{ erro }}</p>
      <ng-container *ngIf="setores$ | async as setores; else carregando">
        <p *ngIf="!setores.length">Nenhum setor autorizado encontrado.</p>
        <section *ngFor="let grupo of setores" class="cidade">
          <h3><i class="bi bi-geo-alt"></i> {{grupo.cidade}}</h3>
          <div class="setores"><button type="button" *ngFor="let setor of grupo.itens" (click)="entrar(setor.id)"><i class="bi bi-building"></i><strong>{{setor.nome}}</strong><i class="bi bi-chevron-right"></i></button></div>
        </section>
      </ng-container>
      <ng-template #carregando>Carregando setores...</ng-template>
    </main>`,
  styles: [`:host{display:block;height:100%;min-height:0;overflow:auto;background:#f5f7fa}.selecao{box-sizing:border-box;max-width:1080px;margin:auto;padding:24px 20px}header{display:flex;align-items:center;justify-content:space-between;gap:12px;border-bottom:1px solid #dce3eb;padding-bottom:16px}h2{font-size:22px;color:#1b4f9c;margin:0}p{margin:6px 0;color:#526477}h3{font-size:14px;color:#40556d;margin:18px 0 8px}.setores{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:8px}.setores button{display:flex;align-items:center;gap:10px;text-align:left;background:white;border:1px solid #ccd7e3;border-radius:7px;padding:12px;color:#194f8f;cursor:pointer;min-height:48px}.setores button strong{flex:1;overflow-wrap:anywhere}.setores button:hover,.setores button:focus-visible{background:#eaf2ff;border-color:#1b4f9c}.sair{background:white;border:1px solid #ccd7e3;border-radius:6px;padding:8px 12px;color:#40556d;cursor:pointer}@media(max-width:480px){.selecao{padding:14px}.setores{grid-template-columns:1fr 1fr}.setores button{padding:8px;gap:6px;font-size:13px}h2{font-size:18px}}`]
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
      const ids: string[] = ['encarregado', 'instrutor'].includes(usuario.perfil) ? [...new Set([...(usuario.idSetor && usuario.idComum ? [usuario.idSetor] : []), ...Object.keys(usuario.igrejasPorSetor ?? {}).filter(id => !!usuario.igrejasPorSetor?.[id])])] : ['gestor', 'regional', 'secretario'].includes(usuario.perfil) ? (usuario.idSetores?.length ? usuario.idSetores : usuario.idSetor ? [usuario.idSetor] : []) : [];
      return ids.length ? combineLatest([...new Set(ids)].map(id => docData(doc(this.db, 'setores', id), { idField: 'id' }))) : of([]);
    }),
    map(setores => setores.filter(s => !!s && typeof s['id'] === 'string').map(s => ({ id: s!['id'] as string, nome: String((s as Record<string, unknown>)['nome'] ?? (s as Record<string, unknown>)['nomeSetor'] ?? (s as Record<string, unknown>)['setor'] ?? s!['id']), cidade: [String((s as Record<string, unknown>)['nomeCidade'] ?? '').trim(), String((s as Record<string, unknown>)['estado'] ?? '').trim()].filter(Boolean).join(' - ') || 'Cidade nao informada' }))),
    tap(lista => {
      if (!this.contexto.podeSelecionar && lista.length === 1) {
        this.contexto.entrar(lista[0].id);
        void this.router.navigateByUrl('/home', { replaceUrl: true });
      }
    }),
    map(lista => [...new Set(lista.map(s => s.cidade))].sort((a,b) => a.localeCompare(b,'pt-BR')).map(cidade => ({ cidade, itens: lista.filter(s => s.cidade === cidade).sort((a,b) => a.nome.localeCompare(b.nome,'pt-BR')) }))),
    catchError(() => { this.erro = 'Nao foi possivel consultar os setores autorizados.'; return of([]); })
  );
  entrar(id: string) {
    try { this.contexto.entrar(id); void this.router.navigateByUrl('/home'); }
    catch { this.erro = 'Setor nao autorizado.'; }
  }
}