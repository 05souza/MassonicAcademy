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
    recordAccessRequest(settings.getProperty('ACCESS_REQUEST_SHEET_ID'), name, email);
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


const ACCESS_REQUEST_COLUMNS = [
  'ID do pedido', 'Recebido em', 'Nome completo', 'E-mail', 'Usuario de acesso', 'Status', 'Resultado',
];

function sheetText(value) {
  return /^[=+@'-]/.test(value) ? "'" + value : value;
}

function recordAccessRequest(spreadsheetId, name, email) {
  if (!spreadsheetId) return;

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const spreadsheet = SpreadsheetApp.openById(spreadsheetId);
    const sheet = spreadsheet.getSheetByName('Pedidos') || spreadsheet.insertSheet('Pedidos');
    const lastRow = sheet.getLastRow();

    if (lastRow === 0) {
      sheet.getRange(1, 1, 1, ACCESS_REQUEST_COLUMNS.length).setValues([ACCESS_REQUEST_COLUMNS]);
      sheet.setFrozenRows(1);
    } else {
      const headers = sheet.getRange(1, 1, 1, ACCESS_REQUEST_COLUMNS.length).getDisplayValues()[0];
      if (ACCESS_REQUEST_COLUMNS.some((column, index) => headers[index] !== column)) {
        throw new Error('Cabecalho inesperado na aba Pedidos.');
      }
    }

    if (lastRow > 1) {
      const existing = sheet.getRange(2, 4, lastRow - 1, 3).getDisplayValues();
      const openRequest = existing.some(([submittedEmail, , status]) =>
        submittedEmail.trim().toLowerCase() === email.toLowerCase()
        && (status === 'Pendente' || status === 'Processando'));
      if (openRequest) return;
    }

    sheet.appendRow([
      Utilities.getUuid(), new Date(), sheetText(name), sheetText(email), '', 'Pendente', '',
    ]);
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
}
