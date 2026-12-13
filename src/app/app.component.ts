import { SwUpdate } from '@angular/service-worker';
import { filter, take } from 'rxjs';
import { CommonModule } from '@angular/common';
import { ApplicationRef, Component, HostListener } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { MenuComponent } from './component/menu/menu.component';
import { AuthService } from './services/auth.service';
import { TcxAlertComponent } from './component/tcx-alert/tcx-alert.component';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, MenuComponent, CommonModule, TcxAlertComponent],
  templateUrl: './app.component.html',
  styleUrl: './app.component.css',
})
export class AppComponent {
  constructor(
    public authService: AuthService,
    private readonly swUpdate: SwUpdate,
    private readonly appRef: ApplicationRef,
    // private router: Router,
  ) {
    this.iniciarAtualizacaoPwa();

    this.authService.currentUser$.subscribe((user) => {
      this.logado = !!user;
      this.email = user?.email ?? '';
      // console.log('usuaro', user)
      // console.log('URL REAL AO INICIAR:', window.location.href);
    });

    // this.authService.carregando$.subscribe((carregando) => {
    //   if (!carregando) {
    //     const logado = this.authService.estaLogado;
    //     // console.log('✅ Login detectado?', logado);
    //     this.logado = logado;
    //     if (!logado) {
    //       this.router.navigate(['/login']);
    //     }
    //   }
    // });
  }

  private verificandoAtualizacao = false;
  private atualizacaoDisponivel = false;
  private pwaInicializado = false;

  private iniciarAtualizacaoPwa(): void {
    if (!this.swUpdate.isEnabled) return;

    this.swUpdate.versionUpdates.subscribe(event => {
      if (event.type === 'VERSION_READY') {
        this.atualizacaoDisponivel = true;
      }
    });

    this.appRef.isStable.pipe(
      filter(estavel => estavel),
      take(1)
    ).subscribe(() => {
      this.pwaInicializado = true;
      void this.verificarAtualizacaoPwa();
    });
  }

  @HostListener('document:visibilitychange')
  aoRetornarAplicativo(): void {
    if (document.visibilityState === 'visible') {
      void this.verificarAtualizacaoPwa();
    }
  }

  private async verificarAtualizacaoPwa(): Promise<void> {
    if (
      !this.pwaInicializado ||
      !this.swUpdate.isEnabled ||
      this.verificandoAtualizacao ||
      document.visibilityState !== 'visible' ||
      !navigator.onLine
    ) {
      return;
    }

    this.verificandoAtualizacao = true;

    try {
      if (!this.atualizacaoDisponivel) {
        const encontrada =
          await this.swUpdate.checkForUpdate();

        this.atualizacaoDisponivel =
          this.atualizacaoDisponivel || encontrada;
      }

      if (
        this.atualizacaoDisponivel &&
        document.visibilityState === 'visible'
      ) {
        const atualizar = window.confirm(
          'Uma nova versão do CCB Música está disponível. ' +
          'Salve eventuais alterações antes de atualizar. ' +
          'Deseja atualizar agora?'
        );

        if (atualizar) {
          window.location.reload();
        }
      }
    } catch (erro) {
      console.warn(
        'Não foi possível verificar a atualização do PWA.',
        erro
      );
    } finally {
      this.verificandoAtualizacao = false;
    }
  }

  title = 'ccbmusica';
  menuOculto = false; // desktop
  menuMobileAberto = false; // mobile

  logado: boolean = false;
  email: string = '';
  alternarMenu() {
    if (this.isMobile()) {
      // if (this.isMobile() || this.isTable()) {
      this.menuMobileAberto = !this.menuMobileAberto;
    } else {
      this.menuOculto = !this.menuOculto;
    }
  }

  public fecharMenu() {
    // if (this.isMobile() || this.isTable()) {
    if (this.isMobile()) {
      this.menuMobileAberto = !this.menuMobileAberto;
    }
  }

  fecharMenuMobile() {
    this.menuMobileAberto = false;
  }

  isMobile(): boolean {
    return window.innerWidth <= 576;
  }

  isTable(): boolean {
    const result = window.innerWidth >= 577 && window.innerWidth <= 992;
    return result;
  }

  // carregando: any;

  logout() {
    this.authService.logout();
  }
}
