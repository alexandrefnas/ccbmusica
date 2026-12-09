import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { ContextoSetorService } from '../services/contexto-setor.service';
import { GestaoGlobalService } from '../services/gestao-global.service';
import { AuthService } from '../services/auth.service';
import { combineLatest, map, take } from 'rxjs';

export const contextoSetorGuard: CanActivateFn = () => {
  const contexto = inject(ContextoSetorService);
  const router = inject(Router);
  const auth = inject(AuthService);
  const gestao = inject(GestaoGlobalService);
  return combineLatest([auth.getUsuarioAtualObservable(), gestao.acesso$]).pipe(
    take(1),
    map(() => contexto.idSetor && contexto.podeEntrar(contexto.idSetor) ? true : router.createUrlTree(['/selecionar-setor']))
  );
};