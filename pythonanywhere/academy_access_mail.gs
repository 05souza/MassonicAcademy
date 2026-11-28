function doPost(event) {
  const reply = (ok) => ContentService.createTextOutput(JSON.stringify({ ok }))
    .setMimeType(ContentService.MimeType.JSON);

  const settings = PropertiesService.getScriptProperties();
  const secret = settings.getProperty('ACCESS_REQUEST_RELAY_SECRET');
  const recipient = settings.getProperty('ACCESS_REQUEST_GMAIL');
  const raw = event?.postData?.contents;
  if (!secret || !recipient || !raw || raw.length > 4096) return reply(false);

  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return reply(false);
  }
  if (!data || data.secret !== secret) return reply(false);

  const name = typeof data.name === 'string' ? data.name.trim() : '';
  const email = typeof data.email === 'string' ? data.email.trim() : '';
  const emailPattern = /^[^@\s<>(),;:\\]+@[^@\s.<>(),;:\\]+(?:\.[^@\s.<>(),;:\\]+)+$/;
  if (name.length < 2 || name.length > 120 || /[\x00-\x1f]/.test(name) ||
      email.length > 254 || !emailPattern.test(email)) return reply(false);

  try {
    MailApp.sendEmail({
      to: recipient,
      replyTo: email,
      subject: 'Masonic Academy - solicitação de acesso',
      body: 'Nome completo: ' + name + '\nE-mail informado: ' + email +
        '\n\nConfira o cadastro do aluno antes de liberar o acesso ou redefinir a senha.',
    });
  } catch (error) {
    console.warn('Falha no envio do pedido de acesso: ' + error.name);
    return reply(false);
  }
  return reply(true);
}
