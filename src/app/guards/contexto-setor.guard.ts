import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { ContextoSetorService } from '../services/contexto-setor.service';
import { GestaoGlobalService } from '../services/gestao-global.service';
import { combineLatest, map, take } from 'rxjs';

export const contextoSetorGuard: CanActivateFn = (route) => {
  const contexto = inject(ContextoSetorService);
  const router = inject(Router);
  const gestao = inject(GestaoGlobalService);
  return combineLatest([contexto.setores$, gestao.acesso$]).pipe(
    take(1),
    map(([, acesso]) => (route.data['permiteGestaoGlobal'] === true && acesso.global) || (contexto.idSetor && contexto.podeEntrar(contexto.idSetor)) ? true : router.createUrlTree(['/selecionar-setor']))
  );
};
