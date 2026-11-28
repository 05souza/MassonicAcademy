function instalarAprovacaoDeAcesso() {
  const properties = PropertiesService.getScriptProperties();
  const spreadsheetId = properties.getProperty('ACCESS_REQUEST_SHEET_ID');
  const secret = properties.getProperty('ACCESS_APPROVAL_SECRET');
  const endpoint = properties.getProperty('ACCESS_APPROVAL_URL');
  if (!spreadsheetId || !secret || secret.length < 32 ||
      endpoint !== 'https://05souza.pythonanywhere.com/academy-approval/approve') {
    throw new Error('Configure a planilha e a API de aprovação antes de instalar o gatilho.');
  }
  const exists = ScriptApp.getProjectTriggers().some(trigger =>
    trigger.getHandlerFunction() === 'aprovarPedidoEditado' &&
    trigger.getTriggerSourceId() === spreadsheetId
  );
  if (!exists) {
    ScriptApp.newTrigger('aprovarPedidoEditado').forSpreadsheet(spreadsheetId).onEdit().create();
  }
}

function aprovarPedidoEditado(event) {
  if (!event?.range || event.range.getColumn() !== 6 || event.range.getRow() < 2 ||
      event.range.getNumRows() !== 1 || event.range.getNumColumns() !== 1 ||
      String(event.value || '').trim().toLowerCase() !== 'liberado' ||
      event.oldValue === 'Liberado' || event.oldValue === 'Processando') return;

  const sheet = event.range.getSheet();
  const properties = PropertiesService.getScriptProperties();
  if (sheet.getName() !== 'Pedidos' ||
      event.source.getId() !== properties.getProperty('ACCESS_REQUEST_SHEET_ID')) return;
  const headers = sheet.getRange(1, 1, 1, ACCESS_REQUEST_COLUMNS.length).getDisplayValues()[0];
  if (ACCESS_REQUEST_COLUMNS.some((column, index) => headers[index] !== column)) return;

  const row = event.range.getRow();
  const [requestId, , , email, alias] = sheet.getRange(row, 1, 1, 5).getDisplayValues()[0];
  if (!requestId || !email) return;

  function finish(status, result) {
    if (sheet.getRange(row, 1).getDisplayValue() === requestId) {
      sheet.getRange(row, 6, 1, 2).setValues([[status, result]]);
      SpreadsheetApp.flush();
    }
  }

  const lock = LockService.getUserLock();
  if (!lock.tryLock(20000)) {
    finish('Erro', 'Tente aprovar a linha novamente em instantes.');
    return;
  }

  try {
    finish('Processando', '');
    const response = UrlFetchApp.fetch(properties.getProperty('ACCESS_APPROVAL_URL'), {
      method: 'post',
      contentType: 'application/json',
      headers: { Authorization: 'Bearer ' + properties.getProperty('ACCESS_APPROVAL_SECRET') },
      payload: JSON.stringify({ email, alias }),
      muteHttpExceptions: true,
      followRedirects: false,
    });
    const result = JSON.parse(response.getContentText());
    const problems = {
      student_not_identified: 'Confira o usuário de acesso do aluno. Pode faltar na lista autorizada.',
      email_in_use: 'Esse e-mail já pertence a outra conta no Firebase.',
      account_disabled: 'A conta do aluno está desativada no Firebase.',
      profile_unavailable: 'O perfil do aluno não foi encontrado ou está protegido.',
    };
    if (response.getResponseCode() !== 200 || !result.reset_link?.startsWith('https://')) {
      finish('Erro', problems[result.error] || 'Não foi possível liberar a conta. Confira o servidor e tente novamente.');
      return;
    }

    MailApp.sendEmail({
      to: email,
      subject: 'Masonic Academy - defina sua senha',
      body: 'Seu acesso ao Masonic Academy foi liberado. Use este link para definir sua senha:\n\n' +
        result.reset_link + '\n\nDepois, entre no portal: https://www.masonicacademy.com.br/',
    });
    finish('Liberado', 'Link de senha enviado.');
  } catch (error) {
    console.warn('Falha na aprovação: ' + error.name);
    finish('Erro', 'Não foi possível concluir. Se o e-mail não chegou, tente aprovar novamente.');
  } finally {
    lock.releaseLock();
  }
}
