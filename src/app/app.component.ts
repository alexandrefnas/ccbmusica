import { CommonModule } from '@angular/common';
import { Component } from '@angular/core';
import { Router, RouterOutlet } from '@angular/router';
import { MenuComponent } from './component/menu/menu.component';
import { AuthService } from './services/auth.service';
import { TcxAlertComponent } from './component/tcx-alert/tcx-alert.component';
import { SetorAtivoService } from './services/setor-ativo.service';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, MenuComponent, CommonModule, TcxAlertComponent],
  templateUrl: './app.component.html',
  styleUrl: './app.component.css',
})
export class AppComponent {
  constructor(
    public authService: AuthService,
    public setorAtivo: SetorAtivoService,
    private router: Router,
  ) {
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

  trocarSetor(): void {
    if (!this.setorAtivo.exigeSelecaoManual) {
      return;
    }

    this.menuMobileAberto = false;

    // Invalida o setor atual antes da navegação.
    this.setorAtivo.limparSelecao();

    void this.router.navigateByUrl('/selecionar-setor', {
      replaceUrl: true,
    });
  }

  get emRotaAdministracaoGeral(): boolean {
    const rota = this.router.url.split('?')[0].split('#')[0];
    return ['/setor', '/instrumento', '/usuarios'].includes(rota);
  }

  voltarParaSelecaoSetor(): void {
    void this.router.navigateByUrl('/selecionar-setor');
  }
  // carregando: any;

  logout() {
    this.authService.logout();
  }
}
