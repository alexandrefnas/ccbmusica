import { Component, OnInit, inject } from '@angular/core';
import { GabaritosOficiaisService } from '../../../services/gabaritos-oficiais.service';
import { CommonModule } from '@angular/common';
import { AuthService } from '../../../services/auth.service';
import { AbrangenciaGabaritosService, type AbrangenciasGabaritos, type EscopoGabarito } from '../../../services/abrangencia-gabaritos.service';
import { AlertService } from '../../../services/alert.service';
import { FormsModule } from '@angular/forms';
import QRCode from 'qrcode';
import { LeitorGabaritoComponent } from '../../../component/leitor-gabarito/leitor-gabarito.component';
import type { Alternativa, RespostaLida } from '../../../component/leitor-gabarito/gabarito-omr';
import { validarGabaritoOficial, conteudoQrGabarito } from '../../../component/leitor-gabarito/gabarito-oficial';
import type { GabaritoOficial } from '../../../component/leitor-gabarito/gabarito-oficial';

interface Rascunho {
  id: string;
  nome: string;
  descricao: string;
  ativo: boolean;
  consolidado: boolean;
  respostas: (Alternativa | null)[];
  avisos: string[];
  abrangencia: 'global' | 'cidade' | 'setor';
  cidade: string;
  idSetor: string;
}

@Component({
  selector: 'tcx-gabaritos-oficiais', standalone: true,
  imports: [CommonModule, FormsModule, LeitorGabaritoComponent],
  templateUrl: './gabaritos-oficiais.component.html',
  styleUrl: './gabaritos-oficiais.component.css',
})
export class GabaritosOficiaisComponent implements OnInit {
  private readonly repositorio = inject(GabaritosOficiaisService);
  private readonly alert = inject(AlertService);
  private originalFormulario = "";
  private auth = inject(AuthService);
  readonly escopo = inject(AbrangenciaGabaritosService);
  dadosEscopo: AbrangenciasGabaritos = { setores: [], cidades: [] };
  get podeLer(): boolean { return this.auth.temPermissao('gabaritos','read'); }
  get podeCriar(): boolean { return this.auth.temPermissao('gabaritos','create') && this.tiposAbrangencia.length > 0; }
  get podeAtualizar(): boolean { return this.auth.temPermissao('gabaritos','update'); }
  get tiposAbrangencia(): ('global' | 'cidade' | 'setor')[] {
    const tipos: ('global' | 'cidade' | 'setor')[] = [];
    if (this.escopo.global) tipos.push('global');
    if (this.cidadesPermitidas.length) tipos.push('cidade');
    if (this.setoresPermitidos.length) tipos.push('setor');
    return tipos;
  }
  get cidadesPermitidas() { return this.dadosEscopo.cidades.filter(c => this.escopo.podeGerir({ abrangencia: 'cidade', cidade: c.id }, this.dadosEscopo)); }
  get setoresPermitidos() { return this.dadosEscopo.setores.filter(s => this.escopo.podeGerir({ abrangencia: 'setor', idSetor: s.id }, this.dadosEscopo)); }
  get anterior(): GabaritoOficial | undefined { return this.gabaritos.find(g => g.id === this.rascunho?.id); }
  podeEditar(g: GabaritoOficial): boolean { return this.podeAtualizar && this.escopo.podeGerir(g, this.dadosEscopo); }
  podeExcluir(g: GabaritoOficial): boolean { return this.auth.temPermissao('gabaritos','delete') && g.consolidado === false && this.escopo.podeGerir(g, this.dadosEscopo); }
  get podeEditarFormulario(): boolean { return !!this.rascunho && (this.anterior ? this.podeEditar(this.anterior) : this.podeCriar); }
  descricaoEscopo(g: EscopoGabarito): string {
    if (!g.abrangencia || g.abrangencia === 'global') return 'Global';
    if (g.abrangencia === 'cidade') return 'Cidade: ' + g.cidade;
    const s = this.dadosEscopo.setores.find(v => v.id === g.idSetor);
    return s ? 'Setor: ' + s.nomeSetor + ' · ' + this.escopo.cidadeSetor(s) : 'Setor: ' + g.idSetor;
  }
  private escopoInicial(tipo?: 'global' | 'cidade' | 'setor'): Pick<Rascunho,'abrangencia'|'cidade'|'idSetor'> {
    const abrangencia = tipo ?? (this.escopo.global ? 'global' : this.cidadesPermitidas.length ? 'cidade' : 'setor');
    return { abrangencia, cidade: abrangencia === 'cidade' ? this.cidadesPermitidas[0]?.id ?? '' : '',
      idSetor: abrangencia === 'setor' ? (this.setoresPermitidos.find(s => s.id === this.escopo.setorAtivo)?.id ?? this.setoresPermitidos[0]?.id ?? '') : '' };
  }
  alterarAbrangencia(tipo: 'global' | 'cidade' | 'setor'): void {
    if (!this.rascunho || !this.podeEditarFormulario || !this.tiposAbrangencia.includes(tipo) || this.ocupado || this.leitorAberto) return;
    Object.assign(this.rascunho, this.escopoInicial(tipo));
  }
  get escopoValido(): boolean { return !!this.rascunho && this.escopo.podeGerir(this.rascunho, this.dadosEscopo); }
  async excluir(g: GabaritoOficial): Promise<void> {
    if (this.ocupado || !this.podeExcluir(g)) return;
    this.ocupado = true;
    try {
      if (!(await this.alert.confirmar('Excluir definitivamente este rascunho?'))) return;
      await this.repositorio.excluir(g);
      this.gabaritos = this.gabaritos.filter(v => v.id !== g.id); this.acoesId = null; this.mensagem = 'Rascunho excluído.';
    } catch(e) { this.mensagem = 'Não foi possível excluir. Confira as permissões e atualize a lista.'; console.error(e); }
    finally { this.ocupado = false; }
  }
  ocupado = false;
  listaCarregada = false;
  get respostasBloqueadas(): boolean { return this.rascunho?.consolidado === true || !this.podeEditarFormulario; }
  private dadosFormulario() {
    const r = this.rascunho;
    return r ? { id: r.id, nome: r.nome.trim(), descricao: r.descricao.trim(), ativo: r.ativo,
      consolidado: r.consolidado, respostas: [...r.respostas], abrangencia: r.abrangencia, cidade: r.cidade, idSetor: r.idSetor } : null;
  }
  get houveAlteracao(): boolean {
    return !!this.rascunho && JSON.stringify(this.dadosFormulario()) !== this.originalFormulario;
  }
  get podeSalvar(): boolean {
    return !this.ocupado && !this.leitorAberto && this.listaCarregada && this.podeEditarFormulario && this.escopoValido && this.houveAlteracao && validarGabaritoOficial(this.dadosFormulario());
  }
  get podeConsolidar(): boolean {
    return !this.ocupado && !this.leitorAberto && this.listaCarregada && !!this.rascunho &&
      !!this.anterior && this.podeAtualizar && this.escopoValido && !this.respostasBloqueadas && validarGabaritoOficial(this.dadosFormulario());
  }
  get legadosPendentes(): number { return this.escopo.global && this.podeAtualizar ? this.gabaritos.filter(g => g.consolidado === undefined || g.abrangencia === undefined).length : 0; }
  async regularizarLegados(): Promise<void> {
    if (this.ocupado || !this.listaCarregada || this.rascunho || !this.legadosPendentes) return;
    this.ocupado = true;
    try {
      if (!(await this.alert.confirmar('Regularizar a abrangência dos gabaritos anteriores como Global? A situação de rascunho, as respostas e os QR Codes serão preservados.'))) return;
      for (const g of this.gabaritos.filter(item => item.consolidado === undefined || item.abrangencia === undefined)) {
        const atualizado: GabaritoOficial = { ...g, consolidado: g.consolidado !== false, abrangencia: g.abrangencia ?? 'global', cidade: g.cidade ?? '', idSetor: g.idSetor ?? '' };
        await this.repositorio.salvar(atualizado, g);
        this.gabaritos = this.gabaritos.map(item => item.id === g.id ? atualizado : item);
      }
      this.mensagem = 'Gabaritos antigos regularizados como globais, sem alterar suas respostas.';
    } catch (erro) {
      console.error('Falha ao regularizar gabaritos:', erro);
      this.mensagem = 'Regularização interrompida. Atualize a lista e tente novamente. Os registros já regularizados foram preservados.';
    } finally { this.ocupado = false; }
  }
  ngOnInit(): void { void this.carregar(); }
  async atualizar(): Promise<void> {
    if (this.ocupado || this.rascunho) return;
    if (this.escopo.global && this.podeAtualizar) {
      this.ocupado = true;
      try { await this.escopo.sincronizarCidades(); }
      catch (erro) { console.error(erro); this.mensagem = 'Não foi possível atualizar os vínculos municipais.'; return; }
      finally { this.ocupado = false; }
    }
    await this.carregar();
  }
  async carregar(): Promise<void> {
    if (this.ocupado || this.rascunho) return;
    this.ocupado = true; this.listaCarregada = false; this.gabaritos = []; this.acoesId = null; this.mensagem = 'Carregando gabaritos...';
    try {
      this.dadosEscopo = await this.escopo.carregar();
      this.gabaritos = await this.repositorio.listarGestao(this.dadosEscopo);
      this.ordenarGabaritos();
      this.listaCarregada = true; this.mensagem = '';
    } catch (erro) {
      console.error('Falha ao consultar gabaritos:', erro);
      this.mensagem = 'Não foi possível consultar os gabaritos. Confira a conexão e as permissões e tente novamente.';
    } finally { this.ocupado = false; }
  }
  readonly alternativas: Alternativa[] = ['A', 'B', 'C', 'D'];
  readonly quantidades = Array.from({ length: 40 }, (_, i) => i + 1);
  get questoes(): number[] { return this.quantidades.slice(0, this.rascunho?.respostas.length ?? 40); }
  alterarQuantidade(quantidade: number): void {
    const r = this.rascunho;
    if (!r || this.ocupado || this.leitorAberto || this.respostasBloqueadas ||
        !Number.isInteger(quantidade) || quantidade < 1 || quantidade > 40) return;
    r.respostas = Array.from({ length: quantidade }, (_, i) => r.respostas[i] ?? null);
    r.avisos = Array.from({ length: quantidade }, (_, i) => r.avisos[i] ?? '');
    this.mensagem = '';
  }
  gabaritos: GabaritoOficial[] = [];
  private ordenarGabaritos(): void {
  const prioridade = (g: GabaritoOficial): number =>
    !g.ativo ? 2 : (g.abrangencia ?? 'global') === 'global' ? 0 : 1;

  this.gabaritos.sort((a, b) =>
    prioridade(a) - prioridade(b) ||
    a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true })
  );
}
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
  get totalAtivos(): number { return this.gabaritos.filter(g => g.ativo && g.consolidado !== false).length; }
  novo(origem?: GabaritoOficial): void {
    if (this.ocupado || !this.listaCarregada || !this.podeCriar) return;
    this.acoesId = null;
    this.fecharQr();
    this.rascunho = { ...this.escopoInicial(), id: this.novoId(), nome: '', descricao: origem?.descricao ?? '', ativo: true, consolidado: false,
      respostas: origem ? [...origem.respostas] : Array(40).fill(null), avisos: Array(origem?.respostas.length ?? 40).fill('') };
    this.originalFormulario = JSON.stringify(this.dadosFormulario());
    this.mensagem = '';
  }
  editar(g: GabaritoOficial): void {
    if (this.ocupado || !this.listaCarregada || !this.podeLer) return;
    this.acoesId = null; this.fecharQr();
    this.rascunho = { ...g, abrangencia: g.abrangencia ?? 'global', cidade: g.cidade ?? '', idSetor: g.idSetor ?? '', consolidado: g.consolidado !== false, respostas: [...g.respostas], avisos: Array(g.respostas.length).fill('') };
    this.originalFormulario = JSON.stringify(this.dadosFormulario());
    this.mensagem = '';
  }
  cancelar(): void { if (this.ocupado) return; this.leitorAberto = false; this.rascunho = null; this.mensagem = ''; }
  marcar(q: number, a: Alternativa): void {
    if (!this.rascunho || this.leitorAberto || this.ocupado || this.respostasBloqueadas) return;
    if (!Number.isInteger(q) || q < 1 || q > this.rascunho.respostas.length || !this.alternativas.includes(a)) return;
    this.rascunho.respostas[q - 1] = a; this.rascunho.avisos[q - 1] = ''; this.mensagem = '';
  }
  abrirLeitor(): void { if (this.rascunho && !this.ocupado && !this.respostasBloqueadas) { this.leitorAberto = true; this.mensagem = ''; } }
  receberLeitura(leitura: RespostaLida[]): void {
    const rascunho = this.rascunho;
    if (!this.leitorAberto || !rascunho || this.ocupado || this.respostasBloqueadas) return;
    const porQuestao = new Map(leitura.map(r => [r.questao, r]));
    if (leitura.length !== rascunho.respostas.length || porQuestao.size !== rascunho.respostas.length || this.questoes.some(q => !porQuestao.has(q))) {
      this.mensagem = 'Leitura incompleta ou inválida. Tente novamente.'; return;
    }
    for (const q of this.questoes) {
      const r = porQuestao.get(q)!;
      const valida = r.status === 'marcada' && r.resposta !== null && this.alternativas.includes(r.resposta);
      rascunho.respostas[q - 1] = valida ? r.resposta : null;
      rascunho.avisos[q - 1] = valida ? '' : r.status === 'multipla' ? 'Múltipla' : r.status === 'em-branco' ? 'Em branco' : 'Conferir';
    }
    this.leitorAberto = false;
    this.mensagem = this.preenchidas === rascunho.respostas.length ? 'Respostas importadas. Confira antes de salvar.' : 'Resolva as questões sinalizadas.';
  }
  async salvar(consolidar = false): Promise<void> {
    if (consolidar ? !this.podeConsolidar : !this.podeSalvar) return;
    const candidato = this.dadosFormulario();
    if (!validarGabaritoOficial(candidato)) return;
    if (consolidar) candidato.consolidado = true;
    if (this.gabaritos.some(g => g.id !== candidato.id && (g.abrangencia ?? 'global') === candidato.abrangencia && (g.cidade ?? '') === candidato.cidade && (g.idSetor ?? '') === candidato.idSetor && g.nome.toLocaleLowerCase('pt-BR') === candidato.nome.toLocaleLowerCase('pt-BR'))) {
      this.mensagem = 'Já existe um gabarito com este nome.'; return;
    }
    const anterior = this.gabaritos.find(g => g.id === candidato.id);
    this.ocupado = true;
    try {
      if (consolidar && !(await this.alert.confirmar('Consolidar definitivamente? A quantidade e as respostas não poderão mais ser alteradas.'))) return;
      await this.repositorio.salvar(candidato, anterior);
      const setor = this.escopo.setorAtivo;
      this.gabaritos = [...this.gabaritos.filter(g => g.id !== candidato.id), candidato]
        .filter(g => !setor || this.escopo.disponivelNoSetor(g, this.dadosEscopo, setor));
      this.ordenarGabaritos();
      this.rascunho = null; this.originalFormulario = '';
      this.mensagem = candidato.consolidado ? 'Gabarito consolidado salvo.' : 'Rascunho salvo. Você pode editar as respostas antes de consolidar.';
    } catch (erro) {
      console.error('Falha ao salvar gabarito:', erro);
      this.mensagem = 'Não foi possível salvar. Confira a conexão, as permissões e se o gabarito foi alterado em outra sessão.';
    } finally { this.ocupado = false; }
  }
  async alternarAtivo(g: GabaritoOficial): Promise<void> {
    if (this.ocupado || !this.listaCarregada || !this.podeEditar(g)) return;
    this.ocupado = true;
    const atualizado: GabaritoOficial = { ...g, abrangencia: g.abrangencia ?? 'global', cidade: g.cidade ?? '', idSetor: g.idSetor ?? '', consolidado: g.consolidado !== false, ativo: !g.ativo };
    try {
      await this.repositorio.salvar(atualizado, g);
      this.gabaritos = this.gabaritos.map(item => item.id === g.id ? atualizado : item);
      this.ordenarGabaritos();
      this.acoesId = null; this.fecharQr(); this.mensagem = g.ativo ? 'Gabarito desativado.' : 'Gabarito reativado.';
    } catch (erro) {
      console.error('Falha ao alterar situação:', erro);
      this.mensagem = 'Não foi possível alterar a situação. Atualize a lista e tente novamente.';
    } finally { this.ocupado = false; }
  }
  fecharQr(): void { this.qrGabarito = null; this.qrImagem = ''; this.gerandoQr = false; }
  async mostrarQr(g: GabaritoOficial): Promise<void> {
    if (this.ocupado || !this.listaCarregada || !this.podeLer || g.consolidado === false) return;
    this.acoesId = null; this.fecharQr(); this.qrGabarito = g; this.gerandoQr = true; this.mensagem = '';
    try {
      const imagem = await QRCode.toDataURL(conteudoQrGabarito(g.id), { errorCorrectionLevel: 'M', margin: 4, scale: 12 });
      if (this.qrGabarito === g) this.qrImagem = imagem;
    } catch (erro) {
      console.error('Erro ao gerar QR Code do gabarito:', erro);
      if (this.qrGabarito === g) this.mensagem = 'Não foi possível gerar o QR Code.';
    }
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
