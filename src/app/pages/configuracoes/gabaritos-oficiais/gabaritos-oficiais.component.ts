import { Component } from '@angular/core';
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
export class GabaritosOficiaisComponent {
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
    this.acoesId = null;
    this.fecharQr();
    this.rascunho = { id: this.novoId(), nome: '', descricao: origem?.descricao ?? '', ativo: true,
      respostas: origem ? [...origem.respostas] : Array(40).fill(null), avisos: Array(40).fill('') };
    this.mensagem = '';
  }
  editar(g: GabaritoOficial): void {
    this.acoesId = null; this.fecharQr();
    this.rascunho = { ...g, respostas: [...g.respostas], avisos: Array(40).fill('') };
    this.mensagem = '';
  }
  cancelar(): void { this.leitorAberto = false; this.rascunho = null; this.mensagem = ''; }
  marcar(q: number, a: Alternativa): void {
    if (!this.rascunho || this.leitorAberto) return;
    this.rascunho.respostas[q - 1] = a; this.rascunho.avisos[q - 1] = ''; this.mensagem = '';
  }
  abrirLeitor(): void { if (this.rascunho) { this.leitorAberto = true; this.mensagem = ''; } }
  receberLeitura(leitura: RespostaLida[]): void {
    const rascunho = this.rascunho;
    if (!this.leitorAberto || !rascunho) return;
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
  salvar(): void {
    if (this.leitorAberto || !this.rascunho) return;
    const r = this.rascunho;
    const candidato = { id: r.id, nome: r.nome.trim(), descricao: r.descricao.trim(), ativo: r.ativo, respostas: [...r.respostas] };
    if (!validarGabaritoOficial(candidato)) { this.mensagem = 'Informe o nome e todas as 40 respostas.'; return; }
    if (this.gabaritos.some(g => g.id !== candidato.id && g.nome.toLocaleLowerCase('pt-BR') === candidato.nome.toLocaleLowerCase('pt-BR'))) {
      this.mensagem = 'Já existe um gabarito com este nome.'; return;
    }
    const existe = this.gabaritos.some(g => g.id === candidato.id);
    this.gabaritos = existe ? this.gabaritos.map(g => g.id === candidato.id ? candidato : g) : [...this.gabaritos, candidato];
    this.rascunho = null; this.mensagem = 'Gabarito salvo nesta sessão de teste.';
  }
  alternarAtivo(g: GabaritoOficial): void {
    this.gabaritos = this.gabaritos.map(item => item.id === g.id ? { ...item, ativo: !item.ativo } : item);
    this.acoesId = null; this.fecharQr(); this.mensagem = g.ativo ? 'Gabarito desativado nesta sessão.' : 'Gabarito reativado nesta sessão.';
  }
  fecharQr(): void { this.qrGabarito = null; this.qrImagem = ''; this.gerandoQr = false; }
  async mostrarQr(g: GabaritoOficial): Promise<void> {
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
      pdf.setFontSize(14); pdf.text('QR Code de teste - CCB Música', 15, 18);
      pdf.setFontSize(11); pdf.text(pdf.splitTextToSize(g.nome, 180), 15, 28);
      pdf.addImage(imagem, 'PNG', 15, 48, 38, 38);
      pdf.text('Sem persistência. Não utilizar em provas reais.', 15, 96);
      pdf.save(`gabarito-teste-${g.id}.pdf`);
    } catch { this.mensagem = 'Não foi possível gerar o PDF.'; }
  }
}
