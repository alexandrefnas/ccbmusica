import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AuthService, Usuarios } from '../../services/auth.service';
import { GestaoGlobalService } from '../../services/gestao-global.service';
import { FirestoreService } from '../../services/firestore.service';
import { combineLatest, map, switchMap, of, catchError } from 'rxjs';
@Component({
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './gestores.component.html',
  styleUrl: './gestores.component.css',
})
export class GestoresComponent {
  private auth = inject(AuthService);
  private gestao = inject(GestaoGlobalService);
  private firestore = inject(FirestoreService);
  busca = '';
  selecionado: Usuarios | null = null;
  vinculos: string[] = [];
  ocupado = false;
  mensagem = '';
  manterAnterior = true;
  perfil = '';
  setor = '';
  readonly perfis = [
    'admin',
    'gestor',
    'regional',
    'secretario',
    'encarregado',
    'instrutor',
  ];
  // Escritas liberadas somente na etapa de publicacao coordenada das regras.
  readonly escritaLiberada = true;
  readonly dados$ = this.gestao.acesso$.pipe(
    switchMap((acesso) =>
      acesso.global
        ? combineLatest([
            this.auth.getUsuario(),
            this.firestore.getSetor(),
            this.gestao.listar().pipe(
              map((membros) => ({ membros, erro: false })),
              catchError(() => of({ membros: [], erro: true })),
            ),
          ]).pipe(
            map(([usuarios, setores, resultado]) => ({
              acesso,
              usuarios: [...usuarios].sort((a, b) =>
                (a.nome || '').localeCompare(b.nome || '', 'pt-BR'),
              ),
              setores,
              ...resultado,
            })),
          )
        : of(null),
    ),
  );
  editarVinculos(u: Usuarios): void {
    this.selecionado = u;
    this.vinculos = [
      ...(u.idSetores?.length ? u.idSetores : u.idSetor ? [u.idSetor] : []),
    ];
    this.mensagem = '';
  }
  alternar(id: string, marcado: boolean): void {
    this.vinculos = marcado
      ? [...new Set([...this.vinculos, id])]
      : this.vinculos.filter((s) => s !== id);
  }
  async executar(acao: () => Promise<void>): Promise<void> {
    if (!this.escritaLiberada || this.ocupado) return;
    this.ocupado = true;
    this.mensagem = '';
    try {
      await acao();
      this.selecionado = null;
      this.mensagem = 'Alteração concluída.';
    } catch (e) {
      this.mensagem = e instanceof Error ? e.message : 'Falha na alteração.';
    } finally {
      this.ocupado = false;
    }
  }
  salvarVinculos(): void {
    const uid = this.selecionado?.uid;
    if (!uid || !this.vinculos.length || !this.escritaLiberada) return;
    if (confirm('Confirmar perfil gestor e setores selecionados?'))
      void this.executar(() => this.gestao.definirSetores(uid, this.vinculos));
  }
  alterarGlobal(uid: string, ativo: boolean): void {
    if (
      this.escritaLiberada &&
      confirm(ativo ? 'Autorizar acesso global?' : 'Revogar acesso global?')
    )
      void this.executar(() => this.gestao.definirAcesso(uid, ativo));
  }
  transferir(uid: string): void {
    if (
      this.escritaLiberada &&
      confirm('Transferir definitivamente a titularidade para este usuário?')
    )
      void this.executar(() =>
        this.gestao.transferirTitularidade(uid, this.manterAnterior),
      );
  }
  corresponde(u: import('../../services/auth.service').Usuarios): boolean {
    const normalizar = (v: string) =>
      v
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
    return (
      normalizar((u.nome || '') + ' ' + (u.email || '')).includes(
        normalizar(this.busca.trim()),
      ) &&
      (!this.perfil || u.perfil === this.perfil) &&
      (!this.setor ||
        u.idSetor === this.setor ||
        u.idSetores?.includes(this.setor) === true)
    );
  }
  limpar(): void {
    this.busca = '';
    this.perfil = '';
    this.setor = '';
  }
  global(uid: string | undefined, membros: Record<string, unknown>[]): boolean {
    return (
      !!uid && membros.some((m) => m['uid'] === uid && m['ativo'] === true)
    );
  }
  titular(uid: string | undefined, acesso: { principal: boolean }): boolean {
    return !!uid && acesso.principal && uid === this.auth.usuario?.uid;
  }
}
