# api-email — SMTP Engine via TCP Socket

> Implementação de envio de e-mails com comunicação SMTP construída
> manualmente sobre TCP raw socket, sem abstrações de bibliotecas de terceiros.

![Node.js](https://img.shields.io/badge/Node.js-18+-339933?style=flat-square&logo=nodedotjs&logoColor=white)
![Express](https://img.shields.io/badge/Express-4-000000?style=flat-square&logo=express&logoColor=white)
![License](https://img.shields.io/badge/License-MIT-green?style=flat-square)

---

## Sobre o Projeto

A maioria dos desenvolvedores envia e-mails usando Nodemailer ou SDKs
prontos. Este projeto faz diferente: implementa o protocolo **SMTP do zero**,
abrindo uma conexão TCP direta com o servidor de e-mail e conduzindo
o handshake manualmente — comando a comando, resposta a resposta.

O objetivo foi entender e implementar o protocolo em sua camada mais baixa,
construindo as abstrações necessárias para leitura assíncrona de dados
fragmentados vindos de um socket.

---

## O Diferencial Técnico

Protocolos como SMTP trafegam dados em streams TCP — os dados chegam
**fragmentados**, sem garantia de que uma linha completa estará disponível
em um único chunk. Para resolver isso, o projeto implementa um
**leitor de linhas sobre socket raw**:
```js
function createLineReader(socket) {
  let buffer = "";
  const listeners = [];

  const onData = (chunk) => {
    buffer += chunk.toString("utf8");
    let idx;
    while ((idx = buffer.indexOf("\r\n")) >= 0) {
      const line = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      listeners.forEach((fn) => fn(line));
    }
  };

  socket.on("data", onData);

  return {
    onLine(fn) { listeners.push(fn); },
    remove() { socket.off("data", onData); },
  };
}
```

**O que esse código resolve:**

- Chunks chegam incompletos — o `buffer` acumula até uma linha `\r\n` estar completa
- O `while` processa todas as linhas disponíveis no buffer antes de aguardar mais dados
- `onLine(fn)` registra callbacks que são disparados a cada linha completa recebida
- `remove()` encerra o listener e libera o socket quando a conversa SMTP termina

---

## Fluxo SMTP Implementado
```
Cliente                         Servidor SMTP
  │                                  │
  │──── Conecta via TCP (porta 587) ─▶│
  │◀─── 220 smtp.example.com ready ──│
  │                                  │
  │──── EHLO dominio.com ───────────▶│
  │◀─── 250 OK                 ──────│
  │                                  │
  │──── AUTH LOGIN ─────────────────▶│
  │◀─── 334 (base64 username)  ──────│
  │──── [credenciais base64] ───────▶│
  │◀─── 235 Authentication OK  ──────│
  │                                  │
  │──── MAIL FROM:<remetente> ──────▶│
  │◀─── 250 OK                 ──────│
  │──── RCPT TO:<destinatario> ─────▶│
  │◀─── 250 OK                 ──────│
  │                                  │
  │──── DATA ───────────────────────▶│
  │◀─── 354 Start input        ──────│
  │──── [cabeçalhos + corpo + "."] ─▶│
  │◀─── 250 Message accepted   ──────│
  │                                  │
  │──── QUIT ───────────────────────▶│
  │◀─── 221 Bye                ──────│
```

Cada resposta do servidor é lida linha a linha via `readResponse()`,
que aguarda de forma assíncrona até que um código de status SMTP
(`220`, `250`, `354`, etc.) seja recebido completo.

---

## Stack

- **Node.js 18+** — runtime e módulo `net` para TCP socket nativo
- **Express 4** — camada HTTP para expor os endpoints da API
- Sem bibliotecas de e-mail — protocolo SMTP implementado manualmente

---

## Como Executar Localmente

### Pré-requisitos
- Node.js 18+
- Conta em um servidor SMTP (Gmail, Mailtrap, etc.)

### 1. Clone o repositório
```bash
git clone https://github.com/Draxsd3/api-email
cd api-email
```

### 2. Configure as variáveis de ambiente
```bash
cp .env.example .env
```

Variáveis principais em `.env`:
```
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=seu@email.com
SMTP_PASS=sua_senha_de_app
PORT=3000
```

### 3. Instale as dependências e inicie
```bash
npm install
npm run dev
# API disponível em http://localhost:3000
```

---

## Diferenciais Técnicos

- Protocolo SMTP implementado manualmente sobre TCP raw socket
- Buffer acumulador para leitura correta de streams fragmentados
- Sistema de listeners para processamento assíncrono linha a linha
- Handshake SMTP completo: EHLO → AUTH → MAIL FROM → RCPT TO → DATA → QUIT
- Leitura de respostas do servidor via Promise — sem callbacks aninhados

---

## O que este projeto demonstra

Implementar SMTP na mão exige entender:

- Como protocolos de texto funcionam sobre TCP
- Como streams fragmentados precisam ser reagrupados
- Como conduzir uma conversa stateful assíncrona com um servidor remoto
- Como abstrair complexidade de protocolo em funções reutilizáveis

São habilidades que vão além de usar uma biblioteca — mostram
compreensão real de redes e programação assíncrona.

---

