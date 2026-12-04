/** FocusBand Quiz integration bridge.
 * Script Property: INTEGRATION_SECRET. Deploy as Web App, execute as owner.
 * All requests are authenticated by the server-side shared secret.
 */
function doPost(e) {
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const secret = PropertiesService.getScriptProperties().getProperty('INTEGRATION_SECRET');
    if (!secret || body.secret !== secret) return json({ error: 'Unauthorized integration request.' });
    if (body.action === 'createQuizForm') return json(createQuizForm(body));
    if (body.action === 'sendReport') return json(sendReport(body));
    if (body.action === 'getPerformanceReport') return json(getPerformanceReport(body));
    return json({ error: 'Unknown action.' });
  } catch (err) {
    return json({ error: err.message || String(err) });
  }
}
function json(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}
function createQuizForm(body) {
  const quiz = body.quiz;
  const a = body.answers || {};
  const studentEmail = String(body.studentEmail || '').trim();
  if (!body.approved) throw new Error('Teacher approval is required before publishing.');
  if (!quiz || !Array.isArray(quiz.questions) || !quiz.questions.length || !a.teacherEmail) throw new Error('Quiz and teacher email are required.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(studentEmail)) throw new Error('Enter one valid student email address.');
  const form = FormApp.create(quiz.title || 'FocusBand Class Quiz');
  form.setDescription((quiz.instructions || 'Answer the following questions.') + '\n\nClass: ' + (a.grade || '') + ' | Subject: ' + (a.subject || '') + ' | Topic: ' + (a.chapter || ''));
  form.setIsQuiz(true);
  form.setCollectEmail(false);
  form.setLimitOneResponsePerUser(false);
  form.setShuffleQuestions(false);
  form.addTextItem().setTitle('Student full name').setRequired(true);
  form.addTextItem().setTitle('Class / Grade').setRequired(true);
  form.addTextItem().setTitle('Roll number / Student ID').setRequired(true);
  quiz.questions.forEach(function(q, index) {
    const item = form.addMultipleChoiceItem();
    item.setTitle((index + 1) + '. ' + q.question).setRequired(true).setPoints(1);
    item.setChoices(q.options.map(function(option) { return item.createChoice(option, option === q.correctAnswer); }));
    if (q.explanation) {
      const feedback = FormApp.createFeedback().setText(q.explanation).build();
      item.setFeedbackForCorrect(feedback);
      item.setFeedbackForIncorrect(feedback);
    }
  });
  const ss = SpreadsheetApp.create('FocusBand Responses - ' + (quiz.title || 'Class Quiz'));
  const metadataSheet = ss.getSheets()[0];
  metadataSheet.setName('_FocusBandMetadata');
  metadataSheet.hideSheet();
  form.setDestination(FormApp.DestinationType.SPREADSHEET, ss.getId());
  const quizId = Utilities.getUuid();
  const createdAt = new Date().toISOString();
  const record = {
    quizId: quizId, formId: form.getId(), spreadsheetId: ss.getId(),
    teacherEmail: a.teacherEmail, studentEmail: studentEmail,
    title: quiz.title || 'FocusBand Class Quiz', instructions: quiz.instructions || '',
    grade: a.grade || '', subject: a.subject || '', chapter: a.chapter || '',
    subtopics: a.subtopics || [], questions: quiz.questions,
    createdAt: createdAt, sentAt: createdAt, formUrl: form.getPublishedUrl(),
    spreadsheetUrl: ss.getUrl()
  };
  // Keep the full question payload in a hidden sheet (Script Properties values are size-limited).
  metadataSheet.getRange(1, 1).setValue(JSON.stringify(record));
  const compactRecord = Object.assign({}, record);
  delete compactRecord.questions;
  PropertiesService.getScriptProperties().setProperty('QUIZ_' + quizId, JSON.stringify(compactRecord));
  const subject = 'Your FocusBand class quiz: ' + record.title;
  const bodyText = 'Your teacher has shared a quiz with you.\n\nClass: ' + record.grade +
    '\nSubject: ' + record.subject + '\nChapter: ' + record.chapter +
    '\n\nOpen your quiz here: ' + record.formUrl +
    '\n\nPlease enter your full name, class and roll number before submitting.';
  MailApp.sendEmail(studentEmail, subject, bodyText);
  return {
    quizId: quizId, formId: form.getId(), formUrl: record.formUrl,
    editUrl: form.getEditUrl(), spreadsheetUrl: ss.getUrl(),
    studentEmail: studentEmail, sentAt: createdAt,
    message: 'Google Form created and emailed to ' + studentEmail + '.'
  };
}
function sendReport(body) {
  const quizId = body.quizId;
  if (!quizId) throw new Error('quizId is required.');
  const record = getQuizRecord(quizId);
  if (body.teacherEmail && body.teacherEmail !== record.teacherEmail) throw new Error('Teacher email does not match this quiz.');
  sendReportForRecord(record);
  return { message: 'Consolidated report sent to ' + record.teacherEmail + '.' };
}
function getPerformanceReport(body) {
  const props = PropertiesService.getScriptProperties().getProperties();
  const records = [];
  Object.keys(props).filter(function(k) { return k.indexOf('QUIZ_') === 0; }).forEach(function(k) {
    try {
      const compactRecord = JSON.parse(props[k]);
      if (body.quizId && compactRecord.quizId !== body.quizId) return;
      records.push(buildQuizReport(getQuizRecord(compactRecord.quizId)));
    } catch (err) {
      // Skip malformed records; one old record must not block the report.
    }
  });
  records.sort(function(a, b) { return String(b.createdAt).localeCompare(String(a.createdAt)); });
  return { reports: records, generatedAt: new Date().toISOString() };
}
function buildQuizReport(record) {
  const ss = SpreadsheetApp.openById(record.spreadsheetId);
  const sheet = getResponseSheet(ss);
  const values = sheet ? sheet.getDataRange().getDisplayValues() : [];
  const headers = values.length ? values[0] : [];
  const rows = values.length > 1 ? values.slice(1) : [];
  const nameCol = findColumn(headers, ['student full name', 'name']);
  const classCol = findColumn(headers, ['class / grade', 'class']);
  const rollCol = findColumn(headers, ['roll number / student id', 'roll number', 'student id']);
  const scoreCol = findColumn(headers, ['score']);
  const questions = record.questions || [];
  const submissions = rows.map(function(row) {
    let earned = 0;
    const questionResults = questions.map(function(q, i) {
      const col = findColumn(headers, [(i + 1) + '. ' + q.question.toLowerCase(), q.question.toLowerCase()]);
      const answer = col >= 0 ? (row[col] || '') : '';
      const correct = String(answer).trim() === String(q.correctAnswer).trim();
      if (correct) earned++;
      return { questionNumber: i + 1, question: q.question, answer: answer, correctAnswer: q.correctAnswer, isCorrect: correct, explanation: q.explanation || '' };
    });
    const scoreText = scoreCol >= 0 ? row[scoreCol] : '';
    const parsedScore = parseFloat(String(scoreText).match(/[0-9]+(?:\.[0-9]+)?/) || '');
    const score = scoreText && !isNaN(parsedScore) ? parsedScore : earned;
    const total = questions.length;
    return {
      submittedAt: row[0] || '', studentName: nameCol >= 0 ? row[nameCol] : '',
      studentClass: classCol >= 0 ? row[classCol] : (record.grade || ''),
      rollNumber: rollCol >= 0 ? row[rollCol] : '',
      score: score, totalQuestions: total,
      percentage: total ? Math.round(score / total * 1000) / 10 : 0,
      questionResults: questionResults
    };
  });
  return {
    quizId: record.quizId, title: record.title, grade: record.grade,
    subject: record.subject, chapter: record.chapter, subtopics: record.subtopics || [],
    studentEmail: record.studentEmail, createdAt: record.createdAt, sentAt: record.sentAt,
    formUrl: record.formUrl, spreadsheetUrl: record.spreadsheetUrl,
    totalQuestions: questions.length, submissionCount: submissions.length,
    submissions: submissions
  };
}
function getQuizRecord(quizId) {
  const raw = PropertiesService.getScriptProperties().getProperty('QUIZ_' + quizId);
  if (!raw) throw new Error('Quiz record not found.');
  const record = JSON.parse(raw);
  if (!record.questions) {
    const ss = SpreadsheetApp.openById(record.spreadsheetId);
    const metadata = ss.getSheetByName('_FocusBandMetadata');
    if (metadata) {
      const saved = metadata.getRange(1, 1).getValue();
      if (saved) return JSON.parse(saved);
    }
  }
  return record;
}
function sendReportForRecord(record) {
  const report = buildQuizReport(record);
  const rows = report.submissions;
  const avg = rows.length ? (rows.reduce(function(s, r) { return s + r.percentage; }, 0) / rows.length).toFixed(1) + '%' : 'Not available';
  const bodyRows = rows.map(function(r) {
    return '<tr>' + [r.submittedAt, r.studentName, r.studentClass, r.rollNumber, r.score + '/' + r.totalQuestions, r.percentage + '%'].map(function(v) {
      return '<td style="padding:8px;border:1px solid #e5e7eb">' + escapeHtml(v) + '</td>';
    }).join('') + '</tr>';
  }).join('');
  const html = '<div style="font-family:Arial,sans-serif;color:#20263a"><h2>FocusBand – ' + escapeHtml(record.title) +
    '</h2><p>' + escapeHtml(record.grade) + ' · ' + escapeHtml(record.subject) + ' · ' + escapeHtml(record.chapter) +
    '</p><p><b>Submissions:</b> ' + rows.length + ' &nbsp; <b>Average:</b> ' + avg +
    '</p><table style="border-collapse:collapse;width:100%"><tr>' +
    ['Submitted at','Student','Class','Roll number','Score','Percentage'].map(function(h) {
      return '<th style="text-align:left;padding:8px;background:#f3f4f6;border:1px solid #e5e7eb">' + h + '</th>';
    }).join('') + '</tr>' + bodyRows + '</table><p><a href="' + record.spreadsheetUrl + '">Open full response spreadsheet</a></p></div>';
  MailApp.sendEmail({to:record.teacherEmail,subject:'FocusBand quiz report – ' + record.title,htmlBody:html,body:'Your quiz report is ready: ' + record.spreadsheetUrl});
}
function getResponseSheet(ss) {
  const sheet = ss.getSheets().filter(function(s) { return s.getName() !== '_FocusBandMetadata'; })[0];
  return sheet || null;
}
function findColumn(headers, candidates) {
  for (var i = 0; i < headers.length; i++) {
    var h = String(headers[i]).toLowerCase();
    if (candidates.some(function(c) { return h.indexOf(c) >= 0; })) return i;
  }
  return -1;
}
function escapeHtml(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, function(c) {
    return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];
  });
}
