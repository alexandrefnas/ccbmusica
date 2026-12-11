import { CommonModule } from '@angular/common';
import { Component, inject } from '@angular/core';
import { Router, RouterModule } from '@angular/router';
import { AuthService, Acessos } from '../../services/auth.service';
import { AppComponent } from '../../app.component';
import { ContextoSetorService } from '../../services/contexto-setor.service';
import { GestaoGlobalService } from '../../services/gestao-global.service';
import { FirestoreService } from '../../services/firestore.service';
import { combineLatest, map, switchMap, of } from 'rxjs';

@Component({ selector: 'tcx-menu', standalone: true, imports: [CommonModule, RouterModule], templateUrl: './menu.component.html', styleUrl: './menu.component.css' })
export class MenuComponent {
  private auth = inject(AuthService);
  private router = inject(Router);
  private appcomp = inject(AppComponent);
  private contexto = inject(ContextoSetorService);
  private gestao = inject(GestaoGlobalService);
  private firestore = inject(FirestoreService);
  cadastros = [
    {
      label: 'Alunos',
      rota: '/alunos',
      tabela: 'candidatos',
      icon: 'bi bi-person-vcard',
    },
    {
      label: 'Grupo Avaliações',
      rota: '/semestres',
      tabela: 'grupoExames',
      icon: 'bi bi-calendar3',
    },
  ];

  manutencao = [
    {
      label: 'Instrumentos',
      rota: '/instrumento',
      tabela: 'instrumentos',
      icon: 'bi bi-music-note-beamed',
    },
    {
      label: 'Critérios',
      rota: '/criterios',
      tabela: 'criterios',
      icon: 'bi bi-list-check',
    },
    {
      label: 'Igrejas',
      rota: '/igrejas',
      tabela: 'igrejas',
      icon: 'bi bi-building',
    },
    {
      label: 'Setores',
      rota: '/setor',
      tabela: 'setores',
      icon: 'bi bi-diagram-3',
    },
    {
      label: 'Usuários',
      rota: '/usuarios',
      tabela: 'usuarios',
      icon: 'bi bi-people',
    },
    {
      label: 'Logs',
      rota: '/logs-sistema',
      tabela: 'logs',
      icon: 'bi bi-key',
    },
  ];

  outros = [
    {
      label: 'Alterar Senha',
      rota: '/as',
      tabela: '',
      icon: 'bi bi-key',
    },
  ];

  relatorios = [
    {
      label: 'Grupo Exames',
      rota: '/relatorio-grupo-exame',
      tabela: 'exames',
      icon: 'bi bi-clipboard-data',
    },
    {
      label: 'Notas Exames',
      rota: '/relatorio-notas-grupo-exame',
      tabela: 'exames',
      icon: 'bi bi-clipboard-data',
    },
  ];

  avaliacoes = [
    {
      label: 'Solicitações',
      rota: '/solicitacao',
      tabela: 'solicitacoes',
      icon: 'bi bi-clipboard-check',
    },
    {
      label: 'Exames',
      rota: '/exames',
      tabela: 'exames',
      icon: 'bi bi-journal-text',
    },
  ];


  readonly menu$ = combineLatest([this.auth.getUsuarioAtualObservable(), this.gestao.acesso$, this.contexto.setorAtivo$]).pipe(
    switchMap(([usuario, acesso, setor]) => {
      const ativo = !!setor && this.contexto.podeEntrar(setor);
      const selecionar = this.contexto.podeSelecionar;
      const filtrar = (itens: typeof this.cadastros) => itens.filter(p => this.auth.temPermissao(p.tabela as keyof Acessos, 'read'));
      const grupos = [
        { titulo: 'Cadastros', itens: ativo ? filtrar(this.cadastros) : [] },
        { titulo: 'Avaliações', itens: ativo ? filtrar(this.avaliacoes) : [] },
        { titulo: 'Relatórios', itens: ativo ? filtrar(this.relatorios) : [] },
        { titulo: 'Configurações', itens: filtrar(this.manutencao.filter(p => ativo ? !['setores', 'instrumentos'].includes(p.tabela) || !selecionar : (acesso.global && ['setores', 'instrumentos', 'igrejas', 'logs'].includes(p.tabela)) || (usuario?.perfil === 'gestor' && p.tabela === 'setores'))) },
        { titulo: 'Gestão', itens: acesso.global ? [...(!ativo ? [{ label: 'Gestores', rota: '/gestores', tabela: '', icon: 'bi bi-shield-lock' }] : []), { label: 'Gabaritos oficiais', rota: '/gabaritos-oficiais', tabela: '', icon: 'bi bi-clipboard-check' }] : [] },
        { titulo: 'Conta', itens: usuario ? this.outros : [] }
      ].filter(g => g.itens.length);
      const base = { ativo, selecionar, grupos, titulo: ativo ? 'Setor ativo' : acesso.global ? 'Gestão global' : 'Setores autorizados' };
      return ativo ? this.firestore.getSetor().pipe(map(setores => ({ ...base, titulo: setores.find(s => s.id === setor)?.nomeSetor || base.titulo }))) : of(base);
    })
  );
  fecharMenuMobile(): void { this.appcomp.fecharMenuMobile(); }
  async sairSetor(): Promise<void> {
    await this.router.navigateByUrl('/home');
    this.contexto.sair();
    this.fecharMenuMobile();
  }
}
