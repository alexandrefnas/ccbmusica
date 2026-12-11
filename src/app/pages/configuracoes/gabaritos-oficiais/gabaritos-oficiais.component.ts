import { Component, OnInit, inject } from '@angular/core';
import { GabaritosOficiaisService } from '../../../services/gabaritos-oficiais.service';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { LeitorGabaritoComponent } from '../../../component/leitor-gabarito/leitor-gabarito.component';
import type { Alternativa, RespostaLida } from '../../../component/leitor-gabarito/gabarito-omr';
import { validarGabaritoOficial, conteudoQrGabarito } from '../../../component/leitor-gabarito/gabarito-oficial';
import type { GabaritoOficial } from '../../../component/leitor-gabarito/gabarito-oficial';

interface Rascunho {
  id: string;
  nome: string;
  descricao: string;
  ativo: boolean;
  respostas: (Alternativa | null)[];
  avisos: string[];
}

@Component({
  selector: 'tcx-gabaritos-oficiais', standalone: true,
  imports: [CommonModule, FormsModule, LeitorGabaritoComponent],
  templateUrl: './gabaritos-oficiais.component.html',
  styleUrl: './gabaritos-oficiais.component.css',
})
export class GabaritosOficiaisComponent implements OnInit {
  private readonly repositorio = inject(GabaritosOficiaisService);
  ocupado = false;
  listaCarregada = false;
  get respostasBloqueadas(): boolean { return !!this.rascunho && this.gabaritos.some(g => g.id === this.rascunho?.id); }
  ngOnInit(): void { void this.carregar(); }
  async carregar(): Promise<void> {
    if (this.ocupado || this.rascunho) return;
    this.ocupado = true; this.listaCarregada = false; this.mensagem = 'Carregando gabaritos...';
    try {
      this.gabaritos = await this.repositorio.listar();
      this.listaCarregada = true; this.mensagem = '';
    } catch (erro) {
      console.error('Falha ao consultar gabaritos:', erro);
      this.mensagem = 'Não foi possível consultar os gabaritos. Confira a conexão e as permissões e tente novamente.';
    } finally { this.ocupado = false; }
  }
  readonly alternativas: Alternativa[] = ['A', 'B', 'C', 'D'];
  readonly questoes = Array.from({ length: 40 }, (_, i) => i + 1);
  gabaritos: GabaritoOficial[] = [];
  rascunho: Rascunho | null = null;
  leitorAberto = false;
  mensagem = '';
  acoesId: string | null = null;
  qrGabarito: GabaritoOficial | null = null;
  qrImagem = '';
  gerandoQr = false;

  private novoId(): string {
    return Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
  }
  get preenchidas(): number { return this.rascunho?.respostas.filter(r => r !== null).length ?? 0; }
  get totalAtivos(): number { return this.gabaritos.filter(g => g.ativo).length; }
  novo(origem?: GabaritoOficial): void {
    if (this.ocupado || !this.listaCarregada) return;
    this.acoesId = null;
    this.fecharQr();
    this.rascunho = { id: this.novoId(), nome: '', descricao: origem?.descricao ?? '', ativo: true,
      respostas: origem ? [...origem.respostas] : Array(40).fill(null), avisos: Array(40).fill('') };
    this.mensagem = '';
  }
  editar(g: GabaritoOficial): void {
    if (this.ocupado || !this.listaCarregada) return;
    this.acoesId = null; this.fecharQr();
    this.rascunho = { ...g, respostas: [...g.respostas], avisos: Array(40).fill('') };
    this.mensagem = '';
  }
  cancelar(): void { if (this.ocupado) return; this.leitorAberto = false; this.rascunho = null; this.mensagem = ''; }
  marcar(q: number, a: Alternativa): void {
    if (!this.rascunho || this.leitorAberto || this.ocupado || this.respostasBloqueadas) return;
    this.rascunho.respostas[q - 1] = a; this.rascunho.avisos[q - 1] = ''; this.mensagem = '';
  }
  abrirLeitor(): void { if (this.rascunho && !this.ocupado && !this.respostasBloqueadas) { this.leitorAberto = true; this.mensagem = ''; } }
  receberLeitura(leitura: RespostaLida[]): void {
    const rascunho = this.rascunho;
    if (!this.leitorAberto || !rascunho || this.ocupado || this.respostasBloqueadas) return;
    const porQuestao = new Map(leitura.map(r => [r.questao, r]));
    if (leitura.length !== 40 || porQuestao.size !== 40 || this.questoes.some(q => !porQuestao.has(q))) {
      this.mensagem = 'Leitura incompleta ou inválida. Tente novamente.'; return;
    }
    for (const q of this.questoes) {
      const r = porQuestao.get(q)!;
      const valida = r.status === 'marcada' && r.resposta !== null && this.alternativas.includes(r.resposta);
      rascunho.respostas[q - 1] = valida ? r.resposta : null;
      rascunho.avisos[q - 1] = valida ? '' : r.status === 'multipla' ? 'Múltipla' : r.status === 'em-branco' ? 'Em branco' : 'Conferir';
    }
    this.leitorAberto = false;
    this.mensagem = this.preenchidas === 40 ? 'Respostas importadas. Confira antes de salvar.' : 'Resolva as questões sinalizadas.';
  }
  async salvar(): Promise<void> {
    if (this.leitorAberto || !this.rascunho || this.ocupado || !this.listaCarregada) return;
    const r = this.rascunho;
    const candidato = { id: r.id, nome: r.nome.trim(), descricao: r.descricao.trim(), ativo: r.ativo, respostas: [...r.respostas] };
    if (!validarGabaritoOficial(candidato)) { this.mensagem = 'Informe o nome e todas as 40 respostas.'; return; }
    if (this.gabaritos.some(g => g.id !== candidato.id && g.nome.toLocaleLowerCase('pt-BR') === candidato.nome.toLocaleLowerCase('pt-BR'))) {
      this.mensagem = 'Já existe um gabarito com este nome.'; return;
    }
    const anterior = this.gabaritos.find(g => g.id === candidato.id);
    this.ocupado = true;
    try {
      await this.repositorio.salvar(candidato, anterior);
      this.gabaritos = [...this.gabaritos.filter(g => g.id !== candidato.id), candidato];
      this.rascunho = null; this.mensagem = 'Gabarito salvo no Firestore.';
    } catch (erro) {
      console.error('Falha ao salvar gabarito:', erro);
      this.mensagem = 'Não foi possível salvar. Confira a conexão, as permissões e se o gabarito foi alterado em outra sessão.';
    } finally { this.ocupado = false; }
  }
  async alternarAtivo(g: GabaritoOficial): Promise<void> {
    if (this.ocupado || !this.listaCarregada) return;
    this.ocupado = true;
    const atualizado = { ...g, ativo: !g.ativo };
    try {
      await this.repositorio.salvar(atualizado, g);
      this.gabaritos = this.gabaritos.map(item => item.id === g.id ? atualizado : item);
      this.acoesId = null; this.fecharQr(); this.mensagem = g.ativo ? 'Gabarito desativado.' : 'Gabarito reativado.';
    } catch (erro) {
      console.error('Falha ao alterar situação:', erro);
      this.mensagem = 'Não foi possível alterar a situação. Atualize a lista e tente novamente.';
    } finally { this.ocupado = false; }
  }
  fecharQr(): void { this.qrGabarito = null; this.qrImagem = ''; this.gerandoQr = false; }
  async mostrarQr(g: GabaritoOficial): Promise<void> {
    if (this.ocupado || !this.listaCarregada) return;
    this.acoesId = null; this.fecharQr(); this.qrGabarito = g; this.gerandoQr = true; this.mensagem = '';
    try {
      const { toDataURL } = await import('qrcode');
      const imagem = await toDataURL(conteudoQrGabarito(g.id), { errorCorrectionLevel: 'M', margin: 4, scale: 12 });
      if (this.qrGabarito === g) this.qrImagem = imagem;
    } catch { if (this.qrGabarito === g) this.mensagem = 'Não foi possível gerar o QR Code.'; }
    finally { if (this.qrGabarito === g) this.gerandoQr = false; }
  }
  async baixarPdfQr(): Promise<void> {
    const g = this.qrGabarito; const imagem = this.qrImagem;
    if (!g || !imagem) return;
    try {
      const { jsPDF } = await import('jspdf');
      const pdf = new jsPDF();
      pdf.setFontSize(14); pdf.text('QR Code - CCB Música', 15, 18);
      pdf.setFontSize(11); pdf.text(pdf.splitTextToSize(g.nome, 180), 15, 28);
      pdf.addImage(imagem, 'PNG', 15, 48, 38, 38);
      pdf.text('Identificador: ' + g.id, 15, 96);
      pdf.save(`gabarito-${g.id}.pdf`);
    } catch { this.mensagem = 'Não foi possível gerar o PDF.'; }
  }
}
