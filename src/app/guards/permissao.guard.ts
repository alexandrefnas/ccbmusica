import { Injectable } from '@angular/core';
import {
  ActivatedRouteSnapshot,
  CanActivate,
  Router,
} from '@angular/router';
import { Acessos, AuthService, PermissoesCRUD } from '../services/auth.service';

@Injectable({ providedIn: 'root' })
export class PermissaoGuard implements CanActivate {
  constructor(
    private auth: AuthService,
    private router: Router,
  ) { }

  async canActivate(route: ActivatedRouteSnapshot) {
    const tabela = route.data['tabela'] as keyof Acessos;
    const tipo = (route.data['tipo'] || 'read') as keyof PermissoesCRUD;
    const user = await this.auth.aguardarAuth();
    if (!user) return this.router.parseUrl('/login');
    try {
      const usuario = await this.auth.aguardarSessao(user.uid);
      if (!usuario) return this.router.parseUrl('/sem-permissao');
      const permitido = this.auth.temPermissao(tabela, tipo) &&
        (tabela !== 'relatorioGabaritos' || this.auth.temPermissao('exames', 'read'));
      return permitido ? true : this.router.parseUrl('/sem-permissao');
    } catch (erro) {
      console.error('Falha ao validar sessão:', erro);
      return this.router.parseUrl('/sem-permissao');
    }
  }
}
