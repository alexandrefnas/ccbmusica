import { Alternativa, CoordenadaBolha, RespostaLida, LARGURA_OMR, ALTURA_OMR } from './gabarito-omr';

/** Processamento de uma imagem ja retificada, independente da interface Angular. */
export class ProcessadorOMR {
  constructor(private readonly cv: any, private readonly coordenadasBolhas: CoordenadaBolha[]) {}

  normalizar(corrigida: any): any {
    const cinza = new this.cv.Mat();
    const fundo = new this.cv.Mat();
    const binaria = new this.cv.Mat();
    try {
      this.cv.cvtColor(corrigida, cinza, this.cv.COLOR_RGBA2GRAY);
      this.cv.GaussianBlur(cinza, fundo, new this.cv.Size(0, 0), 21);
      binaria.create(cinza.rows, cinza.cols, this.cv.CV_8UC1);
      const pixels = cinza.data;
      const referencia = fundo.data;
      const saida = binaria.data;
      for (let i = 0; i < pixels.length; i++) {
        saida[i] = pixels[i] < referencia[i] * 0.75 ? 255 : 0;
      }
      // A distribuição assimétrica das bolhas permite rejeitar inversões.
      // Proteção experimental: uma imagem ambígua deve ser recapturada.
      const alinhamento = (invertido: boolean) => this.coordenadasBolhas.reduce((soma, b) => {
        const x = invertido ? LARGURA_OMR - b.x : b.x;
        const y = invertido ? ALTURA_OMR - b.y : b.y;
        return soma + this.medirRegiaoOMR(binaria, x, y, b.raio * 0.85, b.raio * 1.1);
      }, 0) / this.coordenadasBolhas.length;
      const normal = alinhamento(false);
      const invertido = alinhamento(true);
      if (normal < 0.16 || normal - invertido < 0.06) {
        throw new Error('Alinhamento ou orientação do cartão não confirmados. Posicione o cartão na vertical, com a questão 1 no alto à esquerda, e tente novamente.');
      }
      return binaria.clone();
    } finally {
      cinza.delete();
      fundo.delete();
      binaria.delete();
    }
  }

  lerRespostas(imagemBinaria: any, quantidade = 40): RespostaLida[] {
    if (!Number.isInteger(quantidade) || quantidade < 1 || quantidade > 40) throw new Error('Quantidade de questões inválida.');
    const resultado: RespostaLida[] = [];

    for (let questao = 1; questao <= quantidade; questao++) {
      const bolhasQuestao = this.coordenadasBolhas.filter(
        (item) => item.questao === questao,
      );

      const preenchimentos = {
        A: 0,
        B: 0,
        C: 0,
        D: 0,
      } satisfies Record<Alternativa, number>;

      for (const bolha of bolhasQuestao) {
        preenchimentos[bolha.alternativa] = this.calcularPreenchimento(
          imagemBinaria,
          bolha,
        );
      }

      resultado.push(this.classificarQuestao(questao, preenchimentos));
    }

    return resultado;
  }

  private calcularPreenchimento(imagem: any, bolha: CoordenadaBolha): number {
    return this.medirRegiaoOMR(imagem, bolha.x, bolha.y, 0, bolha.raio * 0.72);
  }

  private medirRegiaoOMR(imagem: any, x: number, y: number, interno: number, externo: number): number {
    const dados: Uint8Array = imagem.data;
    let escuros = 0;
    let total = 0;
    for (let py = Math.max(0, Math.floor(y - externo)); py <= Math.min(imagem.rows - 1, Math.ceil(y + externo)); py++) {
      for (let px = Math.max(0, Math.floor(x - externo)); px <= Math.min(imagem.cols - 1, Math.ceil(x + externo)); px++) {
        const d = (px-x)**2 + (py-y)**2;
        if (d < interno**2 || d > externo**2) continue;
        total++;
        if (dados[py * imagem.cols + px] !== 0) escuros++;
      }
    }
    return total ? escuros / total : 0;
  }

  private classificarQuestao(
    questao: number,
    preenchimentos: Record<Alternativa, number>,
  ): RespostaLida {
    const valores = Object.entries(preenchimentos) as [Alternativa, number][];
    const marcadas = valores.filter(([, valor]) => valor >= 0.70);
    const duvidosas = valores.filter(([, valor]) => valor > 0.35 && valor < 0.70);
    if (marcadas.length >= 2) return { questao, resposta: null, status: 'multipla', preenchimentos };
    if (duvidosas.length) return { questao, resposta: null, status: 'duvidosa', preenchimentos };
    if (marcadas.length === 1) return { questao, resposta: marcadas[0][0], status: 'marcada', preenchimentos };
    return { questao, resposta: null, status: 'em-branco', preenchimentos };
  }

}
