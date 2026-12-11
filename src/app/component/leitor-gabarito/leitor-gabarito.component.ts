import {
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  Inject,
  OnDestroy,
  OnInit,
  Output,
  PLATFORM_ID,
  ViewChild,
} from '@angular/core';
import { CommonModule, isPlatformBrowser } from '@angular/common';

export type Alternativa = 'A' | 'B' | 'C' | 'D';

export type StatusLeitura = 'marcada' | 'em-branco' | 'multipla' | 'duvidosa';

export interface RespostaLida {
  questao: number;
  resposta: Alternativa | null;
  status: StatusLeitura;

  preenchimentos: Record<Alternativa, number>;
}

interface CoordenadaBolha {
  questao: number;
  alternativa: Alternativa;
  x: number;
  y: number;
  raio: number;
}

interface PontoMarcador {
  x: number;
  y: number;
  area: number;
}

interface ImagensProcessadas {
  visual: any;
  binaria: any;
}

interface CandidatoMarcador {
  marcador: PontoMarcador;

  largura: number;
  altura: number;

  proporcao: number;
  preenchimento: number;

  areaRetangulo: number;
}

interface ImagemBuscaMarcadores {
  imagem: any;
  escalaX: number;
  escalaY: number;
}

type ChaveMarcador =
  | 'superiorEsquerdo'
  | 'superiorDireito'
  | 'inferiorEsquerdo'
  | 'inferiorDireito';

@Component({
  selector: 'tcx-leitor-gabarito',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './leitor-gabarito.component.html',
  styleUrl: './leitor-gabarito.component.css',
})
export class LeitorGabaritoComponent implements OnInit, OnDestroy {
  @Output() leituraConcluida = new EventEmitter<RespostaLida[]>();

  @ViewChild('videoCamera')
  private videoRef!: ElementRef<HTMLVideoElement>;

  @ViewChild('canvasCaptura')
  private canvasRef!: ElementRef<HTMLCanvasElement>;

  @ViewChild('canvasProcessado')
  private canvasProcessadoRef!: ElementRef<HTMLCanvasElement>;

  @ViewChild('canvasMarcadores')
  private canvasMarcadoresRef!: ElementRef<HTMLCanvasElement>;

  private readonly isBrowser: boolean;
  private stream: MediaStream | null = null;

  private cv: any = null;

  private carregamentoOpenCv: Promise<void> | null = null;

 ultimosMarcadores: {
    superiorEsquerdo: PontoMarcador;
    superiorDireito: PontoMarcador;
    inferiorEsquerdo: PontoMarcador;
    inferiorDireito: PontoMarcador;
  } | null = null;

  carregandoOpenCv = true;
  cameraAtiva = false;
  processando = false;
  usouCorrecaoPerspectiva = false;
  mensagem = 'Carregando leitor...';

  respostas: RespostaLida[] = [];

  /**
   * Tamanho padrão para o qual toda foto será transformada.
   *
   * A proporção é aproximadamente a proporção de uma folha A4.
   */
  private readonly larguraPadrao = 912;
  private readonly alturaPadrao = 1072;

  /**
   * Posição dos centros dos marcadores após o warpPerspective.
   */
  private readonly marcadorDestinoX = 32;
  private readonly marcadorDestinoY = 32;

  private readonly larguraBuscaA4 = 900;
  private readonly alturaBuscaA4 = 1273;
  private readonly maximoCandidatosMarcadores = 24;
  private readonly debugLeitor = true;

  private coordenadasBolhas: CoordenadaBolha[] = [];


//  marcadorEmArraste:
//   | 'superiorEsquerdo'
//   | 'superiorDireito'
//   | 'inferiorEsquerdo'
//   | 'inferiorDireito'
//   | null = null;


marcadorEmArraste: ChaveMarcador | null = null;

marcadorSelecionado: ChaveMarcador | null = null;

zoomMarcadores = 1;

private readonly zoomMinimoMarcadores = 0.5;
private readonly zoomMaximoMarcadores = 4;
private readonly passoZoomMarcadores = 0.25;

private usarMarcadoresManuais = false;

modoAjusteMarcadores = false;


  constructor(@Inject(PLATFORM_ID) platformId: object) {
    this.isBrowser = isPlatformBrowser(platformId);
    this.coordenadasBolhas = this.gerarCoordenadasIniciais();
  }

  ngOnInit(): void {
    if (!this.isBrowser) {
      return;
    }

    void this.inicializarOpenCv();
  }

  private async inicializarOpenCv(): Promise<void> {
    try {
      await this.carregarOpenCv();
    } catch (erro) {
      console.error('Erro ao carregar o OpenCV:', erro);

      this.mensagem =
        erro instanceof Error
          ? erro.message
          : 'Não foi possível inicializar o leitor de gabarito.';
    }
  }

  ngOnDestroy(): void {
    this.pararCamera();
  }

  async iniciarCamera(): Promise<void> {
    console.log('Botão abrir câmera acionado');

    if (!this.isBrowser) {
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      this.mensagem = 'Este navegador não oferece suporte à câmera.';
      return;
    }

    try {
      this.pararCamera();

      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: {
            ideal: 'environment',
          },
          width: {
            ideal: 1920,
          },
          height: {
            ideal: 1080,
          },
        },
      });

      const video = this.videoRef.nativeElement;
      video.srcObject = this.stream;

      await video.play();

      this.cameraAtiva = true;
      this.mensagem = 'Posicione o gabarito dentro da moldura.';
    } catch (erro) {
      console.error('Erro ao acessar a câmera:', erro);

      this.cameraAtiva = false;
      this.mensagem =
        'Não foi possível acessar a câmera. Verifique a permissão do navegador.';
    }
  }

  pararCamera(): void {
    if (this.stream) {
      this.stream.getTracks().forEach((track) => track.stop());
      this.stream = null;
    }

    this.cameraAtiva = false;
  }

  async capturarEProcessar(): Promise<void> {
    if (!this.cameraAtiva || this.processando) {
      return;
    }

    try {
      await this.carregarOpenCv();
    } catch (erro) {
      console.error(erro);

      this.mensagem = 'O OpenCV não está disponível.';

      return;
    }

    this.processando = true;
    this.respostas = [];
    this.mensagem = 'Analisando gabarito...';

    let visual: any = null;
    let binaria: any = null;
    let debug: any = null;

    try {
      this.capturarFrame();

      const processadas = this.prepararImagem();

      visual = processadas.visual;
      binaria = processadas.binaria;

      this.respostas = this.lerRespostas(binaria);

      this.leituraConcluida.emit(this.respostas);

      debug = visual.clone();

      this.desenharAreasLeituraColoridas(debug);

      this.cv.imshow(this.canvasProcessadoRef.nativeElement, debug);

      this.mensagem = this.usouCorrecaoPerspectiva
        ? 'Leitura concluída com correção pelos marcadores.'
        : 'Leitura concluída sem correção de perspectiva.';
    } catch (erro) {
      console.error('Erro ao processar gabarito:', erro);

      this.mensagem =
        erro instanceof Error
          ? erro.message
          : 'Não foi possível processar o gabarito.';
    } finally {
      visual?.delete();
      binaria?.delete();
      debug?.delete();

      this.processando = false;
    }
  }

  async carregarImagem(event: Event): Promise<void> {
    console.log('Arquivo selecionado');

    const input = event.target as HTMLInputElement;
    const arquivo = input.files?.[0];

    if (!arquivo) {
      return;
    }
this.usarMarcadoresManuais = false;
this.marcadorEmArraste = null;
this.marcadorSelecionado = null;
this.ultimosMarcadores = null;
this.modoAjusteMarcadores = false;
this.zoomMarcadores = 1;
    try {
      await this.carregarOpenCv();
    } catch (erro) {
      console.error(erro);

      this.mensagem = 'O leitor ainda não está disponível.';

      input.value = '';
      return;
    }

    const imagem = new Image();
    const url = URL.createObjectURL(arquivo);

    imagem.onload = async () => {
      try {
        const canvas = this.canvasRef.nativeElement;

        canvas.width = imagem.naturalWidth;
        canvas.height = imagem.naturalHeight;

        const contexto = canvas.getContext('2d');

        if (!contexto) {
          throw new Error('Não foi possível abrir a imagem.');
        }

        contexto.drawImage(imagem, 0, 0);

        await this.processarCanvas();
      } finally {
        URL.revokeObjectURL(url);
        input.value = '';
      }
    };

    imagem.onerror = () => {
      URL.revokeObjectURL(url);
      this.mensagem = 'Não foi possível carregar a imagem.';
    };

    imagem.src = url;
  }

  private async processarCanvas(): Promise<void> {
    this.processando = true;
    this.respostas = [];
    this.mensagem = 'Analisando imagem...';

    let visual: any = null;
    let binaria: any = null;
    let debug: any = null;

    try {
      const processadas = this.prepararImagem();

      visual = processadas.visual;
      binaria = processadas.binaria;

      this.respostas = this.lerRespostas(binaria);

      this.leituraConcluida.emit(this.respostas);

      /*
       * Mostra a imagem corrigida normal.
       */
      debug = visual.clone();

      this.desenharAreasLeituraColoridas(debug);

      this.cv.imshow(this.canvasProcessadoRef.nativeElement, debug);

      this.mensagem = this.usouCorrecaoPerspectiva
        ? 'Leitura concluída com correção pelos marcadores.'
        : 'Leitura concluída sem correção de perspectiva.';
    } catch (erro) {
      console.error('Erro ao analisar imagem:', erro);

      this.mensagem =
        erro instanceof Error ? erro.message : 'Erro ao analisar a imagem.';
    } finally {
      visual?.delete();
      binaria?.delete();
      debug?.delete();

      this.processando = false;
    }
  }

  private desenharAreasLeituraColoridas(imagem: any): void {
    for (const bolha of this.coordenadasBolhas) {
      this.cv.circle(
        imagem,
        new this.cv.Point(Math.round(bolha.x), Math.round(bolha.y)),
        Math.round(bolha.raio * 0.72),
        new this.cv.Scalar(255, 0, 0, 255),
        2,
      );
    }
  }

  private desenharMarcadoresDetectados(imagem: any): void {
    if (!this.ultimosMarcadores) {
      return;
    }

    const marcadores = [
      {
        nome: 'SE',
        descricao: 'Superior esquerdo',
        ponto: this.ultimosMarcadores.superiorEsquerdo,
      },
      {
        nome: 'SD',
        descricao: 'Superior direito',
        ponto: this.ultimosMarcadores.superiorDireito,
      },
      {
        nome: 'IE',
        descricao: 'Inferior esquerdo',
        ponto: this.ultimosMarcadores.inferiorEsquerdo,
      },
      {
        nome: 'ID',
        descricao: 'Inferior direito',
        ponto: this.ultimosMarcadores.inferiorDireito,
      },
    ];

    for (const item of marcadores) {
      const x = Math.round(item.ponto.x);
      const y = Math.round(item.ponto.y);

      /*
       * Círculo externo.
       */
      this.cv.circle(
        imagem,
        new this.cv.Point(x, y),
        45,
        new this.cv.Scalar(255, 0, 0, 255),
        6,
      );

      /*
       * Ponto central.
       */
      this.cv.circle(
        imagem,
        new this.cv.Point(x, y),
        8,
        new this.cv.Scalar(0, 255, 0, 255),
        -1,
      );

      /*
       * Linhas em cruz para indicar o centro exato.
       */
      this.cv.line(
        imagem,
        new this.cv.Point(x - 60, y),
        new this.cv.Point(x + 60, y),
        new this.cv.Scalar(255, 0, 0, 255),
        3,
      );

      this.cv.line(
        imagem,
        new this.cv.Point(x, y - 60),
        new this.cv.Point(x, y + 60),
        new this.cv.Scalar(255, 0, 0, 255),
        3,
      );

      /*
       * Identificação do canto.
       */
      this.cv.putText(
        imagem,
        item.nome,
        new this.cv.Point(x + 20, y - 20),
        this.cv.FONT_HERSHEY_SIMPLEX,
        1.5,
        new this.cv.Scalar(255, 0, 0, 255),
        4,
      );

      /*
       * Coordenadas encontradas.
       */
      this.cv.putText(
        imagem,
        `x:${x} y:${y}`,
        new this.cv.Point(x + 20, y + 45),
        this.cv.FONT_HERSHEY_SIMPLEX,
        0.8,
        new this.cv.Scalar(255, 0, 0, 255),
        2,
      );
    }

    /*
     * Liga os quatro pontos para mostrar a área que será
     * usada no warpPerspective.
     */
    const se = this.ultimosMarcadores.superiorEsquerdo;
    const sd = this.ultimosMarcadores.superiorDireito;
    const ie = this.ultimosMarcadores.inferiorEsquerdo;
    const id = this.ultimosMarcadores.inferiorDireito;

    const corLinha = new this.cv.Scalar(0, 255, 0, 255);

    this.cv.line(
      imagem,
      new this.cv.Point(Math.round(se.x), Math.round(se.y)),
      new this.cv.Point(Math.round(sd.x), Math.round(sd.y)),
      corLinha,
      5,
    );

    this.cv.line(
      imagem,
      new this.cv.Point(Math.round(sd.x), Math.round(sd.y)),
      new this.cv.Point(Math.round(id.x), Math.round(id.y)),
      corLinha,
      5,
    );

    this.cv.line(
      imagem,
      new this.cv.Point(Math.round(id.x), Math.round(id.y)),
      new this.cv.Point(Math.round(ie.x), Math.round(ie.y)),
      corLinha,
      5,
    );

    this.cv.line(
      imagem,
      new this.cv.Point(Math.round(ie.x), Math.round(ie.y)),
      new this.cv.Point(Math.round(se.x), Math.round(se.y)),
      corLinha,
      5,
    );
  }

  private capturarFrame(): void {
    const video = this.videoRef.nativeElement;
    const canvas = this.canvasRef.nativeElement;

    if (!video.videoWidth || !video.videoHeight) {
      throw new Error('A câmera ainda não está pronta.');
    }

    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;

    const contexto = canvas.getContext('2d');

    if (!contexto) {
      throw new Error('Não foi possível capturar a imagem.');
    }

    contexto.drawImage(video, 0, 0, canvas.width, canvas.height);
  }

  private prepararImagem(): ImagensProcessadas {
    const origem = this.cv.imread(this.canvasRef.nativeElement);
    let corrigida: any = null;
    const cinza = new this.cv.Mat();
    const fundo = new this.cv.Mat();
    const binaria = new this.cv.Mat();
    try {
      this.usouCorrecaoPerspectiva = false;
      corrigida = this.corrigirPerspectivaPorMarcadores(origem);
      this.coordenadasBolhas = this.gerarCoordenadasIniciais();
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
        const x = invertido ? this.larguraPadrao - b.x : b.x;
        const y = invertido ? this.alturaPadrao - b.y : b.y;
        return soma + this.medirRegiaoOMR(binaria, x, y, b.raio * 0.85, b.raio * 1.1);
      }, 0) / this.coordenadasBolhas.length;
      const normal = alinhamento(false);
      const invertido = alinhamento(true);
      if (normal < 0.16 || normal - invertido < 0.06) {
        throw new Error('Alinhamento ou orientação do cartão não confirmados. Posicione o cartão na vertical, com a questão 1 no alto à esquerda, e tente novamente.');
      }
      this.usouCorrecaoPerspectiva = true;
      return { visual: corrigida.clone(), binaria: binaria.clone() };
    } finally {
      origem.delete();
      corrigida?.delete();
      cinza.delete();
      fundo.delete();
      binaria.delete();
    }
  }

  private corrigirPerspectivaPorMarcadores(origem: any): any {
    // const marcadores = this.localizarMarcadoresDeCanto(origem);
const marcadores =
  this.usarMarcadoresManuais &&
  this.ultimosMarcadores
    ? this.ultimosMarcadores
    : this.localizarMarcadoresDeCanto(origem);

    if (!marcadores) {
      throw new Error(
        'Não foi possível identificar corretamente os quatro marcadores.',
      );
    }
this.ultimosMarcadores = marcadores;
this.modoAjusteMarcadores = true;

    const {
      superiorEsquerdo: se,
      superiorDireito: sd,
      inferiorEsquerdo: ie,
      inferiorDireito: id,
    } = marcadores;

    // const destinoX = 30;
    // const destinoY = 25;

    // if (this.debugLeitor) {
    //   const imagemMarcadores = origem.clone();

    //   try {
    //     this.desenharMarcadoresDetectados(imagemMarcadores);

    //     this.cv.imshow(
    //       this.canvasMarcadoresRef.nativeElement,
    //       imagemMarcadores,
    //     );
    //   } finally {
    //     imagemMarcadores.delete();
    //   }
    // }

// this.desenharCanvasMarcadoresInterativo();
requestAnimationFrame(() => {
  this.desenharCanvasMarcadoresInterativo();
});

    const pontosOrigem = this.cv.matFromArray(4, 1, this.cv.CV_32FC2, [
      se.x,
      se.y,

      sd.x,
      sd.y,

      id.x,
      id.y,

      ie.x,
      ie.y,
    ]);

    // const pontosDestino = this.cv.matFromArray(4, 1, this.cv.CV_32FC2, [
    //   destinoX,
    //   destinoY,

    //   this.larguraPadrao - destinoX,
    //   destinoY,

    //   this.larguraPadrao - destinoX,
    //   this.alturaPadrao - destinoY,

    //   destinoX,
    //   this.alturaPadrao - destinoY,
    // ]);

    const pontosDestino = this.cv.matFromArray(4, 1, this.cv.CV_32FC2, [
      this.marcadorDestinoX,
      this.marcadorDestinoY,

      this.larguraPadrao - this.marcadorDestinoX,
      this.marcadorDestinoY,

      this.larguraPadrao - this.marcadorDestinoX,
      this.alturaPadrao - this.marcadorDestinoY,

      this.marcadorDestinoX,
      this.alturaPadrao - this.marcadorDestinoY,
    ]);

    const matriz = this.cv.getPerspectiveTransform(pontosOrigem, pontosDestino);

    const resultado = new this.cv.Mat();

    try {
      this.cv.warpPerspective(
        origem,
        resultado,
        matriz,
        new this.cv.Size(this.larguraPadrao, this.alturaPadrao),
        this.cv.INTER_LINEAR,
        this.cv.BORDER_CONSTANT,
        new this.cv.Scalar(255, 255, 255, 255),
      );

      return resultado.clone();
    } finally {
      pontosOrigem.delete();
      pontosDestino.delete();
      matriz.delete();
      resultado.delete();
    }
  }

private desenharCanvasMarcadoresInterativo(): void {
  if (!this.ultimosMarcadores) {
    return;
  }

  const canvasOrigem =
    this.canvasRef.nativeElement;

  const canvasMarcadores =
    this.canvasMarcadoresRef.nativeElement;

  canvasMarcadores.width =
    canvasOrigem.width;

  canvasMarcadores.height =
    canvasOrigem.height;

  const contexto =
    canvasMarcadores.getContext('2d');

  if (!contexto) {
    return;
  }

  contexto.clearRect(
    0,
    0,
    canvasMarcadores.width,
    canvasMarcadores.height,
  );

  contexto.drawImage(
    canvasOrigem,
    0,
    0,
    canvasMarcadores.width,
    canvasMarcadores.height,
  );

  const marcadores = [
    {
      chave: 'superiorEsquerdo' as const,
      nome: 'SE',
      ponto:
        this.ultimosMarcadores
          .superiorEsquerdo,
    },
    {
      chave: 'superiorDireito' as const,
      nome: 'SD',
      ponto:
        this.ultimosMarcadores
          .superiorDireito,
    },
    {
      chave: 'inferiorEsquerdo' as const,
      nome: 'IE',
      ponto:
        this.ultimosMarcadores
          .inferiorEsquerdo,
    },
    {
      chave: 'inferiorDireito' as const,
      nome: 'ID',
      ponto:
        this.ultimosMarcadores
          .inferiorDireito,
    },
  ];

  /*
   * Liga os quatro pontos.
   */
  const se =
    this.ultimosMarcadores
      .superiorEsquerdo;

  const sd =
    this.ultimosMarcadores
      .superiorDireito;

  const ie =
    this.ultimosMarcadores
      .inferiorEsquerdo;

  const id =
    this.ultimosMarcadores
      .inferiorDireito;

  contexto.beginPath();
  contexto.moveTo(se.x, se.y);
  contexto.lineTo(sd.x, sd.y);
  contexto.lineTo(id.x, id.y);
  contexto.lineTo(ie.x, ie.y);
  contexto.closePath();

  contexto.strokeStyle = '#00ff00';
  contexto.lineWidth = Math.max(
    canvasMarcadores.width * 0.002,
    3,
  );

  contexto.stroke();

  const raioMarcador = Math.max(
    canvasMarcadores.width * 0.012,
    25,
  );

  for (const item of marcadores) {
    // const selecionado =
    //   this.marcadorEmArraste ===
    //   item.chave;
const selecionado =
  this.marcadorSelecionado === item.chave;
    /*
     * Círculo externo.
     */
    contexto.beginPath();

    contexto.arc(
      item.ponto.x,
      item.ponto.y,
      raioMarcador,
      0,
      Math.PI * 2,
    );

    contexto.strokeStyle =
      selecionado
        ? '#ffff00'
        : '#ff0000';

    contexto.lineWidth = Math.max(
      canvasMarcadores.width * 0.003,
      4,
    );

    contexto.stroke();

    /*
     * Centro exato.
     */
    contexto.beginPath();

    contexto.arc(
      item.ponto.x,
      item.ponto.y,
      Math.max(raioMarcador * 0.18, 5),
      0,
      Math.PI * 2,
    );

    contexto.fillStyle = '#00ff00';
    contexto.fill();

    /*
     * Cruz central.
     */
    contexto.beginPath();

    contexto.moveTo(
      item.ponto.x - raioMarcador * 1.3,
      item.ponto.y,
    );

    contexto.lineTo(
      item.ponto.x + raioMarcador * 1.3,
      item.ponto.y,
    );

    contexto.moveTo(
      item.ponto.x,
      item.ponto.y - raioMarcador * 1.3,
    );

    contexto.lineTo(
      item.ponto.x,
      item.ponto.y + raioMarcador * 1.3,
    );

    contexto.strokeStyle = '#ff0000';
    contexto.lineWidth = Math.max(
      canvasMarcadores.width * 0.0015,
      2,
    );

    contexto.stroke();

    contexto.font =
      `bold ${Math.max(
        canvasMarcadores.width * 0.018,
        18,
      )}px Arial`;

    contexto.fillStyle = '#ff0000';

    contexto.fillText(
      item.nome,
      item.ponto.x + raioMarcador,
      item.ponto.y - raioMarcador,
    );
  }
}

iniciarArrasteMarcador(
  event: PointerEvent,
): void {
  if (!this.ultimosMarcadores) {
    return;
  }

  const posicao =
    this.obterPosicaoCanvasMarcadores(
      event,
    );

  const marcadores = [
    {
      chave:
        'superiorEsquerdo' as const,

      ponto:
        this.ultimosMarcadores
          .superiorEsquerdo,
    },
    {
      chave:
        'superiorDireito' as const,

      ponto:
        this.ultimosMarcadores
          .superiorDireito,
    },
    {
      chave:
        'inferiorEsquerdo' as const,

      ponto:
        this.ultimosMarcadores
          .inferiorEsquerdo,
    },
    {
      chave:
        'inferiorDireito' as const,

      ponto:
        this.ultimosMarcadores
          .inferiorDireito,
    },
  ];

  const maisProximo =
    marcadores
      .map((item) => ({
        ...item,

        distancia: Math.hypot(
          item.ponto.x - posicao.x,
          item.ponto.y - posicao.y,
        ),
      }))
      .sort(
        (a, b) =>
          a.distancia -
          b.distancia,
      )[0];

  /*
   * Distância máxima para selecionar o marcador.
   * Proporcional à resolução original.
   */
  const distanciaMaxima =
    Math.max(
      this.canvasMarcadoresRef
        .nativeElement.width * 0.04,
      60,
    );

  if (
    !maisProximo ||
    maisProximo.distancia >
      distanciaMaxima
  ) {
    return;
  }

  this.marcadorEmArraste =
    maisProximo.chave;

this.marcadorSelecionado =
  maisProximo.chave;

  this.usarMarcadoresManuais = true;

  const canvas =
    this.canvasMarcadoresRef
      .nativeElement;

  canvas.setPointerCapture(
    event.pointerId,
  );

  this.atualizarMarcadorEmArraste(
    posicao,
  );
}

moverMarcador(
  event: PointerEvent,
): void {
  if (!this.marcadorEmArraste) {
    return;
  }

  const posicao =
    this.obterPosicaoCanvasMarcadores(
      event,
    );

  this.atualizarMarcadorEmArraste(
    posicao,
  );
}

finalizarArrasteMarcador(
  event: PointerEvent,
): void {
  if (!this.marcadorEmArraste) {
    return;
  }

  const canvas =
    this.canvasMarcadoresRef
      .nativeElement;

  if (
    canvas.hasPointerCapture(
      event.pointerId,
    )
  ) {
    canvas.releasePointerCapture(
      event.pointerId,
    );
  }

  this.marcadorEmArraste = null;

  this.desenharCanvasMarcadoresInterativo();
}

private atualizarMarcadorEmArraste(
  posicao: {
    x: number;
    y: number;
  },
): void {
  if (
    !this.ultimosMarcadores ||
    !this.marcadorEmArraste
  ) {
    return;
  }

  const canvas =
    this.canvasMarcadoresRef
      .nativeElement;

  const x = Math.max(
    0,
    Math.min(
      posicao.x,
      canvas.width - 1,
    ),
  );

  const y = Math.max(
    0,
    Math.min(
      posicao.y,
      canvas.height - 1,
    ),
  );

  const marcador =
    this.ultimosMarcadores[
      this.marcadorEmArraste
    ];

  marcador.x = x;
  marcador.y = y;

  this.desenharCanvasMarcadoresInterativo();
}

private obterPosicaoCanvasMarcadores(
  event: PointerEvent,
): {
  x: number;
  y: number;
} {
  const canvas =
    this.canvasMarcadoresRef
      .nativeElement;

  const retangulo =
    canvas.getBoundingClientRect();

  /*
   * O canvas pode estar reduzido pelo CSS.
   * Converte a posição visual para a resolução real.
   */
  const escalaX =
    canvas.width /
    retangulo.width;

  const escalaY =
    canvas.height /
    retangulo.height;

  return {
    x:
      (
        event.clientX -
        retangulo.left
      ) *
      escalaX,

    y:
      (
        event.clientY -
        retangulo.top
      ) *
      escalaY,
  };
}

async aplicarAjusteMarcadores(): Promise<void> {
  if (
    !this.ultimosMarcadores ||
    this.processando
  ) {
    return;
  }

  this.usarMarcadoresManuais = true;

  this.mensagem =
    'Aplicando ajuste manual dos marcadores...';

  await this.processarCanvas();
}

async restaurarMarcadoresAutomaticos(): Promise<void> {
  if (this.processando) {
    return;
  }

  this.usarMarcadoresManuais = false;
  this.marcadorEmArraste = null;
  this.ultimosMarcadores = null;
this.marcadorSelecionado = null;
this.modoAjusteMarcadores = false;
this.zoomMarcadores = 1;

  this.mensagem =
    'Localizando marcadores automaticamente...';

  await this.processarCanvas();
}


aumentarZoomMarcadores(): void {
  this.zoomMarcadores = Math.min(
    this.zoomMarcadores +
      this.passoZoomMarcadores,
    this.zoomMaximoMarcadores,
  );
}

diminuirZoomMarcadores(): void {
  this.zoomMarcadores = Math.max(
    this.zoomMarcadores -
      this.passoZoomMarcadores,
    this.zoomMinimoMarcadores,
  );
}

restaurarZoomMarcadores(): void {
  this.zoomMarcadores = 1;
}

get percentualZoomMarcadores(): number {
  return Math.round(
    this.zoomMarcadores * 100,
  );
}

selecionarMarcador(
  marcador: ChaveMarcador,
): void {
  if (!this.ultimosMarcadores) {
    return;
  }

  this.marcadorSelecionado = marcador;

  this.desenharCanvasMarcadoresInterativo();
}

moverMarcadorSelecionado(
  deslocamentoX: number,
  deslocamentoY: number,
): void {
  if (
    !this.ultimosMarcadores ||
    !this.marcadorSelecionado
  ) {
    return;
  }

  const canvas =
    this.canvasMarcadoresRef.nativeElement;

  const marcador =
    this.ultimosMarcadores[
      this.marcadorSelecionado
    ];

  marcador.x = Math.max(
    0,
    Math.min(
      marcador.x + deslocamentoX,
      canvas.width - 1,
    ),
  );

  marcador.y = Math.max(
    0,
    Math.min(
      marcador.y + deslocamentoY,
      canvas.height - 1,
    ),
  );

  this.usarMarcadoresManuais = true;

  this.desenharCanvasMarcadoresInterativo();
}

@HostListener(
  'window:keydown',
  ['$event'],
)
aoPressionarTecla(
  event: KeyboardEvent,
): void {
  if (
    !this.modoAjusteMarcadores ||
    !this.marcadorSelecionado
  ) {
    return;
  }

  /*
   * Shift movimenta 5 pixels.
   * Sem Shift movimenta 1 pixel.
   */
  const passo =
    event.shiftKey ? 5 : 1;

  switch (event.key) {
    case 'ArrowLeft':
      event.preventDefault();

      this.moverMarcadorSelecionado(
        -passo,
        0,
      );
      break;

    case 'ArrowRight':
      event.preventDefault();

      this.moverMarcadorSelecionado(
        passo,
        0,
      );
      break;

    case 'ArrowUp':
      event.preventDefault();

      this.moverMarcadorSelecionado(
        0,
        -passo,
      );
      break;

    case 'ArrowDown':
      event.preventDefault();

      this.moverMarcadorSelecionado(
        0,
        passo,
      );
      break;
  }
}

  private criarImagemParaBuscaDeMarcadores(origem: any): ImagemBuscaMarcadores {
    const larguraOriginal = origem.cols;
    const alturaOriginal = origem.rows;

    const fatorLargura = this.larguraBuscaA4 / larguraOriginal;

    const fatorAltura = this.alturaBuscaA4 / alturaOriginal;

    const fator = Math.min(fatorLargura, fatorAltura, 1);

    if (fator === 1) {
      return {
        imagem: origem.clone(),
        escalaX: 1,
        escalaY: 1,
      };
    }

    const larguraBusca = Math.max(Math.round(larguraOriginal * fator), 1);

    const alturaBusca = Math.max(Math.round(alturaOriginal * fator), 1);

    const imagemBusca = new this.cv.Mat();

    this.cv.resize(
      origem,
      imagemBusca,
      new this.cv.Size(larguraBusca, alturaBusca),
      0,
      0,
      this.cv.INTER_AREA,
    );

    return {
      imagem: imagemBusca,
      escalaX: larguraOriginal / larguraBusca,
      escalaY: alturaOriginal / alturaBusca,
    };
  }

  private localizarMarcadoresDeCanto(origem: any): {
    superiorEsquerdo: PontoMarcador;
    superiorDireito: PontoMarcador;
    inferiorEsquerdo: PontoMarcador;
    inferiorDireito: PontoMarcador;
  } | null {
    const cinza = new this.cv.Mat();
    const binaria = new this.cv.Mat();
    const contornos = new this.cv.MatVector();
    const hierarquia = new this.cv.Mat();
    const candidatos: PontoMarcador[] = [];
    try {
      this.cv.cvtColor(origem, cinza, this.cv.COLOR_RGBA2GRAY);
      this.cv.threshold(cinza, binaria, 0, 255, this.cv.THRESH_BINARY_INV + this.cv.THRESH_OTSU);
      this.cv.findContours(binaria, contornos, hierarquia, this.cv.RETR_EXTERNAL, this.cv.CHAIN_APPROX_SIMPLE);
      const menorDimensao = Math.min(origem.cols, origem.rows);
      for (let i = 0; i < contornos.size(); i++) {
        const contorno = contornos.get(i);
        try {
          const r = this.cv.boundingRect(contorno);
          const area = r.width * r.height;
          const proporcao = r.width / r.height;
          if (Math.min(r.width, r.height) < 10 || Math.max(r.width, r.height) >= menorDimensao * 0.08 ||
              proporcao <= 0.7 || proporcao >= 1.4 || this.cv.contourArea(contorno) / area <= 0.78) continue;
          candidatos.push({ x: r.x + r.width / 2, y: r.y + r.height / 2, area });
        } finally { contorno.delete(); }
      }
      if (candidatos.length < 4) return null;
      const extremo = (valor: (p: PontoMarcador) => number, maximo: boolean) => candidatos.reduce((a, b) =>
        (maximo ? valor(b) > valor(a) : valor(b) < valor(a)) ? b : a);
      const se = extremo(p => p.x + p.y, false);
      const sd = extremo(p => p.x - p.y, true);
      const ie = extremo(p => p.x - p.y, false);
      const id = extremo(p => p.x + p.y, true);
      if (new Set([se, sd, ie, id]).size !== 4) return null;
      const distancia = (a: PontoMarcador, b: PontoMarcador) => Math.hypot(a.x-b.x, a.y-b.y);
      const largura = (distancia(se, sd) + distancia(ie, id)) / 2;
      const altura = (distancia(se, ie) + distancia(sd, id)) / 2;
      const areas = [se.area, sd.area, ie.area, id.area];
      if (largura < 150 || altura < 150 || largura / altura < 0.55 || largura / altura > 1.15 ||
          Math.max(...areas) / Math.min(...areas) > 3 ||
          !(se.x < sd.x && ie.x < id.x && se.y < ie.y && sd.y < id.y)) return null;
      return { superiorEsquerdo: se, superiorDireito: sd, inferiorEsquerdo: ie, inferiorDireito: id };
    } finally {
      cinza.delete(); binaria.delete(); contornos.delete(); hierarquia.delete();
    }
  }

  private localizarMarcadoresProximosDasBordas(origem: any): {
    superiorEsquerdo: PontoMarcador;
    superiorDireito: PontoMarcador;
    inferiorEsquerdo: PontoMarcador;
    inferiorDireito: PontoMarcador;
  } | null {
    const largura = origem.cols;
    const altura = origem.rows;

    const tentativas = [
      {
        larguraPercentual: 0.22,
        alturaPercentual: 0.18,
      },
      {
        larguraPercentual: 0.32,
        alturaPercentual: 0.27,
      },
      {
        larguraPercentual: 0.42,
        alturaPercentual: 0.36,
      },
    ];

    for (let tentativa = 0; tentativa < tentativas.length; tentativa++) {
      const configuracao = tentativas[tentativa];

      const larguraRegiao = Math.round(
        largura * configuracao.larguraPercentual,
      );

      const alturaRegiao = Math.round(altura * configuracao.alturaPercentual);

      // console.log(`Tentativa de marcadores ${tentativa + 1}:`, {
      //   larguraRegiao,
      //   alturaRegiao,
      // });

      if (this.debugLeitor) {
        console.log(`Tentativa de marcadores ${tentativa + 1}:`, {
          larguraRegiao,
          alturaRegiao,
        });
      }

      const superiorEsquerdo = this.localizarBlocoPretoNoCanto(
        origem,
        new this.cv.Rect(0, 0, larguraRegiao, alturaRegiao),
        'superior esquerdo',
        'superior-esquerdo',
      );

      const superiorDireito = this.localizarBlocoPretoNoCanto(
        origem,
        new this.cv.Rect(
          largura - larguraRegiao,
          0,
          larguraRegiao,
          alturaRegiao,
        ),
        'superior direito',
        'superior-direito',
      );

      const inferiorEsquerdo = this.localizarBlocoPretoNoCanto(
        origem,
        new this.cv.Rect(0, altura - alturaRegiao, larguraRegiao, alturaRegiao),
        'inferior esquerdo',
        'inferior-esquerdo',
      );

      const inferiorDireito = this.localizarBlocoPretoNoCanto(
        origem,
        new this.cv.Rect(
          largura - larguraRegiao,
          altura - alturaRegiao,
          larguraRegiao,
          alturaRegiao,
        ),
        'inferior direito',
        'inferior-direito',
      );

      if (
        !superiorEsquerdo ||
        !superiorDireito ||
        !inferiorEsquerdo ||
        !inferiorDireito
      ) {
        continue;
      }

      const marcadores = {
        superiorEsquerdo,
        superiorDireito,
        inferiorEsquerdo,
        inferiorDireito,
      };

      if (!this.validarMarcadores(marcadores, largura, altura)) {
        continue;
      }

      this.ultimosMarcadores = marcadores;

      return marcadores;
    }

    return null;
  }
  // private localizarMarcadoresGlobalmente(origem: any): {
  //   superiorEsquerdo: PontoMarcador;
  //   superiorDireito: PontoMarcador;
  //   inferiorEsquerdo: PontoMarcador;
  //   inferiorDireito: PontoMarcador;
  // } | null {
  //   /*
  //    * Cria uma cópia reduzida somente para localizar
  //    * os quatro quadrados pretos.
  //    *
  //    * A imagem original continua sendo usada posteriormente
  //    * pelo warpPerspective.
  //    */
  //   const busca = this.criarImagemParaBuscaDeMarcadores(origem);

  //   try {
  //     if (this.debugLeitor) {
  //       console.time('Busca dos marcadores');
  //       console.log('Imagem original:', {
  //         largura: origem.cols,
  //         altura: origem.rows,
  //       });

  //       console.log('Imagem usada na busca:', {
  //         largura: busca.imagem.cols,
  //         altura: busca.imagem.rows,
  //         escalaX: busca.escalaX,
  //         escalaY: busca.escalaY,
  //       });
  //     }

  //     const marcadoresReduzidos = this.localizarMarcadoresNaImagemReduzida(
  //       busca.imagem,
  //     );

  //     if (!marcadoresReduzidos) {
  //       return null;
  //     }

  //     /*
  //      * As coordenadas encontradas pertencem à imagem reduzida.
  //      * Converte novamente para a resolução da fotografia original.
  //      */
  //     const converterMarcador = (marcador: PontoMarcador): PontoMarcador => ({
  //       x: marcador.x * busca.escalaX,
  //       y: marcador.y * busca.escalaY,

  //       area: marcador.area * busca.escalaX * busca.escalaY,
  //     });

  //     const marcadoresOriginais = {
  //       superiorEsquerdo: converterMarcador(
  //         marcadoresReduzidos.superiorEsquerdo,
  //       ),

  //       superiorDireito: converterMarcador(marcadoresReduzidos.superiorDireito),

  //       inferiorEsquerdo: converterMarcador(
  //         marcadoresReduzidos.inferiorEsquerdo,
  //       ),

  //       inferiorDireito: converterMarcador(marcadoresReduzidos.inferiorDireito),
  //     };

  //     /*
  //      * A partir daqui os pontos voltaram a representar
  //      * a imagem original.
  //      */
  //     this.ultimosMarcadores = marcadoresOriginais;

  //     return marcadoresOriginais;
  //   } finally {
  //     if (this.debugLeitor) {
  //       console.timeEnd('Busca dos marcadores');
  //     }

  //     busca.imagem.delete();
  //   }
  // }

  private localizarMarcadoresNaImagemReduzida(origem: any): {
    superiorEsquerdo: PontoMarcador;
    superiorDireito: PontoMarcador;
    inferiorEsquerdo: PontoMarcador;
    inferiorDireito: PontoMarcador;
  } | null {
    const cinza = new this.cv.Mat();
    const suavizada = new this.cv.Mat();
    const binaria = new this.cv.Mat();

    const linhasHorizontais = new this.cv.Mat();
    const linhasVerticais = new this.cv.Mat();
    const linhas = new this.cv.Mat();
    const semLinhas = new this.cv.Mat();
    const fechada = new this.cv.Mat();

    const contornos = new this.cv.MatVector();
    const hierarquia = new this.cv.Mat();

    const menorDimensao = Math.min(origem.cols, origem.rows);

    /*
     * As linhas da moldura são longas e finas.
     * Os marcadores são blocos compactos.
     */
    let comprimentoLinha = Math.round(menorDimensao * 0.035);

    comprimentoLinha = Math.max(comprimentoLinha, 25);

    const kernelHorizontal = this.cv.getStructuringElement(
      this.cv.MORPH_RECT,
      new this.cv.Size(comprimentoLinha, 1),
    );

    const kernelVertical = this.cv.getStructuringElement(
      this.cv.MORPH_RECT,
      new this.cv.Size(1, comprimentoLinha),
    );

    const kernelFechamento = this.cv.getStructuringElement(
      this.cv.MORPH_RECT,
      new this.cv.Size(5, 5),
    );

    try {
      this.cv.cvtColor(origem, cinza, this.cv.COLOR_RGBA2GRAY);

      this.cv.GaussianBlur(cinza, suavizada, new this.cv.Size(3, 3), 0);

      /*
       * Marcadores e demais regiões escuras ficam brancos.
       */
      this.cv.threshold(
        suavizada,
        binaria,
        0,
        255,
        this.cv.THRESH_BINARY_INV | this.cv.THRESH_OTSU,
      );

      /*
       * Extrai somente linhas horizontais longas.
       */
      this.cv.morphologyEx(
        binaria,
        linhasHorizontais,
        this.cv.MORPH_OPEN,
        kernelHorizontal,
      );

      /*
       * Extrai somente linhas verticais longas.
       */
      this.cv.morphologyEx(
        binaria,
        linhasVerticais,
        this.cv.MORPH_OPEN,
        kernelVertical,
      );

      this.cv.bitwise_or(linhasHorizontais, linhasVerticais, linhas);

      /*
       * Remove as linhas da moldura.
       *
       * Isso é importante principalmente no marcador
       * inferior esquerdo, que aparece ligado à linha
       * inferior e à borda lateral.
       */
      this.cv.subtract(binaria, linhas, semLinhas);

      /*
       * Reconecta pequenas falhas dentro dos marcadores.
       */
      this.cv.morphologyEx(
        semLinhas,
        fechada,
        this.cv.MORPH_CLOSE,
        kernelFechamento,
      );

      /*
       * RETR_LIST também recupera contornos que ficaram
       * internos ou parcialmente ligados a outros elementos.
       */
      this.cv.findContours(
        fechada,
        contornos,
        hierarquia,
        this.cv.RETR_LIST,
        this.cv.CHAIN_APPROX_SIMPLE,
      );

      /*
       * Ainda não sabemos quantos pixels correspondem a 7 mm,
       * porque primeiro precisamos saber quanto da foto é folha.
       *
       * Por isso usamos uma faixa ampla. A semelhança entre
       * os quatro marcadores será validada depois.
       */
      const ladoMinimo = menorDimensao * 0.006;

      const ladoMaximo = menorDimensao * 0.1;

      const candidatos: CandidatoMarcador[] = [];

      for (let indice = 0; indice < contornos.size(); indice++) {
        const contorno = contornos.get(indice);

        const aproximado = new this.cv.Mat();

        try {
          const area = this.cv.contourArea(contorno);

          if (area <= 0) {
            continue;
          }

          const retangulo = this.cv.boundingRect(contorno);

          if (
            retangulo.width < ladoMinimo ||
            retangulo.height < ladoMinimo ||
            retangulo.width > ladoMaximo ||
            retangulo.height > ladoMaximo
          ) {
            continue;
          }

          const proporcao = retangulo.width / retangulo.height;

          /*
           * Tolerância para deformação de perspectiva.
           */
          if (proporcao < 0.68 || proporcao > 1.47) {
            continue;
          }

          const perimetro = this.cv.arcLength(contorno, true);

          this.cv.approxPolyDP(contorno, aproximado, perimetro * 0.035, true);

          /*
           * O marcador precisa realmente possuir quatro lados.
           */
          if (aproximado.rows !== 4) {
            continue;
          }

          if (!this.cv.isContourConvex(aproximado)) {
            continue;
          }

          const pontos = this.extrairPontosContorno(aproximado);

          /*
           * Os quatro ângulos precisam ser próximos de 90°.
           */
          if (!this.validarAngulosQuadrado(pontos)) {
            continue;
          }

          const areaRetangulo = retangulo.width * retangulo.height;

          const preenchimento = area / areaRetangulo;

          /*
           * Círculos ficam normalmente próximos de 0,78.
           * O quadrado preenchido tende a ficar mais próximo de 1.
           */
          if (preenchimento < 0.82) {
            continue;
          }

          /*
           * Compara a área do contorno com a área do
           * quadrilátero aproximado.
           */
          const areaAproximada = Math.abs(this.cv.contourArea(aproximado));

          const solidezQuadrilateral = area / Math.max(areaAproximada, 1);

          if (solidezQuadrilateral < 0.82 || solidezQuadrilateral > 1.18) {
            continue;
          }

          const momentos = this.cv.moments(contorno, false);

          if (Math.abs(momentos.m00) < 0.0001) {
            continue;
          }

          /*
           * Usa o centro real do contorno, não apenas
           * o centro do boundingRect.
           */
          const centroX = momentos.m10 / momentos.m00;

          const centroY = momentos.m01 / momentos.m00;

          candidatos.push({
            marcador: {
              x: centroX,
              y: centroY,
              area,
            },

            largura: retangulo.width,

            altura: retangulo.height,

            proporcao,
            preenchimento,
            areaRetangulo,
          });
        } finally {
          aproximado.delete();
          contorno.delete();
        }
      }

      const candidatosSemDuplicidade =
        this.removerCandidatosDuplicados(candidatos);

      if (this.debugLeitor) {
        console.table(
          candidatosSemDuplicidade.map((item) => ({
            x: Math.round(item.marcador.x),

            y: Math.round(item.marcador.y),

            largura: item.largura,

            altura: item.altura,

            proporcao: item.proporcao.toFixed(2),

            preenchimento: item.preenchimento.toFixed(2),

            area: Math.round(item.areaRetangulo),
          })),
        );
      }
      /*
       * Ordena por qualidade geométrica.
       */
      candidatosSemDuplicidade.sort((a, b) => {
        const erroA = Math.abs(1 - a.proporcao);

        const erroB = Math.abs(1 - b.proporcao);

        const qualidadeA =
          a.areaRetangulo * a.preenchimento * (1 - erroA * 0.5);

        const qualidadeB =
          b.areaRetangulo * b.preenchimento * (1 - erroB * 0.5);

        return qualidadeB - qualidadeA;
      });

      const candidatosPrincipais = candidatosSemDuplicidade.slice(
        0,
        this.maximoCandidatosMarcadores,
      );
      if (this.debugLeitor) {
        console.log(
          'Quadrados pretos confirmados:',
          candidatosPrincipais.length,
        );
      }
      if (candidatosPrincipais.length < 4) {
        return null;
      }

      const marcadores = this.encontrarMelhorConjuntoDeQuatroMarcadores(
        candidatosPrincipais,
        origem.cols,
        origem.rows,
      );

      if (!marcadores) {
        return null;
      }

      if (
        !this.validarMarcadoresGlobais(marcadores, origem.cols, origem.rows)
      ) {
        return null;
      }

      this.ultimosMarcadores = marcadores;

      return marcadores;
    } finally {
      cinza.delete();
      suavizada.delete();
      binaria.delete();

      linhasHorizontais.delete();
      linhasVerticais.delete();
      linhas.delete();
      semLinhas.delete();
      fechada.delete();

      kernelHorizontal.delete();
      kernelVertical.delete();
      kernelFechamento.delete();

      contornos.delete();
      hierarquia.delete();
    }
  }

  private extrairPontosContorno(contorno: any): Array<{
    x: number;
    y: number;
  }> {
    const pontos: Array<{
      x: number;
      y: number;
    }> = [];

    for (let indice = 0; indice < contorno.rows; indice++) {
      pontos.push({
        x: contorno.data32S[indice * 2],

        y: contorno.data32S[indice * 2 + 1],
      });
    }

    return pontos;
  }

  private validarAngulosQuadrado(
    pontos: Array<{
      x: number;
      y: number;
    }>,
  ): boolean {
    if (pontos.length !== 4) {
      return false;
    }

    const centro = {
      x: pontos.reduce((soma, ponto) => soma + ponto.x, 0) / 4,

      y: pontos.reduce((soma, ponto) => soma + ponto.y, 0) / 4,
    };

    /*
     * Ordena os pontos ao redor do centro.
     */
    const ordenados = [...pontos].sort(
      (a, b) =>
        Math.atan2(a.y - centro.y, a.x - centro.x) -
        Math.atan2(b.y - centro.y, b.x - centro.x),
    );

    for (let indice = 0; indice < 4; indice++) {
      const anterior = ordenados[(indice + 3) % 4];

      const atual = ordenados[indice];

      const proximo = ordenados[(indice + 1) % 4];

      const vetor1 = {
        x: anterior.x - atual.x,

        y: anterior.y - atual.y,
      };

      const vetor2 = {
        x: proximo.x - atual.x,

        y: proximo.y - atual.y,
      };

      const produtoEscalar = vetor1.x * vetor2.x + vetor1.y * vetor2.y;

      const modulo1 = Math.hypot(vetor1.x, vetor1.y);

      const modulo2 = Math.hypot(vetor2.x, vetor2.y);

      if (modulo1 === 0 || modulo2 === 0) {
        return false;
      }

      const cosseno = Math.max(
        -1,
        Math.min(1, produtoEscalar / (modulo1 * modulo2)),
      );

      const angulo = (Math.acos(cosseno) * 180) / Math.PI;

      /*
       * Perspectiva pode deformar os 90°,
       * mas não deve produzir ângulos extremos.
       */
      if (angulo < 65 || angulo > 115) {
        return false;
      }
    }

    return true;
  }

  private removerCandidatosDuplicados(
    candidatos: CandidatoMarcador[],
  ): CandidatoMarcador[] {
    const resultado: CandidatoMarcador[] = [];

    const ordenados = [...candidatos].sort(
      (a, b) => b.areaRetangulo - a.areaRetangulo,
    );

    for (const candidato of ordenados) {
      const distanciaMinima = Math.max(
        Math.min(candidato.largura, candidato.altura) * 0.5,
        5,
      );

      const jaExiste = resultado.some((existente) => {
        const distancia = Math.hypot(
          candidato.marcador.x - existente.marcador.x,

          candidato.marcador.y - existente.marcador.y,
        );

        return distancia < distanciaMinima;
      });

      if (!jaExiste) {
        resultado.push(candidato);
      }
    }

    return resultado;
  }

  private validarMarcadoresGlobais(
    marcadores: {
      superiorEsquerdo: PontoMarcador;
      superiorDireito: PontoMarcador;
      inferiorEsquerdo: PontoMarcador;
      inferiorDireito: PontoMarcador;
    },
    larguraImagem: number,
    alturaImagem: number,
  ): boolean {
    const {
      superiorEsquerdo: se,
      superiorDireito: sd,
      inferiorEsquerdo: ie,
      inferiorDireito: id,
    } = marcadores;

    /*
     * Ordem lógica.
     */
    if (se.x >= sd.x || ie.x >= id.x || se.y >= ie.y || sd.y >= id.y) {
      return false;
    }

    const larguraSuperior = Math.hypot(sd.x - se.x, sd.y - se.y);

    const larguraInferior = Math.hypot(id.x - ie.x, id.y - ie.y);

    const alturaEsquerda = Math.hypot(ie.x - se.x, ie.y - se.y);

    const alturaDireita = Math.hypot(id.x - sd.x, id.y - sd.y);

    /*
     * A folha precisa formar uma área relevante, mas não
     * precisa ocupar quase toda a fotografia.
     */
    if (
      larguraSuperior < larguraImagem * 0.2 ||
      larguraInferior < larguraImagem * 0.2 ||
      alturaEsquerda < alturaImagem * 0.28 ||
      alturaDireita < alturaImagem * 0.28
    ) {
      return false;
    }

    const larguraMedia = (larguraSuperior + larguraInferior) / 2;

    const alturaMedia = (alturaEsquerda + alturaDireita) / 2;

    /*
     * Relação aproximada da folha A4:
     * altura/largura ≈ 1,414.
     *
     * A perspectiva pode alterar bastante essa relação,
     * portanto usamos uma faixa tolerante.
     */
    const proporcaoFolha = alturaMedia / larguraMedia;

    if (proporcaoFolha < 0.9 || proporcaoFolha > 2.1) {
      return false;
    }

    const diferencaLargura =
      Math.abs(larguraSuperior - larguraInferior) /
      Math.max(larguraSuperior, larguraInferior);

    const diferencaAltura =
      Math.abs(alturaEsquerda - alturaDireita) /
      Math.max(alturaEsquerda, alturaDireita);

    if (diferencaLargura > 0.55 || diferencaAltura > 0.55) {
      return false;
    }

    return true;
  }

  private encontrarMelhorConjuntoDeQuatroMarcadores(
    candidatos: CandidatoMarcador[],
    larguraImagem: number,
    alturaImagem: number,
  ): {
    superiorEsquerdo: PontoMarcador;
    superiorDireito: PontoMarcador;
    inferiorEsquerdo: PontoMarcador;
    inferiorDireito: PontoMarcador;
  } | null {
    let melhorConjunto: {
      superiorEsquerdo: PontoMarcador;
      superiorDireito: PontoMarcador;
      inferiorEsquerdo: PontoMarcador;
      inferiorDireito: PontoMarcador;
    } | null = null;

    let melhorPontuacao = Number.NEGATIVE_INFINITY;

    for (let a = 0; a < candidatos.length - 3; a++) {
      for (let b = a + 1; b < candidatos.length - 2; b++) {
        for (let c = b + 1; c < candidatos.length - 1; c++) {
          for (let d = c + 1; d < candidatos.length; d++) {
            const grupo = [
              candidatos[a],
              candidatos[b],
              candidatos[c],
              candidatos[d],
            ];

            const ordenados = this.ordenarMarcadoresPorCanto(grupo);

            if (!ordenados) {
              continue;
            }

            const {
              superiorEsquerdo: se,
              superiorDireito: sd,
              inferiorEsquerdo: ie,
              inferiorDireito: id,
            } = ordenados;

            const larguraSuperior = Math.hypot(
              sd.marcador.x - se.marcador.x,

              sd.marcador.y - se.marcador.y,
            );

            const larguraInferior = Math.hypot(
              id.marcador.x - ie.marcador.x,

              id.marcador.y - ie.marcador.y,
            );

            const alturaEsquerda = Math.hypot(
              ie.marcador.x - se.marcador.x,

              ie.marcador.y - se.marcador.y,
            );

            const alturaDireita = Math.hypot(
              id.marcador.x - sd.marcador.x,

              id.marcador.y - sd.marcador.y,
            );

            /*
             * Os quatro marcadores devem formar uma região
             * relevante da fotografia.
             *
             * O limite é menor que o usado na busca rápida
             * porque a folha pode estar mais distante.
             */
            if (
              larguraSuperior < larguraImagem * 0.25 ||
              larguraInferior < larguraImagem * 0.25 ||
              alturaEsquerda < alturaImagem * 0.35 ||
              alturaDireita < alturaImagem * 0.35
            ) {
              continue;
            }

            const areas = grupo.map((item) => item.areaRetangulo);

            const menorArea = Math.min(...areas);

            const maiorArea = Math.max(...areas);

            /*
             * Com perspectiva, o marcador mais próximo pode
             * parecer maior, mas não deve ser absurdamente maior.
             */
            const proporcaoAreas = maiorArea / Math.max(menorArea, 1);

            if (proporcaoAreas > 2.1) {
              continue;
            }

            const ladosMedios = grupo.map(
              (item) => (item.largura + item.altura) / 2,
            );

            const menorLado = Math.min(...ladosMedios);

            const maiorLado = Math.max(...ladosMedios);

            if (maiorLado / Math.max(menorLado, 1) > 1.8) {
              continue;
            }

            const diferencaLargura =
              Math.abs(larguraSuperior - larguraInferior) /
              Math.max(larguraSuperior, larguraInferior);

            const diferencaAltura =
              Math.abs(alturaEsquerda - alturaDireita) /
              Math.max(alturaEsquerda, alturaDireita);

            if (diferencaLargura > 0.55 || diferencaAltura > 0.55) {
              continue;
            }

            const areaQuadrilatero = this.calcularAreaQuadrilatero(
              se.marcador,
              sd.marcador,
              id.marcador,
              ie.marcador,
            );

            const areaNormalizada =
              areaQuadrilatero / (larguraImagem * alturaImagem);

            const mediaPreenchimento =
              grupo.reduce((total, item) => total + item.preenchimento, 0) /
              grupo.length;

            const erroQuadradoMedio =
              grupo.reduce(
                (total, item) => total + Math.abs(1 - item.proporcao),
                0,
              ) / grupo.length;

            /*
             * Maior pontuação é melhor.
             *
             * O tamanho do quadrilátero tem o maior peso.
             * Dessa maneira, as bolhas de respostas não vencem:
             * elas ficam próximas umas das outras e formam um
             * quadrilátero muito menor.
             */
            const pontuacao =
              areaNormalizada * 10 +
              mediaPreenchimento * 2 -
              erroQuadradoMedio * 2 -
              diferencaLargura -
              diferencaAltura -
              Math.max(proporcaoAreas - 1, 0) * 0.25;

            if (pontuacao > melhorPontuacao) {
              melhorPontuacao = pontuacao;

              melhorConjunto = {
                superiorEsquerdo: se.marcador,

                superiorDireito: sd.marcador,

                inferiorEsquerdo: ie.marcador,

                inferiorDireito: id.marcador,
              };
            }
          }
        }
      }
    }

    if (!melhorConjunto) {
      return null;
    }

    console.log('Melhor conjunto global de marcadores:', {
      pontuacao: melhorPontuacao,

      marcadores: melhorConjunto,
    });

    this.ultimosMarcadores = melhorConjunto;

    return melhorConjunto;
  }

  private ordenarMarcadoresPorCanto(candidatos: CandidatoMarcador[]): {
    superiorEsquerdo: CandidatoMarcador;
    superiorDireito: CandidatoMarcador;
    inferiorEsquerdo: CandidatoMarcador;
    inferiorDireito: CandidatoMarcador;
  } | null {
    if (candidatos.length !== 4) {
      return null;
    }

    const porSoma = [...candidatos].sort(
      (a, b) => a.marcador.x + a.marcador.y - (b.marcador.x + b.marcador.y),
    );

    const porDiferenca = [...candidatos].sort(
      (a, b) => a.marcador.y - a.marcador.x - (b.marcador.y - b.marcador.x),
    );

    const superiorEsquerdo = porSoma[0];

    const inferiorDireito = porSoma[porSoma.length - 1];

    const superiorDireito = porDiferenca[0];

    const inferiorEsquerdo = porDiferenca[porDiferenca.length - 1];

    const unicos = new Set([
      superiorEsquerdo,
      superiorDireito,
      inferiorEsquerdo,
      inferiorDireito,
    ]);

    if (unicos.size !== 4) {
      return null;
    }

    return {
      superiorEsquerdo,
      superiorDireito,
      inferiorEsquerdo,
      inferiorDireito,
    };
  }

  private calcularAreaQuadrilatero(
    superiorEsquerdo: PontoMarcador,
    superiorDireito: PontoMarcador,
    inferiorDireito: PontoMarcador,
    inferiorEsquerdo: PontoMarcador,
  ): number {
    const pontos = [
      superiorEsquerdo,
      superiorDireito,
      inferiorDireito,
      inferiorEsquerdo,
    ];

    let area = 0;

    for (let indice = 0; indice < pontos.length; indice++) {
      const atual = pontos[indice];

      const proximo = pontos[(indice + 1) % pontos.length];

      area += atual.x * proximo.y - proximo.x * atual.y;
    }

    return Math.abs(area) / 2;
  }

  private localizarBlocoPretoNoCanto(
    origem: any,
    regiao: any,
    nome: string,
    canto:
      | 'superior-esquerdo'
      | 'superior-direito'
      | 'inferior-esquerdo'
      | 'inferior-direito',
  ): PontoMarcador | null {
    const recorte = origem.roi(regiao);

    const cinza = new this.cv.Mat();
    const suavizada = new this.cv.Mat();
    const binaria = new this.cv.Mat();
    const fechada = new this.cv.Mat();
    const distancia = new this.cv.Mat();

    /*
     * Evita considerar sombras ou faixas pretas que estejam
     * exatamente na extremidade da fotografia.
     */
    const margemExterna = Math.max(
      Math.round(Math.min(origem.cols, origem.rows) * 0.0025),
      3,
    );

    const larguraBusca = regiao.width - margemExterna * 2;

    const alturaBusca = regiao.height - margemExterna * 2;

    if (larguraBusca <= 0 || alturaBusca <= 0) {
      recorte.delete();
      cinza.delete();
      suavizada.delete();
      binaria.delete();
      fechada.delete();
      distancia.delete();

      return null;
    }

    const kernelFechamento = this.cv.getStructuringElement(
      this.cv.MORPH_RECT,
      new this.cv.Size(7, 7),
    );

    let areaBusca: any = null;
    let binariaBusca: any = null;

    try {
      this.cv.cvtColor(recorte, cinza, this.cv.COLOR_RGBA2GRAY);

      this.cv.GaussianBlur(cinza, suavizada, new this.cv.Size(3, 3), 0);

      /*
       * O OTSU adapta o limite à iluminação da fotografia.
       * As regiões escuras passam a ser brancas.
       */
      this.cv.threshold(
        suavizada,
        binaria,
        0,
        255,
        this.cv.THRESH_BINARY_INV | this.cv.THRESH_OTSU,
      );

      /*
       * Fecha pequenas falhas no preenchimento do quadrado.
       * Não usamos MORPH_OPEN, pois ele pode deformar ou
       * apagar marcadores ligados à moldura.
       */
      this.cv.morphologyEx(
        binaria,
        fechada,
        this.cv.MORPH_CLOSE,
        kernelFechamento,
      );

      /*
       * Remove apenas uma pequena faixa externa do recorte.
       * O marcador continua dentro da área de busca.
       */
      areaBusca = fechada.roi(
        new this.cv.Rect(
          margemExterna,
          margemExterna,
          larguraBusca,
          alturaBusca,
        ),
      );

      /*
       * A distância transformada mede quanto cada pixel preto
       * está distante do fundo branco.
       *
       * Linhas finas e textos:
       * distância pequena.
       *
       * Centro do quadrado preto de 7 mm:
       * distância grande.
       */
      this.cv.distanceTransform(areaBusca, distancia, this.cv.DIST_L2, 5);

      const resultado = this.cv.minMaxLoc(distancia);

      const distanciaMaxima = resultado.maxVal;

      const pontoMaximo = resultado.maxLoc;

      /*
       * O raio interno esperado do marcador deve ocupar pelo
       * menos cerca de 0,6% da menor dimensão da fotografia.
       */
      // const distanciaMinima = Math.min(origem.cols, origem.rows) * 0.006;

      const menorDimensao = Math.min(origem.cols, origem.rows);

      const distanciaMinima = Math.max(menorDimensao * 0.0035, 4);
      if (this.debugLeitor) {
        console.log(`Marcador ${nome}:`, {
          canto,
          xLocal: pontoMaximo.x,
          yLocal: pontoMaximo.y,
          distanciaMaxima,
          distanciaMinima,
        });
      }

      if (distanciaMaxima < distanciaMinima) {
        console.warn(
          `Nenhum bloco preto suficientemente espesso foi encontrado no canto ${nome}.`,
        );

        return null;
      }

      const x = regiao.x + margemExterna + pontoMaximo.x;

      const y = regiao.y + margemExterna + pontoMaximo.y;

      /*
       * Área estimada somente para diagnóstico.
       * O warpPerspective usa apenas x e y.
       */
      const ladoEstimado = distanciaMaxima * 2;

      const areaEstimada = ladoEstimado * ladoEstimado;

      if (this.debugLeitor) {
        console.log(`Marcador confirmado — ${nome}:`, {
          x: Math.round(x),
          y: Math.round(y),
          distanciaMaxima: Number(distanciaMaxima.toFixed(2)),
          ladoEstimado: Number(ladoEstimado.toFixed(2)),
        });
      }

      return {
        x,
        y,
        area: areaEstimada,
      };
    } finally {
      areaBusca?.delete();
      binariaBusca?.delete();

      recorte.delete();
      cinza.delete();
      suavizada.delete();
      binaria.delete();
      fechada.delete();
      distancia.delete();

      kernelFechamento.delete();
    }
  }

  private validarMarcadores(
    marcadores: {
      superiorEsquerdo: PontoMarcador;
      superiorDireito: PontoMarcador;
      inferiorEsquerdo: PontoMarcador;
      inferiorDireito: PontoMarcador;
    },
    larguraImagem: number,
    alturaImagem: number,
  ): boolean {
    const {
      superiorEsquerdo: se,
      superiorDireito: sd,
      inferiorEsquerdo: ie,
      inferiorDireito: id,
    } = marcadores;

    /*
     * Ordem lógica básica.
     */
    if (se.x >= sd.x || ie.x >= id.x || se.y >= ie.y || sd.y >= id.y) {
      return false;
    }

    const larguraSuperior = Math.hypot(sd.x - se.x, sd.y - se.y);

    const larguraInferior = Math.hypot(id.x - ie.x, id.y - ie.y);

    const alturaEsquerda = Math.hypot(ie.x - se.x, ie.y - se.y);

    const alturaDireita = Math.hypot(id.x - sd.x, id.y - sd.y);

    const larguraMedia = (larguraSuperior + larguraInferior) / 2;

    const alturaMedia = (alturaEsquerda + alturaDireita) / 2;

    const proporcaoEncontrada = alturaMedia / larguraMedia;

    /*
     * Folha A4 em retrato:
     * 297 / 210 ≈ 1,414.
     *
     * A fotografia pode possuir perspectiva, por isso
     * mantemos uma tolerância razoável.
     */
    if (proporcaoEncontrada < 1.15 || proporcaoEncontrada > 1.75) {
      return false;
    }

    /*
     * Os marcadores devem formar uma região suficientemente grande.
     */
    if (
      larguraSuperior < larguraImagem * 0.42 ||
      larguraInferior < larguraImagem * 0.42 ||
      alturaEsquerda < alturaImagem * 0.48 ||
      alturaDireita < alturaImagem * 0.48
    ) {
      return false;
    }

    const diferencaLargura =
      Math.abs(larguraSuperior - larguraInferior) /
      Math.max(larguraSuperior, larguraInferior);

    const diferencaAltura =
      Math.abs(alturaEsquerda - alturaDireita) /
      Math.max(alturaEsquerda, alturaDireita);

    /*
     * Tolerância maior para fotografias inclinadas.
     */
    if (diferencaLargura > 0.5 || diferencaAltura > 0.5) {
      return false;
    }

    return true;
  }

  private lerRespostas(imagemBinaria: any): RespostaLida[] {
    const resultado: RespostaLida[] = [];

    for (let questao = 1; questao <= 40; questao++) {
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

  private gerarCoordenadasIniciais(): CoordenadaBolha[] {
    // MSA-40-OMR-v2: coordenadas extraídas diretamente do PDF aprovado.
    const bolhas: { questao: number; alternativa: Alternativa; x: number; y: number; raioX: number; raioY: number }[] = [
      { questao: 1, alternativa: 'A', x: 0.110086, y: 0.041711, raioX: 0.019821, raioY: 0.016664 },
      { questao: 1, alternativa: 'B', x: 0.192675, y: 0.041711, raioX: 0.019821, raioY: 0.016664 },
      { questao: 1, alternativa: 'C', x: 0.276837, y: 0.041711, raioX: 0.022653, raioY: 0.019044 },
      { questao: 1, alternativa: 'D', x: 0.358640, y: 0.041711, raioX: 0.023125, raioY: 0.019441 },
      { questao: 2, alternativa: 'A', x: 0.110086, y: 0.089983, raioX: 0.019821, raioY: 0.016664 },
      { questao: 2, alternativa: 'B', x: 0.192675, y: 0.088660, raioX: 0.021316, raioY: 0.017920 },
      { questao: 2, alternativa: 'C', x: 0.275264, y: 0.089983, raioX: 0.020293, raioY: 0.017061 },
      { questao: 2, alternativa: 'D', x: 0.358640, y: 0.089983, raioX: 0.022496, raioY: 0.018912 },
      { questao: 3, alternativa: 'A', x: 0.110086, y: 0.137593, raioX: 0.022653, raioY: 0.019044 },
      { questao: 3, alternativa: 'B', x: 0.192675, y: 0.137593, raioX: 0.019979, raioY: 0.016796 },
      { questao: 3, alternativa: 'C', x: 0.276051, y: 0.137593, raioX: 0.022732, raioY: 0.019110 },
      { questao: 3, alternativa: 'D', x: 0.358640, y: 0.137593, raioX: 0.022653, raioY: 0.019044 },
      { questao: 4, alternativa: 'A', x: 0.110086, y: 0.185204, raioX: 0.022653, raioY: 0.019044 },
      { questao: 4, alternativa: 'B', x: 0.192675, y: 0.184543, raioX: 0.020215, raioY: 0.016994 },
      { questao: 4, alternativa: 'C', x: 0.276051, y: 0.185204, raioX: 0.019821, raioY: 0.016664 },
      { questao: 4, alternativa: 'D', x: 0.357066, y: 0.185204, raioX: 0.021316, raioY: 0.017920 },
      { questao: 5, alternativa: 'A', x: 0.110086, y: 0.233476, raioX: 0.022496, raioY: 0.018912 },
      { questao: 5, alternativa: 'B', x: 0.192675, y: 0.233476, raioX: 0.022653, raioY: 0.019044 },
      { questao: 5, alternativa: 'C', x: 0.274477, y: 0.233476, raioX: 0.021080, raioY: 0.017722 },
      { questao: 5, alternativa: 'D', x: 0.360213, y: 0.232815, raioX: 0.021316, raioY: 0.017920 },
      { questao: 6, alternativa: 'A', x: 0.110086, y: 0.281087, raioX: 0.020215, raioY: 0.016994 },
      { questao: 6, alternativa: 'B', x: 0.192675, y: 0.281748, raioX: 0.019821, raioY: 0.016664 },
      { questao: 6, alternativa: 'C', x: 0.276051, y: 0.281748, raioX: 0.022732, raioY: 0.019110 },
      { questao: 6, alternativa: 'D', x: 0.357853, y: 0.281748, raioX: 0.023125, raioY: 0.019441 },
      { questao: 7, alternativa: 'A', x: 0.110872, y: 0.331343, raioX: 0.021316, raioY: 0.017920 },
      { questao: 7, alternativa: 'B', x: 0.192675, y: 0.330020, raioX: 0.019821, raioY: 0.016664 },
      { questao: 7, alternativa: 'C', x: 0.276051, y: 0.330020, raioX: 0.019979, raioY: 0.016796 },
      { questao: 7, alternativa: 'D', x: 0.358640, y: 0.330020, raioX: 0.023125, raioY: 0.019441 },
      { questao: 8, alternativa: 'A', x: 0.110086, y: 0.376970, raioX: 0.022653, raioY: 0.019044 },
      { questao: 8, alternativa: 'B', x: 0.194248, y: 0.376970, raioX: 0.021316, raioY: 0.017920 },
      { questao: 8, alternativa: 'C', x: 0.275264, y: 0.376970, raioX: 0.020293, raioY: 0.017061 },
      { questao: 8, alternativa: 'D', x: 0.357066, y: 0.376970, raioX: 0.021316, raioY: 0.017920 },
      { questao: 9, alternativa: 'A', x: 0.110086, y: 0.424581, raioX: 0.019979, raioY: 0.016796 },
      { questao: 9, alternativa: 'B', x: 0.192675, y: 0.424581, raioX: 0.019821, raioY: 0.016664 },
      { questao: 9, alternativa: 'C', x: 0.277624, y: 0.424581, raioX: 0.021630, raioY: 0.018185 },
      { questao: 9, alternativa: 'D', x: 0.357853, y: 0.424581, raioX: 0.023125, raioY: 0.019441 },
      { questao: 10, alternativa: 'A', x: 0.110086, y: 0.472192, raioX: 0.022653, raioY: 0.019044 },
      { questao: 10, alternativa: 'B', x: 0.192675, y: 0.472192, raioX: 0.022653, raioY: 0.019044 },
      { questao: 10, alternativa: 'C', x: 0.276051, y: 0.472192, raioX: 0.022732, raioY: 0.019110 },
      { questao: 10, alternativa: 'D', x: 0.358640, y: 0.472853, raioX: 0.019821, raioY: 0.016664 },
      { questao: 11, alternativa: 'A', x: 0.110086, y: 0.519802, raioX: 0.022653, raioY: 0.019044 },
      { questao: 11, alternativa: 'B', x: 0.192675, y: 0.520464, raioX: 0.019979, raioY: 0.016796 },
      { questao: 11, alternativa: 'C', x: 0.276051, y: 0.520464, raioX: 0.022732, raioY: 0.019110 },
      { questao: 11, alternativa: 'D', x: 0.357853, y: 0.519802, raioX: 0.023046, raioY: 0.019375 },
      { questao: 12, alternativa: 'A', x: 0.110086, y: 0.568074, raioX: 0.022653, raioY: 0.019044 },
      { questao: 12, alternativa: 'B', x: 0.192675, y: 0.568074, raioX: 0.019979, raioY: 0.016796 },
      { questao: 12, alternativa: 'C', x: 0.276051, y: 0.568074, raioX: 0.022732, raioY: 0.019110 },
      { questao: 12, alternativa: 'D', x: 0.358640, y: 0.567413, raioX: 0.022810, raioY: 0.019177 },
      { questao: 13, alternativa: 'A', x: 0.110086, y: 0.615685, raioX: 0.022653, raioY: 0.019044 },
      { questao: 13, alternativa: 'B', x: 0.192675, y: 0.615685, raioX: 0.022653, raioY: 0.019044 },
      { questao: 13, alternativa: 'C', x: 0.274477, y: 0.615024, raioX: 0.021080, raioY: 0.017722 },
      { questao: 13, alternativa: 'D', x: 0.360213, y: 0.615024, raioX: 0.021316, raioY: 0.017920 },
      { questao: 14, alternativa: 'A', x: 0.110086, y: 0.663296, raioX: 0.022496, raioY: 0.018912 },
      { questao: 14, alternativa: 'B', x: 0.192675, y: 0.663296, raioX: 0.022496, raioY: 0.018912 },
      { questao: 14, alternativa: 'C', x: 0.277624, y: 0.663957, raioX: 0.021630, raioY: 0.018185 },
      { questao: 14, alternativa: 'D', x: 0.359426, y: 0.661974, raioX: 0.021394, raioY: 0.017986 },
      { questao: 15, alternativa: 'A', x: 0.110086, y: 0.710907, raioX: 0.020215, raioY: 0.016994 },
      { questao: 15, alternativa: 'B', x: 0.192675, y: 0.711568, raioX: 0.019821, raioY: 0.016664 },
      { questao: 15, alternativa: 'C', x: 0.277624, y: 0.710907, raioX: 0.021630, raioY: 0.018185 },
      { questao: 15, alternativa: 'D', x: 0.358640, y: 0.712891, raioX: 0.021316, raioY: 0.017920 },
      { questao: 16, alternativa: 'A', x: 0.110872, y: 0.761163, raioX: 0.021316, raioY: 0.017920 },
      { questao: 16, alternativa: 'B', x: 0.192675, y: 0.759840, raioX: 0.022417, raioY: 0.018846 },
      { questao: 16, alternativa: 'C', x: 0.275264, y: 0.759840, raioX: 0.020215, raioY: 0.016994 },
      { questao: 16, alternativa: 'D', x: 0.358640, y: 0.759840, raioX: 0.019821, raioY: 0.016664 },
      { questao: 17, alternativa: 'A', x: 0.110086, y: 0.807451, raioX: 0.020215, raioY: 0.016994 },
      { questao: 17, alternativa: 'B', x: 0.192675, y: 0.808112, raioX: 0.019821, raioY: 0.016664 },
      { questao: 17, alternativa: 'C', x: 0.277624, y: 0.808112, raioX: 0.021630, raioY: 0.018185 },
      { questao: 17, alternativa: 'D', x: 0.358640, y: 0.808112, raioX: 0.019821, raioY: 0.016664 },
      { questao: 18, alternativa: 'A', x: 0.110872, y: 0.856384, raioX: 0.019979, raioY: 0.016796 },
      { questao: 18, alternativa: 'B', x: 0.192675, y: 0.856384, raioX: 0.019821, raioY: 0.016664 },
      { questao: 18, alternativa: 'C', x: 0.276051, y: 0.857707, raioX: 0.021630, raioY: 0.018185 },
      { questao: 18, alternativa: 'D', x: 0.358640, y: 0.856384, raioX: 0.019979, raioY: 0.016796 },
      { questao: 19, alternativa: 'A', x: 0.110086, y: 0.903334, raioX: 0.021630, raioY: 0.018185 },
      { questao: 19, alternativa: 'B', x: 0.192675, y: 0.905979, raioX: 0.021316, raioY: 0.017920 },
      { questao: 19, alternativa: 'C', x: 0.276051, y: 0.905979, raioX: 0.021080, raioY: 0.017722 },
      { questao: 19, alternativa: 'D', x: 0.358640, y: 0.905979, raioX: 0.021080, raioY: 0.017722 },
      { questao: 20, alternativa: 'A', x: 0.110086, y: 0.952928, raioX: 0.020136, raioY: 0.016928 },
      { questao: 20, alternativa: 'B', x: 0.194248, y: 0.952267, raioX: 0.021394, raioY: 0.017986 },
      { questao: 20, alternativa: 'C', x: 0.276051, y: 0.950945, raioX: 0.021630, raioY: 0.018185 },
      { questao: 20, alternativa: 'D', x: 0.357066, y: 0.952928, raioX: 0.021316, raioY: 0.017920 },
      { questao: 21, alternativa: 'A', x: 0.657533, y: 0.040388, raioX: 0.021316, raioY: 0.017920 },
      { questao: 21, alternativa: 'B', x: 0.741695, y: 0.041049, raioX: 0.021316, raioY: 0.017920 },
      { questao: 21, alternativa: 'C', x: 0.823498, y: 0.041711, raioX: 0.020451, raioY: 0.017193 },
      { questao: 21, alternativa: 'D', x: 0.906087, y: 0.042372, raioX: 0.023046, raioY: 0.019375 },
      { questao: 22, alternativa: 'A', x: 0.658320, y: 0.089983, raioX: 0.019979, raioY: 0.016796 },
      { questao: 22, alternativa: 'B', x: 0.740122, y: 0.090644, raioX: 0.023046, raioY: 0.019375 },
      { questao: 22, alternativa: 'C', x: 0.823498, y: 0.088660, raioX: 0.021316, raioY: 0.017920 },
      { questao: 22, alternativa: 'D', x: 0.904514, y: 0.089983, raioX: 0.021316, raioY: 0.017920 },
      { questao: 23, alternativa: 'A', x: 0.657533, y: 0.137593, raioX: 0.022732, raioY: 0.019110 },
      { questao: 23, alternativa: 'B', x: 0.740122, y: 0.137593, raioX: 0.022653, raioY: 0.019044 },
      { questao: 23, alternativa: 'C', x: 0.823498, y: 0.137593, raioX: 0.022653, raioY: 0.019044 },
      { questao: 23, alternativa: 'D', x: 0.906087, y: 0.138916, raioX: 0.021394, raioY: 0.017986 },
      { questao: 24, alternativa: 'A', x: 0.657533, y: 0.185204, raioX: 0.019821, raioY: 0.016664 },
      { questao: 24, alternativa: 'B', x: 0.740122, y: 0.185204, raioX: 0.019821, raioY: 0.016664 },
      { questao: 24, alternativa: 'C', x: 0.823498, y: 0.185204, raioX: 0.022653, raioY: 0.019044 },
      { questao: 24, alternativa: 'D', x: 0.906087, y: 0.185204, raioX: 0.019821, raioY: 0.016664 },
      { questao: 25, alternativa: 'A', x: 0.658320, y: 0.233476, raioX: 0.022732, raioY: 0.019110 },
      { questao: 25, alternativa: 'B', x: 0.740122, y: 0.233476, raioX: 0.022496, raioY: 0.018912 },
      { questao: 25, alternativa: 'C', x: 0.823498, y: 0.233476, raioX: 0.019979, raioY: 0.016796 },
      { questao: 25, alternativa: 'D', x: 0.906874, y: 0.233476, raioX: 0.020215, raioY: 0.016994 },
      { questao: 26, alternativa: 'A', x: 0.655960, y: 0.281748, raioX: 0.021630, raioY: 0.018185 },
      { questao: 26, alternativa: 'B', x: 0.740122, y: 0.283071, raioX: 0.021316, raioY: 0.017920 },
      { questao: 26, alternativa: 'C', x: 0.823498, y: 0.283071, raioX: 0.021316, raioY: 0.017920 },
      { questao: 26, alternativa: 'D', x: 0.904514, y: 0.281748, raioX: 0.021473, raioY: 0.018052 },
      { questao: 27, alternativa: 'A', x: 0.657533, y: 0.331343, raioX: 0.021316, raioY: 0.017920 },
      { questao: 27, alternativa: 'B', x: 0.741695, y: 0.330682, raioX: 0.021316, raioY: 0.017920 },
      { questao: 27, alternativa: 'C', x: 0.823498, y: 0.330020, raioX: 0.020451, raioY: 0.017193 },
      { questao: 27, alternativa: 'D', x: 0.906087, y: 0.330020, raioX: 0.019743, raioY: 0.016598 },
      { questao: 28, alternativa: 'A', x: 0.657533, y: 0.376970, raioX: 0.019979, raioY: 0.016796 },
      { questao: 28, alternativa: 'B', x: 0.740122, y: 0.376970, raioX: 0.019821, raioY: 0.016664 },
      { questao: 28, alternativa: 'C', x: 0.823498, y: 0.376970, raioX: 0.022653, raioY: 0.019044 },
      { questao: 28, alternativa: 'D', x: 0.906087, y: 0.375647, raioX: 0.022024, raioY: 0.018515 },
      { questao: 29, alternativa: 'A', x: 0.657533, y: 0.424581, raioX: 0.022732, raioY: 0.019110 },
      { questao: 29, alternativa: 'B', x: 0.740122, y: 0.424581, raioX: 0.019821, raioY: 0.016664 },
      { questao: 29, alternativa: 'C', x: 0.823498, y: 0.424581, raioX: 0.022653, raioY: 0.019044 },
      { questao: 29, alternativa: 'D', x: 0.906087, y: 0.424581, raioX: 0.019979, raioY: 0.016796 },
      { questao: 30, alternativa: 'A', x: 0.657533, y: 0.472192, raioX: 0.022732, raioY: 0.019110 },
      { questao: 30, alternativa: 'B', x: 0.740122, y: 0.472853, raioX: 0.022653, raioY: 0.019044 },
      { questao: 30, alternativa: 'C', x: 0.823498, y: 0.472853, raioX: 0.019821, raioY: 0.016664 },
      { questao: 30, alternativa: 'D', x: 0.906087, y: 0.472192, raioX: 0.019821, raioY: 0.016664 },
      { questao: 31, alternativa: 'A', x: 0.656747, y: 0.518480, raioX: 0.020923, raioY: 0.017590 },
      { questao: 31, alternativa: 'B', x: 0.739336, y: 0.520464, raioX: 0.023046, raioY: 0.019375 },
      { questao: 31, alternativa: 'C', x: 0.823498, y: 0.520464, raioX: 0.022653, raioY: 0.019044 },
      { questao: 31, alternativa: 'D', x: 0.906874, y: 0.520464, raioX: 0.020215, raioY: 0.016994 },
      { questao: 32, alternativa: 'A', x: 0.657533, y: 0.569397, raioX: 0.021394, raioY: 0.017986 },
      { questao: 32, alternativa: 'B', x: 0.741695, y: 0.567413, raioX: 0.021394, raioY: 0.017986 },
      { questao: 32, alternativa: 'C', x: 0.823498, y: 0.568074, raioX: 0.022653, raioY: 0.019044 },
      { questao: 32, alternativa: 'D', x: 0.906874, y: 0.568074, raioX: 0.020215, raioY: 0.016994 },
      { questao: 33, alternativa: 'A', x: 0.656747, y: 0.615685, raioX: 0.020923, raioY: 0.017590 },
      { questao: 33, alternativa: 'B', x: 0.741695, y: 0.615024, raioX: 0.021394, raioY: 0.017986 },
      { questao: 33, alternativa: 'C', x: 0.823498, y: 0.615685, raioX: 0.022653, raioY: 0.019044 },
      { questao: 33, alternativa: 'D', x: 0.906874, y: 0.615685, raioX: 0.020215, raioY: 0.016994 },
      { questao: 34, alternativa: 'A', x: 0.658320, y: 0.663296, raioX: 0.022732, raioY: 0.019110 },
      { questao: 34, alternativa: 'B', x: 0.741695, y: 0.663296, raioX: 0.021080, raioY: 0.017722 },
      { questao: 34, alternativa: 'C', x: 0.823498, y: 0.663296, raioX: 0.019979, raioY: 0.016796 },
      { questao: 34, alternativa: 'D', x: 0.906874, y: 0.663296, raioX: 0.020215, raioY: 0.016994 },
      { questao: 35, alternativa: 'A', x: 0.657533, y: 0.711568, raioX: 0.019979, raioY: 0.016796 },
      { questao: 35, alternativa: 'B', x: 0.740122, y: 0.712891, raioX: 0.021316, raioY: 0.017920 },
      { questao: 35, alternativa: 'C', x: 0.823498, y: 0.710907, raioX: 0.019979, raioY: 0.016796 },
      { questao: 35, alternativa: 'D', x: 0.906087, y: 0.711568, raioX: 0.022496, raioY: 0.018912 },
      { questao: 36, alternativa: 'A', x: 0.658320, y: 0.758518, raioX: 0.021866, raioY: 0.018383 },
      { questao: 36, alternativa: 'B', x: 0.739336, y: 0.760501, raioX: 0.021630, raioY: 0.018185 },
      { questao: 36, alternativa: 'C', x: 0.823498, y: 0.759179, raioX: 0.020215, raioY: 0.016994 },
      { questao: 36, alternativa: 'D', x: 0.906087, y: 0.759840, raioX: 0.019821, raioY: 0.016664 },
      { questao: 37, alternativa: 'A', x: 0.658320, y: 0.808112, raioX: 0.022732, raioY: 0.019110 },
      { questao: 37, alternativa: 'B', x: 0.740909, y: 0.808774, raioX: 0.021630, raioY: 0.018185 },
      { questao: 37, alternativa: 'C', x: 0.823498, y: 0.807451, raioX: 0.020215, raioY: 0.016994 },
      { questao: 37, alternativa: 'D', x: 0.906087, y: 0.808112, raioX: 0.019821, raioY: 0.016664 },
      { questao: 38, alternativa: 'A', x: 0.655960, y: 0.856384, raioX: 0.021630, raioY: 0.018185 },
      { questao: 38, alternativa: 'B', x: 0.738549, y: 0.855723, raioX: 0.021237, raioY: 0.017854 },
      { questao: 38, alternativa: 'C', x: 0.825071, y: 0.855723, raioX: 0.021394, raioY: 0.017986 },
      { questao: 38, alternativa: 'D', x: 0.906874, y: 0.857046, raioX: 0.022653, raioY: 0.019044 },
      { questao: 39, alternativa: 'A', x: 0.658320, y: 0.905979, raioX: 0.021316, raioY: 0.017920 },
      { questao: 39, alternativa: 'B', x: 0.740909, y: 0.905318, raioX: 0.021630, raioY: 0.018185 },
      { questao: 39, alternativa: 'C', x: 0.823498, y: 0.903995, raioX: 0.022732, raioY: 0.019110 },
      { questao: 39, alternativa: 'D', x: 0.906087, y: 0.903334, raioX: 0.021630, raioY: 0.018185 },
      { questao: 40, alternativa: 'A', x: 0.657533, y: 0.952928, raioX: 0.019979, raioY: 0.016796 },
      { questao: 40, alternativa: 'B', x: 0.740122, y: 0.952928, raioX: 0.019979, raioY: 0.016796 },
      { questao: 40, alternativa: 'C', x: 0.823498, y: 0.951606, raioX: 0.021316, raioY: 0.017920 },
      { questao: 40, alternativa: 'D', x: 0.906087, y: 0.952928, raioX: 0.019979, raioY: 0.016796 },
    ];
    const largura = this.larguraPadrao - 2 * this.marcadorDestinoX;
    const altura = this.alturaPadrao - 2 * this.marcadorDestinoY;
    return bolhas.map(b => ({ questao: b.questao, alternativa: b.alternativa,
      x: this.marcadorDestinoX + b.x * largura,
      y: this.marcadorDestinoY + b.y * altura,
      raio: Math.min(b.raioX * largura, b.raioY * altura),
    }));
  }

  private carregarOpenCv(): Promise<void> {
    if (!this.isBrowser) {
      return Promise.reject(
        new Error('O OpenCV só pode ser carregado no navegador.'),
      );
    }

    if (this.cv?.Mat) {
      return Promise.resolve();
    }

    if (this.carregamentoOpenCv) {
      return this.carregamentoOpenCv;
    }

    this.carregandoOpenCv = true;

    this.carregamentoOpenCv = new Promise<void>((resolve, reject) => {
      let finalizado = false;
      let intervalo: number | null = null;

      const timeout = window.setTimeout(() => {
        falhar('Tempo excedido ao inicializar o OpenCV.');
      }, 60_000);

      const limparVerificacoes = (): void => {
        if (intervalo !== null) {
          window.clearInterval(intervalo);
          intervalo = null;
        }

        window.clearTimeout(timeout);
      };

      const concluir = (): void => {
        if (finalizado) {
          return;
        }

        const instanciaCv = (globalThis as any).cv;

        if (!instanciaCv?.Mat) {
          return;
        }

        finalizado = true;
        limparVerificacoes();

        this.cv = instanciaCv;
        this.carregandoOpenCv = false;
        this.mensagem = 'Leitor pronto.';

        // console.log('OpenCV inicializado com sucesso.');

        /*
         * Não passe instanciaCv no resolve.
         * O objeto cv possui um método then próprio.
         */
        resolve();
      };

      const falhar = (mensagem: string): void => {
        if (finalizado) {
          return;
        }

        finalizado = true;
        limparVerificacoes();

        this.carregamentoOpenCv = null;
        this.carregandoOpenCv = false;
        this.mensagem = mensagem;

        reject(new Error(mensagem));
      };

      /*
       * Como falhar() é uma function normal, precisamos manter
       * o contexto do componente.
       */
      // falhar = falhar.bind(this);

      const iniciarVerificacao = (): void => {
        concluir();

        if (finalizado) {
          return;
        }

        intervalo = window.setInterval(() => {
          concluir();
        }, 100);
      };

      const cvExistente = (globalThis as any).cv;

      if (cvExistente) {
        const callbackAnterior = cvExistente.onRuntimeInitialized;

        cvExistente.onRuntimeInitialized = () => {
          if (typeof callbackAnterior === 'function') {
            callbackAnterior();
          }

          concluir();
        };

        iniciarVerificacao();
        return;
      }

      const scriptExistente = document.querySelector<HTMLScriptElement>(
        'script[data-opencv-loader="true"]',
      );

      if (scriptExistente) {
        scriptExistente.remove();
      }

      const script = document.createElement('script');

      script.dataset['opencvLoader'] = 'true';

      script.src = new URL('opencv/opencv.js', document.baseURI).href;

      script.async = true;

      script.onload = () => {
        // console.log(`Arquivo OpenCV carregado: ${script.src}`);

        const instanciaCv = (globalThis as any).cv;

        if (!instanciaCv) {
          falhar('O arquivo foi carregado, mas window.cv não foi criado.');
          return;
        }

        const callbackAnterior = instanciaCv.onRuntimeInitialized;

        instanciaCv.onRuntimeInitialized = () => {
          if (typeof callbackAnterior === 'function') {
            callbackAnterior();
          }

          concluir();
        };

        iniciarVerificacao();
      };

      script.onerror = () => {
        falhar(`Falha ao carregar o OpenCV em: ${script.src}`);
      };

      document.head.appendChild(script);
    });

    return this.carregamentoOpenCv;
  }
}
