import { CommonModule } from '@angular/common';
import { Component, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../../services/auth.service';
import { AlertService } from '../../services/alert.service';

@Component({
  selector: 'tcx-login',
  imports: [CommonModule, FormsModule],
  templateUrl: './login.component.html',
  styleUrl: './login.component.css',
})
export class LoginComponent {
  email = '';
  senha = '';
  erro = '';
  carregando = false;
  readonly exibirLogin = signal(false);
  modoRecuperacao = false;
  mostrarSenha = false;
  emailRecuperacao = '';
  carregandoRecuperacao = false;
  erroRecuperacao = '';
  mensagemRecuperacao = '';

  constructor(
    private authService: AuthService,
    private router: Router,
    private alertService: AlertService,
  ) {
    this.authService.currentUser$.pipe(takeUntilDestroyed()).subscribe((user) => {
      this.exibirLogin.set(user === null);
      if (user && !this.carregando) {
        void this.router.navigateByUrl('/home', { replaceUrl: true });
      }
    });
  }

  abrirRecuperacao(): void {
    if (!this.exibirLogin() || this.carregando) return;
    this.mostrarSenha = false;
    this.emailRecuperacao = this.email.trim();
    this.senha = '';
    this.erro = '';
    this.erroRecuperacao = '';
    this.mensagemRecuperacao = '';
    this.modoRecuperacao = true;
  }

  voltarLogin(): void {
    if (this.carregandoRecuperacao) return;
    this.modoRecuperacao = false;
    this.erroRecuperacao = '';
    this.mensagemRecuperacao = '';
  }

  async recuperarSenha(formularioValido: boolean): Promise<void> {
    if (!this.exibirLogin() || !this.modoRecuperacao || this.carregandoRecuperacao) return;
    this.erroRecuperacao = '';
    this.mensagemRecuperacao = '';
    const email = this.emailRecuperacao.trim();
    if (!formularioValido || !email) {
      this.erroRecuperacao = 'Informe um e-mail válido.';
      return;
    }
    const confirmacao = 'Se o e-mail estiver cadastrado, você receberá um link para redefinir sua senha. Confira também a caixa de spam.';
    this.carregandoRecuperacao = true;
    try {
      await this.authService.recuperarSenha(email);
      this.mensagemRecuperacao = confirmacao;
    } catch (err: unknown) {
      const codigo = (err as { code?: string } | null)?.code;
      switch (codigo) {
        case 'auth/user-not-found':
        case 'auth/user-disabled':
          this.mensagemRecuperacao = confirmacao;
          break;
        case 'auth/invalid-email':
          this.erroRecuperacao = 'Informe um e-mail válido.';
          break;
        case 'auth/too-many-requests':
          this.erroRecuperacao = 'Muitas tentativas. Aguarde e tente novamente.';
          break;
        case 'auth/network-request-failed':
          this.erroRecuperacao = 'Falha de conexão. Verifique sua internet e tente novamente.';
          break;
        default:
          this.erroRecuperacao = 'Não foi possível solicitar a recuperação. Tente novamente mais tarde.';
      }
    } finally {
      this.carregandoRecuperacao = false;
    }
  }

  async login() {
    if (!this.exibirLogin() || this.modoRecuperacao || this.carregando) return;
    this.mostrarSenha = false;
    this.erro = '';
    this.carregando = true;

    try {
      await this.authService.login(this.email, this.senha);

      // console.log('👤 Usuário logado:', this.authService.usuario);

      await this.router.navigateByUrl('/home', { replaceUrl: true });
    } catch (err) {
      this.alertService.erro('❌ Erro ao fazer login');
      this.erro = 'Email ou senha inválidos';
    } finally {
      this.carregando = false;
    }
  }
}

// export class LoginComponent {
//   email = '';
//   senha = '';
//   erro = '';

//   constructor(
//     private authService: AuthService,
//     private router: Router,
//   ) {}

//   login() {
//     this.authService
//       .login(this.email, this.senha)
//       .then(() => {
//         console.log('✅ Login iniciado, aguardando onAuthStateChanged...');

//         let sub: any;

//         // use setTimeout para empurrar para o próximo ciclo de evento
//         setTimeout(() => {
//           sub = this.authService
//             .getUsuarioAtualObservable()
//             .subscribe((usuario) => {
//               if (usuario) {
//                 console.log('👤 Usuário detectado após login:', usuario);
//                 this.router.navigate(['/']);
//                 sub?.unsubscribe(); // agora funciona
//               }
//             });
//         });
//       })
//       .catch((err) => {
//         console.error('❌ Erro ao fazer login', err);
//         this.erro = 'Email ou senha inválidos';
//       });
//   }

//   // login() {
//   //   this.authService.login(this.email, this.senha)
//   //     .then(() => this.router.navigate(['/'])) // redireciona para a home ou painel
//   //     .catch((err) => {
//   //       console.error(err);
//   //       this.erro = 'Email ou senha inválidos';
//   //     });
//   // }

//   // usuarios = [
//   //   {
//   //     name: '',
//   //     email: '',
//   //     perfil: '',
//   //     uid: '',
//   //     acessos: {
//   //       tabelas: {
//   //         tabela: 'candidatos',
//   //         access: true,
//   //         tipoAcesso: {
//   //           create: true,
//   //           delete: false,
//   //           update: false,
//   //           read: true,
//   //         },
//   //       },
//   //     },
//   //   },
//   // ];

// }
