import { CanActivateFn, Router } from '@angular/router';
import { inject } from '@angular/core';
import { GestaoGlobalService } from '../services/gestao-global.service';
import { map } from 'rxjs/operators';

export const PerfilGuard: CanActivateFn = () => {
  const gestao = inject(GestaoGlobalService);
  const router = inject(Router);

  return gestao.acesso$.pipe(
    map((acesso) => {
      if (acesso.global) {
        return true;
      } else {
        return router.createUrlTree(['/home']);
      }
    })
  );
};
