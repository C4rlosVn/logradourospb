'use strict';
// Leitura de senha no terminal sem mostrar o que é digitado.
// - Terminal interativo: lê tecla a tecla em modo "raw" (Enter confirma, Backspace apaga, Ctrl+C cancela).
// - Entrada redirecionada (ex.: script): lê linha a linha, sem eco.

let filaLinhas = null;
let esperando = [];

function lerLinhaRedirecionada() {
  if (!filaLinhas) {
    filaLinhas = [];
    let resto = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (d) => {
      resto += d;
      let i;
      while ((i = resto.indexOf('\n')) >= 0) {
        filaLinhas.push(resto.slice(0, i).replace(/\r$/, ''));
        resto = resto.slice(i + 1);
      }
      despachar();
    });
    process.stdin.on('end', () => {
      if (resto) filaLinhas.push(resto.replace(/\r$/, ''));
      resto = '';
      filaLinhas.fim = true;
      despachar();
    });
  }
  return new Promise((resolve) => {
    esperando.push(resolve);
    despachar();
  });
}
function despachar() {
  while (esperando.length && (filaLinhas.length || filaLinhas.fim)) esperando.shift()(filaLinhas.length ? filaLinhas.shift() : null);
}

function lerTeclas() {
  return new Promise((resolve) => {
    const stdin = process.stdin;
    let valor = '';
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    const aoDigitar = (txt) => {
      for (const ch of txt) {
        if (ch === '\r' || ch === '\n') {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.off('data', aoDigitar);
          process.stdout.write('\n');
          return resolve(valor);
        }
        if (ch === '\u0003') {
          stdin.setRawMode(false);
          process.stdout.write('\nCancelado.\n');
          process.exit(130);
        }
        if (ch === '\u007f' || ch === '\b') valor = valor.slice(0, -1);
        else if (ch >= ' ') valor += ch;
      }
    };
    stdin.on('data', aoDigitar);
  });
}

/** Mostra `rotulo` e lê uma senha sem exibi-la. Retorna null se a entrada terminar. */
async function lerSenha(rotulo) {
  process.stdout.write(rotulo);
  if (process.stdin.isTTY) return lerTeclas();
  const linha = await lerLinhaRedirecionada();
  process.stdout.write('\n');
  return linha;
}

/** Libera a entrada para o processo poder terminar. */
function encerrarEntrada() {
  process.stdin.pause();
  if (typeof process.stdin.unref === 'function') process.stdin.unref();
}

module.exports = { lerSenha, encerrarEntrada };
