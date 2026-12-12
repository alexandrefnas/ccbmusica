import { contextoSetorGuard } from './guards/contexto-setor.guard';
import { Routes } from '@angular/router';
import { AuthGuard } from './guards/auth.guard';
import { loginGuard } from './guards/login.guard';
import { PermissaoGuard } from './guards/permissao.guard';
import { AuthResolver } from './guards/auth.resolver';

export const routes: Routes = [
  {
    path: '',
    resolve: { authReady: AuthResolver }, // resolver na raiz
    children: [
      { path: '', redirectTo: 'login', pathMatch: 'full' },
      {
        path: 'login',
        loadComponent: () =>
          import('./pages/login/login.component').then((m) => m.LoginComponent),
        canActivate: [loginGuard],
      },
      {
        path: 'home',
        loadComponent: () =>
          import('./pages/dashboard/dashboard.component').then((m) => m.DashboardComponent),
        canActivate: [AuthGuard],
      },
      {
        path: 'setor',
        loadComponent: () =>
          import('./pages/configuracoes/setor/setor.component').then(
            (m) => m.SetorComponent,
          ),
        canActivate: [PermissaoGuard],
        data: { tabela: 'setores', tipo: 'read' },
      },
      {
        path: 'instrumento',
        loadComponent: () =>
          import('./pages/configuracoes/instrumentos/instrumentos.component').then(
            (m) => m.InstrumentosComponent,
          ),
        canActivate: [PermissaoGuard],
        data: { tabela: 'instrumentos', tipo: 'read' },
      },
      {
        path: 'criterios',
        loadComponent: () =>
          import('./pages/configuracoes/criterios/criterios.component').then(
            (m) => m.CriteriosComponent,
          ),
        canActivate: [PermissaoGuard, contextoSetorGuard],
        data: { tabela: 'criterios', tipo: 'read' },
      },
      {
        path: 'igrejas',
        loadComponent: () =>
          import('./pages/configuracoes/igrejas/igrejas.component').then(
            (m) => m.IgrejasComponent,
          ),
        canActivate: [PermissaoGuard],
        data: { tabela: 'igrejas', tipo: 'read' },
      },
      {
        path: 'usuarios',
        loadComponent: () =>
          import('./pages/configuracoes/usuarios/usuarios.component').then(
            (m) => m.UsuariosComponent,
          ),
        canActivate: [PermissaoGuard, contextoSetorGuard],
        data: { tabela: 'usuarios', tipo: 'read', permiteGestaoGlobal: true },
      },
      {
        path: 'alunos',
        loadComponent: () =>
          import('./pages/cadastros/alunos/alunos.component').then(
            (m) => m.AlunosComponent,
          ),
        canActivate: [PermissaoGuard, contextoSetorGuard],
        data: { tabela: 'candidatos', tipo: 'read' },
      },
      {
        path: 'semestres',
        loadComponent: () =>
          import('./pages/cadastros/semestres/semestres.component').then(
            (m) => m.SemestresComponent,
          ),
        canActivate: [PermissaoGuard, contextoSetorGuard],
        data: { tabela: 'grupoExames', tipo: 'read' },
      },
      {
        path: 'exames',
        loadComponent: () =>
          import('./pages/exames/exames/exames.component').then(
            (m) => m.ExamesComponent,
          ),
        canActivate: [PermissaoGuard, contextoSetorGuard],
        data: { tabela: 'exames', tipo: 'read' },
      },
      {
        path: 'solicitacao',
        loadComponent: () =>
          import('./pages/exames/solicitacao/solicitacao.component').then(
            (m) => m.SolicitacaoComponent,
          ),
        canActivate: [PermissaoGuard, contextoSetorGuard],
        data: { tabela: 'solicitacoes', tipo: 'read' },
      },
      {
        path: 'relatorio-grupo-exame',
        loadComponent: () =>
          import('./pages/relatorios/relatorio-grupo-exame/relatorio-grupo-exame.component').then(
            (m) => m.RelatorioGrupoExameComponent,
          ),
        canActivate: [PermissaoGuard, contextoSetorGuard],
        data: { tabela: 'exames', tipo: 'read' },
      },
      {
        path: 'relatorio-notas-grupo-exame',
        loadComponent: () =>
          import('./pages/relatorios/relatorio-notas-grupo-exame/relatorio-notas-grupo-exame.component').then(
            (m) => m.RelatorioNotasGrupoExameComponent,
          ),
        canActivate: [PermissaoGuard, contextoSetorGuard],
        data: { tabela: 'exames', tipo: 'read' },
      },
      {
        path: 'as',
        loadComponent: () =>
          import('./pages/configuracoes/alterar-senha/alterar-senha.component').then(
            (m) => m.AlterarSenhaComponent,
          ),
        canActivate: [AuthGuard],
      },
      {
        path: 'logs-sistema',
        loadComponent: () =>
          import('./pages/logs-sistema/logs-sistema.component').then(
            (m) => m.LogsSistemaComponent,
          ),
        canActivate: [PermissaoGuard],
        data: {
          tabela: 'logs',
          tipo: 'read',
        },
      },
      {
        path: 'sem-permissao',
        loadComponent: () =>
          import('./pages/sem-permissao/sem-permissao.component').then(
            (m) => m.SemPermissaoComponent,
          ),
      },
      {
        path: 'gestores',
        redirectTo: 'usuarios',
        pathMatch: 'full',
      },
      {
        path: 'selecionar-setor',
        loadComponent: () => import('./pages/selecao-setor.component').then(m => m.SelecaoSetorComponent),
        canActivate: [AuthGuard],
      },
      {
        path: 'relatorio-gabaritos',
        loadComponent: () => import('./pages/relatorios/relatorio-gabaritos.component').then(m => m.RelatorioGabaritosComponent),
        canActivate: [PermissaoGuard, contextoSetorGuard],
        data: { tabela: 'relatorioGabaritos', tipo: 'read' },
      },
      {
        path: 'gabaritos-oficiais',
        loadComponent: () => import('./pages/configuracoes/gabaritos-oficiais/gabaritos-oficiais.component').then(m => m.GabaritosOficiaisComponent),
        canActivate: [PermissaoGuard],
        data: { tabela: 'gabaritos', tipo: 'read' },
      },
      { path: '**', redirectTo: 'login' },
    ],
  },
];

// {
//   path: '',
//   redirectTo: 'home',
//   pathMatch: 'full',
// },
// {
//   path: 'login',
//   loadComponent: () =>
//     import('./pages/login/login.component').then((m) => m.LoginComponent),
//   canActivate: [loginGuard], // bloqueia login se já estiver autenticado
// },
// {
//   path: 'home',
//   loadComponent: () =>
//     import('./pages/home/home.component').then((m) => m.HomeComponent),
//   canActivate: [AuthGuard], // exige login
// },
// {
//   path: '**',
//   redirectTo: 'home', // rota inválida leva para home
// },

// import { Routes } from '@angular/router';
// import { AuthGuard } from './guards/auth.guard';
// import { loginGuard } from './guards/login.guard';
// import { PermissaoGuard } from './guards/permissao.guard';

// export const routes: Routes = [
//   // { path: '', redirectTo: 'login', pathMatch: 'full' },
//   {
//     path: '',
//     redirectTo: 'home',
//     pathMatch: 'full',
//   },
//   {
//     path: 'login',
//     loadComponent: () =>
//       import('./pages/login/login.component').then((m) => m.LoginComponent),
//     canActivate: [loginGuard],
//   },

//   {
//     path: 'home',
//     loadComponent: () =>
//       import('./pages/home/home.component').then((m) => m.HomeComponent),
//     canActivate: [AuthGuard],
//   },

//   {
//     path: 'setor',
//     loadComponent: () =>
//       import('./pages/configuracoes/setor/setor.component').then(
//         (m) => m.SetorComponent,
//       ),
//     canActivate: [PermissaoGuard],
//     data: { tabela: 'setores', tipo: 'read' },
//   },

//   {
//     path: 'instrumento',
//     loadComponent: () =>
//       import('./pages/configuracoes/instrumentos/instrumentos.component').then(
//         (m) => m.InstrumentosComponent,
//       ),
//     canActivate: [PermissaoGuard],
//     data: { tabela: 'instrumentos', tipo: 'read' },
//   },

//   {
//     path: 'igrejas',
//     loadComponent: () =>
//       import('./pages/configuracoes/igrejas/igrejas.component').then(
//         (m) => m.IgrejasComponent,
//       ),
//     canActivate: [PermissaoGuard],
//     data: { tabela: 'igrejas', tipo: 'read' },
//   },

//   {
//     path: 'usuarios',
//     loadComponent: () =>
//       import('./pages/configuracoes/usuarios/usuarios.component').then(
//         (m) => m.UsuariosComponent,
//       ),
//     canActivate: [PermissaoGuard],
//     data: { tabela: 'usuarios', tipo: 'read' },
//   },

//   {
//     path: 'alunos',
//     loadComponent: () =>
//       import('./pages/cadastros/alunos/alunos.component').then(
//         (m) => m.AlunosComponent,
//       ),
//     canActivate: [PermissaoGuard],
//     data: { tabela: 'candidatos', tipo: 'read' },
//   },

//   {
//     path: 'exames',
//     loadComponent: () =>
//       import('./pages/exames/exames/exames.component').then(
//         (m) => m.ExamesComponent,
//       ),
//     canActivate: [PermissaoGuard],
//     data: { tabela: 'exames', tipo: 'read' },
//   },

//   {
//     path: 'solicitacao',
//     loadComponent: () =>
//       import('./pages/exames/solicitacao/solicitacao.component').then(
//         (m) => m.SolicitacaoComponent,
//       ),
//     canActivate: [PermissaoGuard],
//     data: { tabela: 'exames', tipo: 'create' },
//   },

//   {
//     path: 'as',
//     loadComponent: () =>
//       import('./pages/configuracoes/alterar-senha/alterar-senha.component').then(
//         (m) => m.AlterarSenhaComponent,
//       ),
//     canActivate: [AuthGuard],
//   },

//   {
//     path: 'sem-permissao',
//     loadComponent: () =>
//       import('./pages/sem-permissao/sem-permissao.component').then(
//         (m) => m.SemPermissaoComponent,
//       ),
//   },
//   // { path: '**', redirectTo: 'login' },
// {
//   path: '**',
//   canActivate: [AuthGuard],
//   loadComponent: () =>
//     import('./pages/home/home.component').then((m) => m.HomeComponent),
// }

// ];
