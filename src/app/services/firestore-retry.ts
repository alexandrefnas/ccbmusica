import { MonoTypeOperatorFunction, retry, throwError, timer } from 'rxjs';

// O SDK ja reconecta listeners ativos. So recriamos os encerrados por falhas temporarias.
// Erros de autorizacao/configuracao nao sao convertidos em sucesso nem repetidos em loop.
export function recuperarConsultaTemporaria<T>(): MonoTypeOperatorFunction<T> {
  return retry({ resetOnSuccess: true, delay: (erro, tentativa) => {
    const codigo = String(erro?.code ?? '').replace(/^firestore\//, '');
    if (!['unavailable', 'deadline-exceeded', 'aborted', 'resource-exhausted', 'internal', 'unknown'].includes(codigo)) {
      return throwError(() => erro);
    }
    return timer(Math.min(30000, 1000 * 2 ** Math.min(tentativa - 1, 5)));
  }});
}
