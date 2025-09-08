import express from "express";
import { SMTPClient } from "./smtpClient.js"; 

const app = express();
app.use(express.json());

// Endpoint de agendamento: envia confirmação para o usuário e para a imobiliária
app.post(["/schedule", "/agendar"], async (req, res) => {
	const {
		host, port, secure, user, pass, helo,
		from,
		imobiliariaEmail,
		appointment
	} = req.body;

	if (!host || !from) {
		return res.status(400).json({ error: "host e from são obrigatórios" });
	}

	if (!imobiliariaEmail) {
		return res.status(400).json({ error: "imobiliariaEmail é obrigatório" });
	}

	if (!appointment || !appointment.email || !appointment.name || !appointment.date || !appointment.time) {
		return res.status(400).json({ error: "appointment com name, email, date e time é obrigatório" });
	}

	const {
		name,
		email,
		phone,
		date,
		time,
		propertyAddress,
		propertyId,
		notes
	} = appointment;

	try {
		const client = new SMTPClient({ host, port, secure, user, pass, helo });

		// Conteúdo para o usuário
		const subjectUser = "Confirmação de Agendamento";
		const textUser = `Olá ${name},\n\nSeu agendamento foi confirmado.\n\nData: ${date}\nHorário: ${time}\nImóvel: ${propertyAddress || "-"}${propertyId ? ` (ID: ${propertyId})` : ""}\nTelefone informado: ${phone || "-"}\n\nObservações: ${notes || "-"}\n\nAté breve!`;
		const htmlUser = `
<div style="font-family: Arial, sans-serif; line-height:1.5; color:#222">
	<h2>Confirmação de Agendamento</h2>
	<p>Olá <strong>${name}</strong>, seu agendamento foi confirmado.</p>
	<ul>
		<li><strong>Data:</strong> ${date}</li>
		<li><strong>Horário:</strong> ${time}</li>
		<li><strong>Imóvel:</strong> ${propertyAddress || "-"}${propertyId ? ` (ID: ${propertyId})` : ""}</li>
		<li><strong>Telefone informado:</strong> ${phone || "-"}</li>
	</ul>
	<p><strong>Observações:</strong> ${notes || "-"}</p>
	<p>Até breve!</p>
</div>`;

		// Conteúdo para a imobiliária
		const subjectImob = "Novo agendamento recebido";
		const textImob = `Novo agendamento:\n\nNome: ${name}\nE-mail: ${email}\nTelefone: ${phone || "-"}\nData: ${date}\nHorário: ${time}\nImóvel: ${propertyAddress || "-"}${propertyId ? ` (ID: ${propertyId})` : ""}\nObservações: ${notes || "-"}`;
		const htmlImob = `
<div style="font-family: Arial, sans-serif; line-height:1.5; color:#222">
	<h2>Novo agendamento recebido</h2>
	<ul>
		<li><strong>Nome:</strong> ${name}</li>
		<li><strong>E-mail:</strong> ${email}</li>
		<li><strong>Telefone:</strong> ${phone || "-"}</li>
		<li><strong>Data:</strong> ${date}</li>
		<li><strong>Horário:</strong> ${time}</li>
		<li><strong>Imóvel:</strong> ${propertyAddress || "-"}${propertyId ? ` (ID: ${propertyId})` : ""}</li>
	</ul>
	<p><strong>Observações:</strong> ${notes || "-"}</p>
</div>`;

		// Envia em paralelo
		const [toUser, toImob] = [email, imobiliariaEmail];
		await Promise.all([
			client.send({ from, to: toUser, subject: subjectUser, text: textUser, html: htmlUser }),
			client.send({ from, to: toImob, subject: subjectImob, text: textImob, html: htmlImob })
		]);

		return res.json({ success: true, message: "Agendamento confirmado e e-mails enviados" });
	} catch (error) {
		return res.status(500).json({ error: error.message });
	}
});

app.post("/send-email", async (req, res) => {
  const { host, port, secure, user, pass, helo, from, to, cc, bcc, subject, text, html, attachments } = req.body;

  if (!host || !from || !to) {
    return res.status(400).json({ error: "host, from e to são obrigatórios" });
  }

  try {
    const client = new SMTPClient({ host, port, secure, user, pass, helo });

    const result = await client.send({
      from,
      to,
      cc,
      bcc,
      subject: subject || "Mensagem Api",        
      text: text || "Olá seu agendamento foi confirmado com sucesso!",                  
      html: html || "", 
      attachments: Array.isArray(attachments) ? attachments : [], // sempre array
    });

    res.json({ success: true, message: result.message });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`API rodando na porta ${PORT}`);
});
