import { Component, OnInit } from '@angular/core';
import { MatSnackBar } from '@angular/material/snack-bar';
import {
  FormBuilder,
  FormControl,
  FormGroup,
  FormsModule,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { ButtonComponent } from '../../../component/button/button.component';
import { ModalComponent } from '../../../modal/modal/modal.component';
import { TextComponent } from '../../../component/inputs/text/text.component';
import { SelectComponent } from '../../../component/inputs/select/select.component';
import { FirestoreService, Setor } from '../../../services/firestore.service';
import { TableComponent } from '../../../component/table/table.component';
import { upper } from '../../../services/select.service';
import { AlertService } from '../../../services/alert.service';
import { AuthService } from '../../../services/auth.service';
import { CommonModule } from '@angular/common';
import { DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

@Component({
  selector: 'tcx-setor',
  imports: [
    CommonModule,
    FormsModule,
    ReactiveFormsModule,
    ButtonComponent,
    ModalComponent,
    TextComponent,
    SelectComponent,
    TableComponent,
  ],
  templateUrl: './setor.component.html',
  styleUrl: './setor.component.css',
})
export class SetorComponent implements OnInit {
  private destroyRef = inject(DestroyRef);
  get liberaCriar(): boolean { return this.auth.temPermissao('setores', 'create'); }
  get liberaEditar(): boolean { return this.auth.temPermissao('setores', 'update'); }
  get liberaDeletar(): boolean { return this.auth.temPermissao('setores', 'delete'); }
  get liberaAcoes(): boolean { return this.liberaEditar || this.liberaDeletar; }
  title = 'TITULO';
  mostrarModal = false;

  listaEstados = [{ value: 'MG', label: 'MG' }];

  camposColunas = ['nomeSetor', 'nomeCidade', 'estado'];
  tituloColunas = {
    nomeSetor: 'Setor',
    nomeCidade: 'Cidade',
    estado: 'UF',
  };

  dados: any[] = [];
  // dados$: Observable<Setor[]>;
  dadosParaEditar: any | null = null;

  alinhamentoColunaTitulo: { [coluna: string]: 'left' | 'center' | 'right' } = {
    nomeSetor: 'center',
    nomeCidade: 'center',
    estado: 'center',
  };

  alinhamentoColuna: { [coluna: string]: 'left' | 'center' | 'right' } = {
    nomeSetor: 'center',
    estado: 'center',
  };

  tamanhoColunas = {
    nomeSetor: { width: '45%', minWidth: '200px' },
    nomeCidade: { width: '45%' },
    estado: { width: '10%', minWidth: '50px' },
  };

  // Buttons
  acoes = [
    {
      label: '',
      descricao: 'Editar',
      classe: 'acao-editar bi bi-pencil',
      visivel: (item: any) => this.liberaEditar,
      callback: (item: any) => this.editar(item),
    },
    {
      label: '',
      descricao: 'Excluir',
      classe: 'acao-excluir bi bi-trash3',
      visivel: (item: any) => this.liberaDeletar,
      callback: (item: any) => this.excluir(item),
    },
  ];
  //

  //Fim

  dadosForms: FormGroup;

  constructor(
    private fb: FormBuilder,
    private firestoreService: FirestoreService,
    private snackBar: MatSnackBar,
    private alertService: AlertService,
    private auth: AuthService,
  ) {
    this.dadosForms = this.fb.group({
      nomeSetor: ['', Validators.required],
      nomeCidade: ['', Validators.required],
      estado: ['MG', Validators.required],
    });
  }

  ngOnInit(): void {
    this.carregarDados();
  }

  carregarDados(): void {
    this.firestoreService.getSetor().pipe(takeUntilDestroyed(this.destroyRef)).subscribe((setores) => {
      const setoresOrdenados = setores.sort((a, b) => {
        // UF
        const estadoA = (a.estado || '').toLowerCase();
        const estadoB = (b.estado || '').toLowerCase();

        const compararEstado = estadoA.localeCompare(estadoB);

        if (compararEstado !== 0) {
          return compararEstado;
        }

        // Cidade
        const cidadeA = (a.nomeCidade || '').toLowerCase();
        const cidadeB = (b.nomeCidade || '').toLowerCase();

        const compararCidade = cidadeA.localeCompare(cidadeB);

        if (compararCidade !== 0) {
          return compararCidade;
        }

        // Setor
        const setorA = (a.nomeSetor || '').toLowerCase();
        const setorB = (b.nomeSetor || '').toLowerCase();

        return setorA.localeCompare(setorB);
      });

      this.dados = [...setoresOrdenados]; // 🔁 Cria nova referência
      // console.log('Dados carregados: ', this.dados);
    });
  }

  getControl(controlName: string): FormControl {
    const control = this.dadosForms.get(controlName);
    if (!control) {
      throw new Error(`FormControl '${controlName}' não existe no FormGroup`);
    }
    return control as FormControl;
  }

  buttonClick(): void {
    if (!this.liberaCriar) return;
    this.dadosParaEditar = null;
    this.dadosForms.reset();
    this.dadosForms.patchValue({ estado: 'MG' });
    this.title = 'Cadastro Setor';
    this.mostrarModal = true;
  }

  editar(select: Setor): void {
    if (!this.liberaEditar) return;
    this.title = 'Editar Setor';
    this.mostrarModal = true;
    this.dadosParaEditar = { ...select };

    this.dadosForms.patchValue({
      nomeSetor: select.nomeSetor || '',
      nomeCidade: select.nomeCidade || '',
      estado: select.estado || '',
    });
    // console.log(this.dadosParaEditar);
  }

  async excluir(dados: Setor): Promise<void> {
    if (!this.liberaDeletar) return;
    const mensagem =`Tems certeza que deseja excluir "${dados.nomeSetor}"?`;
    // if (!confirmacao) {
    //   return;
    // }

  if (!(await this.alertService.confirmar(mensagem))) return;

    if (dados.id) {
      try {
        await this.firestoreService.deleteSetor(dados.id).then(() => {
          this.snackBar.open(
            `${dados.nomeSetor} deletado com sucesso!`,
            'Fechar',
            {
              duration: 4000,
            },
          );
        });
        // console.log('Cliente excluído:', dados);
      } catch (error) {
        this.alertService.erro(`Erro ao excluir: "${dados.nomeSetor}" `);
      }
    }
  }

  async onSalvar(): Promise<void> {
    if (this.dadosParaEditar ? !this.liberaEditar : !this.liberaCriar) return;
    if (!this.dadosForms.valid) {
      this.dadosForms.markAllAsTouched();
      this.alertService.aviso(
        'Formulário inválido. Preencha os campos obrigatórios.',
      );
      return;
    }

    // const baseData = this.dadosForms.value;

    const baseData = {
      ...this.dadosForms.value,
      nomeSetor: upper(this.dadosForms.value.nomeSetor),
      nomeCidade: upper(this.dadosForms.value.nomeCidade),
      estado: upper(this.dadosForms.value.estado),
    };

    const mensagem = this.dadosParaEditar
      ? `Deseja realmente altera ${this.dadosParaEditar.nomeSetor}?`
      : `Deseja realmente salvar ${baseData.nomeSetor}?`;

    if (this.dadosParaEditar) {
      const alterado = Object.keys(baseData).some(
        (key) => baseData[key] !== this.dadosParaEditar[key],
      );

      if (!alterado) {
        this.snackBar.open('Nenhuma alteração detectada.', 'Fechar', {
          duration: 3000,
        });
        this.fecharModal();
        return;
      }

      if (!(await this.alertService.confirmar(mensagem))) return;
      // if (!confirmarAcao(mensagem)) return;

      this.firestoreService
        .updateSetor(this.dadosParaEditar.id!, baseData)
        .then(() => {
          this.snackBar.open(
            `${baseData.nomeSetor} alterado com sucesso!`,
            'Fechar',
            {
              duration: 4000,
            },
          );
          this.fecharModal();
        }).catch(() => this.alertService.erro('Não foi possível salvar o cadastro.'));
    } else {
      // if (!confirmarAcao(mensagem)) return;
      if (!(await this.alertService.confirmar(mensagem))) return;

      this.firestoreService.addSetor(baseData).then(() => {
        this.snackBar.open(
          `${baseData.nomeSetor} salvo com sucesso!`,
          'Fechar',
          {
            duration: 4000,
          },
        );
        this.fecharModal();
      }).catch(() => this.alertService.erro('Não foi possível salvar o cadastro.'));
    }
  }

  fecharModal() {
    this.dadosParaEditar = null;
    this.mostrarModal = false;
    this.dadosForms.reset();
  }
}
