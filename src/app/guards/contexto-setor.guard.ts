import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { ContextoSetorService } from '../services/contexto-setor.service';
import { AuthService } from '../services/auth.service';

export const contextoSetorGuard: CanActivateFn = async (route) => {
  const contexto = inject(ContextoSetorService);
  const router = inject(Router);
  const auth = inject(AuthService);
  const user = await auth.aguardarAuth();
  if (!user) return router.parseUrl('/login');
  try {
    if (!await auth.aguardarSessao(user.uid)) return router.parseUrl('/sem-permissao');
    return (route.data['permiteGestaoGlobal'] === true && auth.globalAutorizado) || (contexto.idSetor && contexto.podeEntrar(contexto.idSetor)) ? true : router.createUrlTree(['/selecionar-setor']);
  } catch (erro) {
    console.error('Falha ao validar setor:', erro);
    return router.parseUrl('/sem-permissao');
  }
};
