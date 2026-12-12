import { Injectable } from '@angular/core';
import {
  ActivatedRouteSnapshot,
  CanActivate,
  Router,
} from '@angular/router';
import { combineLatest, from, map, of, switchMap, take } from 'rxjs';
import { GestaoGlobalService } from '../services/gestao-global.service';
import { Acessos, AuthService, PermissoesCRUD } from '../services/auth.service';

@Injectable({ providedIn: 'root' })
export class PermissaoGuard implements CanActivate {
  constructor(
    private auth: AuthService,
    private router: Router,
    private gestao: GestaoGlobalService,
  ) { }

  canActivate(route: ActivatedRouteSnapshot) {
    const tabela = route.data['tabela'] as keyof Acessos;
    const tipo = (route.data['tipo'] || 'read') as keyof PermissoesCRUD;
    return from(this.auth.aguardarAuth()).pipe(
      switchMap((user) => {
        if (!user) {
          return of(this.router.parseUrl('/login'));
        }

        return combineLatest([this.auth.currentUserData$, this.gestao.acesso$]).pipe(
          take(1),
          map(([usuario, acesso]) => {
            // console.log('ROTA:', route.routeConfig?.path);
            // console.log('TABELA:', tabela);
            // console.log('TIPO:', tipo);
            // console.log('USUARIO:', usuario);
            // console.log('ACESSO:', usuario.acessos?.[tabela]);
            if (!usuario) {
              return this.router.parseUrl('/login');
            }

            if (tabela === 'relatorioGabaritos') {
              const podeLer = usuario.acessos?.relatorioGabaritos?.read === true;
              const podeLerExames = acesso.global || usuario.perfil === 'gestor' || usuario.acessos?.exames?.read === true;
              return tipo === 'read' && podeLer && podeLerExames ? true : this.router.parseUrl('/sem-permissao');
            }
            if (tabela === 'gabaritos') {
              const p = usuario.acessos?.gabaritos;
              return p?.read === true && p?.[tipo] === true ? true : this.router.parseUrl('/sem-permissao');
            }
            if (acesso.global || usuario.perfil === 'gestor') {
              return true;
            }

            if (usuario.acessos?.[tabela]?.[tipo] === true) {
              return true;
            }

            return this.router.parseUrl('/sem-permissao');
          }),
        );
      }),
    );
  }
}
