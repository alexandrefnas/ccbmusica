import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { GestaoGlobalService } from '../services/gestao-global.service';
import { map, take } from 'rxjs';
export const gestaoGlobalGuard: CanActivateFn = () => {
  const router = inject(Router);
  return inject(GestaoGlobalService).acesso$.pipe(take(1), map(a => a.global || router.parseUrl('/sem-permissao')));
};