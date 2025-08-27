// smtpClient.js
import net from "net";
import tls from "tls";
import { Buffer } from "buffer";

const CRLF = "\r\n";

/**
 * Lê respostas do servidor SMTP (inclui multi-linha: "250-..." até "250 ...").
 */
function createLineReader(socket) {
  let buffer = ""; // Buffer que acumula os dados recebidos do socket até encontrar uma quebra de linha
  const listeners = []; // Lista de funções que serão chamadas quando uma linha completa for recebida
  const onData = (chunk) => { // Função chamada sempre que chegam novos dados do socket
    buffer += chunk.toString("utf8"); // Converte o chunk de dados recebido para string UTF-8 e adiciona ao buffer

    let idx;
    while ((idx = buffer.indexOf("\r\n")) >= 0) { // Procura continuamente por uma quebra de linha CRLF (\r\n) dentro do buffer
      const line = buffer.slice(0, idx); // Extrai a linha completa (do início até antes de \r\n)
      buffer = buffer.slice(idx + 2); // Remove a linha processada (incluindo o \r\n) do buffer
      listeners.forEach((fn) => fn(line)); // Notifica todos os listeners registrados, passando a linha encontrada
    }
  };
  socket.on("data", onData); // Registra a função onData para ser chamada sempre que o socket receber dados

  return { // Retorna uma API para o usuário interagir
    onLine(fn) { // Permite registrar novas funções que serão chamadas ao receber uma linha
      listeners.push(fn);
    },
    remove() { // Remove o listener do socket (interrompe a leitura de linhas)
      socket.off("data", onData);
    },
  };
}
/**
 * Aguarda uma resposta SMTP completa (tratando multi-linha).
 * Retorna { code, lines }.
 */
async function readResponse(socket) { // Função assíncrona que lê a resposta completa de um servidor via socket
  return new Promise((resolve, reject) => { // Retorna uma Promise que resolve quando recebemos a resposta completa
    const lines = []; // Array que vai armazenar todas as linhas recebidas do servidor
    let code = null; // Código numérico da resposta (ex: 220, 250, 354, etc.)
    const reader = createLineReader(socket); // Cria um leitor de linhas baseado no socket
    const onLine = (line) => { // Função chamada sempre que recebemos uma nova linha do servidor
      lines.push(line); // Armazena a linha recebida
      // Formato: 250-continua / 250 fim
      const m = line.match(/^(\d{3})([ -])(.*)$/);
      if (m) {
        const currentCode = parseInt(m[1], 10); // Extrai o código numérico (ex: 250)
        const sep = m[2]; // Identifica se é continuação ("-") ou final (" ")
        code = currentCode; // Atualiza o código principal
        if (sep === " ") { // Se o separador for espaço, significa que é a última linha da resposta
          reader.remove(); // Remove o listener do socket (não precisamos mais ler)
          resolve({ code, lines }); // Resolve a Promise retornando o código e todas as linhas
        }
      } else {
      // Linha fora do padrão. Alguns servers mandam banners estranhos.
        // Se já temos pelo menos uma com código, ignoramos. Caso contrário, continua.
      }
    };

    reader.onLine(onLine); // Registra o callback para processar cada linha recebida

    // Configura um timeout de segurança (20 segundos)
    // Se passar desse tempo sem resposta, rejeitamos a Promise
    socket.setTimeout(20000, () => {
      reader.remove();
      reject(new Error("Timeout aguardando resposta SMTP"));
    });

    // Se ocorrer um erro no socket, também rejeitamos a Promise
    socket.once("error", (err) => {
      reader.remove();
      reject(err);
    });
  });
}

function base64(str) {
  return Buffer.from(str, "utf8").toString("base64"); // Converte string em base64
}

function dotStuff(body) {
  return body.replace(/\r?\n\./g, "\r\n.."); // No bloco DATA do SMTP, duplica pontos no início de linha
}

function joinHeaders(headersObj) {
  return Object.entries(headersObj) // Converte objeto de headers em array [chave, valor]
    .map(([k, v]) => `${k}: ${v}`) // Transforma cada par em "Chave: Valor"
    .join(CRLF); // Junta tudo separado por CRLF
}

/**
 * Monta MIME:
 * - Se houver anexos: multipart/mixed
 * - Dentro dele, multipart/alternative (text/plain + text/html)
 */
function buildMime({ from, to, cc, bcc, subject, text, html, attachments = [] }) {
  const date = new Date().toUTCString(); // Gera a data atual em formato UTC para o cabeçalho "Date"
  const toList = Array.isArray(to) ? to.join(", ") : to; // Se "to" for array, junta em string separada por vírgula
  const ccList = cc ? (Array.isArray(cc) ? cc.join(", ") : cc) : undefined; // Se "cc" existir, trata como lista
  const bccList = bcc ? (Array.isArray(bcc) ? bcc.join(", ") : bcc) : undefined; // Se "bcc" existir, trata como lista
  const messageId = `<${Date.now()}.${Math.random().toString(36).slice(2)}@local>`; // Gera um ID único para a mensagem

  const headers = { // Cabeçalhos principais do e-mail
    "From": from, // Remetente
    "To": toList, // Destinatário(s)
    ...(ccList ? { "Cc": ccList } : {}), // Adiciona CC se existir
    ...(bccList ? { "Bcc": bccList } : {}), // Adiciona BCC se existir
    "Subject": subject ?? "", // Assunto (se não existir, fica vazio)
    "Date": date, // Data gerada acima
    "Message-ID": messageId, // ID único da mensagem
    "MIME-Version": "1.0" // Versão do MIME (fixo 1.0)
  };

  const altBoundary = `alt_${Math.random().toString(36).slice(2)}`; // Boundary para separar partes alternativas (text/html)
  const mixedBoundary = `mix_${Math.random().toString(36).slice(2)}`; // Boundary para separar anexos (mixed)

const textPart =
    `--${altBoundary}${CRLF}` + // Inicia a parte alternativa com o boundary
    `Content-Type: text/plain; charset="utf-8"${CRLF}` + // Define o tipo como texto simples UTF-8
    `Content-Transfer-Encoding: 7bit${CRLF}${CRLF}` + // Define a codificação como 7bit
    `${text || ""}${CRLF}`; // Conteúdo do e-mail em texto puro (ou vazio se não houver)

const htmlPart =
    `--${altBoundary}${CRLF}` + // Inicia outra parte alternativa com o mesmo boundary
    `Content-Type: text/html; charset="utf-8"${CRLF}` + // Define o tipo como HTML UTF-8
    `Content-Transfer-Encoding: 7bit${CRLF}${CRLF}` + // Define a codificação como 7bit
    `${html || ""}${CRLF}`; // Conteúdo do e-mail em HTML (ou vazio se não houver)

const altClosing = `--${altBoundary}--${CRLF}`; // Fecha o bloco multipart/alternative

const altBody =
    `Content-Type: multipart/alternative; boundary="${altBoundary}"${CRLF}${CRLF}` + // Cabeçalho multipart/alternative
    textPart + htmlPart + altClosing; // Junta as partes (texto e HTML) + fechamento

if (!attachments?.length) { // Se não houver anexos...
  // Sem anexos: retorna apenas os headers e o corpo multipart/alternative
  return `${joinHeaders(headers)}${CRLF}${altBody}`;
}

  // Com anexos: multipart/mixed contendo o alt e depois os anexos
  let mixedBody =
    `${joinHeaders(headers)}${CRLF}` + // Adiciona os cabeçalhos do e-mail
    `Content-Type: multipart/mixed; boundary="${mixedBoundary}"${CRLF}${CRLF}` + // Define que o corpo é multipart/mixed (para anexos)
    `--${mixedBoundary}${CRLF}${altBody}`; // Inicia a primeira parte (conteúdo alternativo: texto/HTML)

for (const att of attachments) { // Itera sobre cada anexo
  const { filename, contentBase64, contentType = "application/octet-stream" } = att; // Extrai nome, conteúdo (em base64) e tipo MIME (padrão binário)
  mixedBody +=
      `--${mixedBoundary}${CRLF}` + // Abre um novo bloco de anexo
      `Content-Type: ${contentType}; name="${filename}"${CRLF}` + // Tipo do arquivo + nome
      `Content-Transfer-Encoding: base64${CRLF}` + // Informa que o conteúdo está em base64
      `Content-Disposition: attachment; filename="${filename}"${CRLF}${CRLF}` + // Define como anexo + nome do arquivo
      `${contentBase64}${CRLF}`; // Adiciona o conteúdo já convertido em base64
}

mixedBody += `--${mixedBoundary}--${CRLF}`; // Fecha o multipart/mixed (último boundary)

return mixedBody; // Retorna o e-mail completo no formato MIME
}

export class SMTPClient { // Exporta a classe SMTPClient para uso em outros módulos
  constructor({ // Construtor da classe, recebe configuração do servidor SMTP
    host, // Endereço do servidor SMTP (ex: smtp.gmail.com)
    port = 587, // Porta do servidor (587 padrão para STARTTLS, 465 para TLS implícito)
    secure = false, // Define se a conexão é TLS implícito (true = porta 465)
    user, // Nome de usuário para autenticação SMTP
    pass, // Senha para autenticação SMTP
    helo = "localhost" // Nome usado no comando HELO/EHLO para se identificar ao servidor
  }) {
    this.cfg = { host, port, secure, user, pass, helo }; // Armazena as configurações dentro da instância da classe
  }

  async send({ from, to, cc, bcc, subject, text, html, attachments }) { // Método assíncrono para enviar e-mails
    const { host, port, secure, user, pass, helo } = this.cfg; // Extrai as configurações armazenadas na instância
    const rcpts = [] // Cria array vazio para juntar todos os destinatários
      .concat(to || []) // Adiciona destinatários "to", ou array vazio se undefined
      .concat(cc || []) // Adiciona destinatários "cc", ou array vazio se undefined
      .concat(bcc || []); // Adiciona destinatários "bcc", ou array vazio se undefined
    const recipients = Array.isArray(rcpts) ? rcpts : [rcpts]; // Garante que recipients seja sempre um array

    if (!from) throw new Error("Campo 'from' é obrigatório"); // Valida que o remetente foi informado
    if (!recipients.length) throw new Error("Ao menos um destinatário é obrigatório"); // Valida que existe pelo menos 1 destinatário

    const socket = secure // Decide como criar a conexão com o servidor SMTP
      ? tls.connect(port, host, { servername: host }) // Se secure = true, cria conexão TLS implícita
      : net.connect(port, host); // Caso contrário, cria conexão TCP normal (STARTTLS depois se necessário)
    
      // 1) Banner
    let resp = await readResponse(socket); // Aguarda a resposta inicial do servidor SMTP (banner de boas-vindas)
    if (resp.code !== 220) throw new Error("Falha no banner SMTP: " + resp.lines.join("\n")); // Valida se o código é 220 (pronto). Se não, lança erro com todas as linhas do banner

    // 2) EHLO
    socket.write(`EHLO ${helo}${CRLF}`); // Envia comando EHLO para se identificar ao servidor e descobrir recursos suportados
    resp = await readResponse(socket); // Lê a resposta do servidor ao EHLO
    if (resp.code !== 250) { // Se o servidor não respondeu 250 (OK para EHLO)
  // tenta HELO simples
  socket.write(`HELO ${helo}${CRLF}`); // Envia comando HELO tradicional como fallback
  resp = await readResponse(socket); // Lê a resposta do HELO
  if (resp.code !== 250) throw new Error("HELO/EHLO falhou: " + resp.lines.join("\n")); // Se ainda não retornar 250, lança erro com todas as linhas de resposta
  }

    // 3) STARTTLS se for porta 587 e não-secure
const supportsStartTLS = resp.lines.some(l => l.toUpperCase().includes("STARTTLS")); // Verifica se o servidor suporta STARTTLS olhando nas linhas de resposta do EHLO
if (!secure && supportsStartTLS) { // Se a conexão não é TLS implícito e o servidor suporta STARTTLS
  socket.write(`STARTTLS${CRLF}`); // Envia o comando STARTTLS
  resp = await readResponse(socket); // Aguarda resposta do servidor
  if (resp.code !== 220) throw new Error("STARTTLS falhou: " + resp.lines.join("\n")); // Código 220 indica que o servidor está pronto para iniciar TLS

  // Upgrade para TLS
  await new Promise((resolve, reject) => { // Promessa que resolve quando a conexão TLS estiver pronta
    socket.removeAllListeners("data"); // Remove listeners antigos para evitar conflito
    const secured = tls.connect({ socket, servername: host }, () => resolve()); // Cria uma nova conexão TLS sobre o socket existente
    // Hack: substitui métodos/props para continuar usando a mesma referência de socket
    socket.write = secured.write.bind(secured); // Redireciona write para a conexão TLS
    socket.on = secured.on.bind(secured); // Redireciona on para a conexão TLS
    socket.once = secured.once.bind(secured); // Redireciona once para a conexão TLS
    socket.setTimeout = secured.setTimeout.bind(secured); // Redireciona setTimeout
    socket.removeAllListeners = secured.removeAllListeners.bind(secured); // Redireciona removeAllListeners
  });

  // EHLO novamente após STARTTLS
  socket.write(`EHLO ${helo}${CRLF}`); // Envia EHLO novamente sobre a conexão TLS
  resp = await readResponse(socket); // Lê a resposta do servidor
  if (resp.code !== 250) throw new Error("EHLO pós-STARTTLS falhou: " + resp.lines.join("\n")); // Se não retornar 250, lança erro
}

    // 4) AUTH (se user/pass)
if (user && pass) { // Se usuário e senha foram fornecidos
  const supportsAuthLogin = resp.lines.some(l => /AUTH\b/i.test(l) && /LOGIN/i.test(l)); // Verifica se o servidor suporta AUTH LOGIN
  const supportsAuthPlain = resp.lines.some(l => /AUTH\b/i.test(l) && /PLAIN/i.test(l)); // Verifica se o servidor suporta AUTH PLAIN

  if (supportsAuthPlain) { // Se suportar AUTH PLAIN
    // AUTH PLAIN base64(\0user\0pass)
    const payload = base64(`\u0000${user}\u0000${pass}`); // Constrói payload PLAIN: \0usuário\0senha e converte em base64
    socket.write(`AUTH PLAIN ${payload}${CRLF}`); // Envia comando AUTH PLAIN com o payload
    resp = await readResponse(socket); // Aguarda resposta do servidor
    if (resp.code !== 235) throw new Error("AUTH PLAIN falhou: " + resp.lines.join("\n")); // 235 = autenticação bem-sucedida
  } else if (supportsAuthLogin) { // Se suportar AUTH LOGIN (modo interativo)
    socket.write(`AUTH LOGIN${CRLF}`); // Inicia o processo AUTH LOGIN
    resp = await readResponse(socket); // Aguarda resposta do servidor
    if (resp.code !== 334) throw new Error("AUTH LOGIN não aceito: " + resp.lines.join("\n")); // 334 = servidor solicita usuário
    socket.write(base64(user) + CRLF); // Envia usuário codificado em base64
    resp = await readResponse(socket); // Aguarda resposta do servidor
    if (resp.code !== 334) throw new Error("Usuário não aceito: " + resp.lines.join("\n")); // 334 = servidor solicita senha

    socket.write(base64(pass) + CRLF); // Envia senha codificada em base64
    resp = await readResponse(socket); // Aguarda resposta final do servidor
    if (resp.code !== 235) throw new Error("Senha não aceita: " + resp.lines.join("\n")); // 235 = autenticação bem-sucedida
  } else { // Caso o servidor não suporte nenhum dos dois métodos
    throw new Error("Servidor não anuncia AUTH PLAIN/Login"); // Lança erro informando que não há suporte
  }
}
  // 5) MAIL FROM
socket.write(`MAIL FROM:<${from}>${CRLF}`); // Envia comando MAIL FROM para informar o remetente
resp = await readResponse(socket); // Aguarda a resposta do servidor
if (resp.code !== 250) throw new Error("MAIL FROM falhou: " + resp.lines.join("\n")); // 250 = OK, se não, lança erro com todas as linhas de resposta

// 6) RCPT TO (para cada destinatário)
for (const rcpt of recipients) { // Itera sobre todos os destinatários (to, cc, bcc)
  socket.write(`RCPT TO:<${rcpt}>${CRLF}`); // Envia comando RCPT TO para informar cada destinatário
  resp = await readResponse(socket); // Aguarda resposta do servidor
  if (resp.code !== 250 && resp.code !== 251) { // 250 = destinatário aceito, 251 = encaminhamento OK
    throw new Error(`RCPT TO ${rcpt} falhou: ` + resp.lines.join("\n")); // Se não, lança erro indicando qual destinatário falhou
  }
}
// 7) DATA
socket.write(`DATA${CRLF}`); // Envia comando DATA para iniciar o envio do corpo da mensagem
resp = await readResponse(socket); // Aguarda resposta do servidor
if (resp.code !== 354) throw new Error("DATA não aceito: " + resp.lines.join("\n")); 
// 354 = servidor pronto para receber o corpo, se não, lança erro

// 8) Corpo MIME
const raw = buildMime({ from, to, cc, bcc, subject, text, html, attachments }); // Gera o corpo do e-mail no formato MIME, incluindo texto, HTML e anexos

const normalized = raw.replace(/\r?\n/g, CRLF); // Normaliza quebras de linha para CRLF (padrão SMTP)
const stuffed = dotStuff(normalized); // Aplica dot-stuffing: linhas que começam com "." viram ".." para SMTP
socket.write(stuffed + CRLF + `.${CRLF}`); // Envia o corpo do e-mail e finaliza com "\r\n.\r\n" (fim do DATA)

resp = await readResponse(socket); // Aguarda resposta do servidor após envio do corpo
if (resp.code !== 250) throw new Error("Envio do corpo falhou: " + resp.lines.join("\n")); // 250 = mensagem aceita, se não, lança erro

// 9) QUIT
socket.write(`QUIT${CRLF}`); // Envia comando QUIT para encerrar a sessão SMTP
await readResponse(socket); // Aguarda confirmação do servidor
socket.end(); // Fecha a conexão com o servidor
return { ok: true, message: "Enviado" }; // Retorna objeto indicando sucesso
  }
}