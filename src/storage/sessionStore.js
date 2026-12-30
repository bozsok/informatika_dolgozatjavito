const fs = require('fs');
const path = require('path');

const SESSIONS_DIR = path.join(__dirname, '..', '..', 'data', 'sessions');

function ensureSessionsDir() {
  if (!fs.existsSync(SESSIONS_DIR)) {
    fs.mkdirSync(SESSIONS_DIR, { recursive: true });
  }
}

function safeKey(str) {
  return String(str || '').replace(/[^a-zA-Z0-9_-]/g, '_');
}

function sessionFilePath(classId, rubricId) {
  ensureSessionsDir();
  return path.join(SESSIONS_DIR, `${safeKey(classId)}__${safeKey(rubricId)}.json`);
}

function loadSession(classId, rubricId) {
  const filePath = sessionFilePath(classId, rubricId);
  if (!fs.existsSync(filePath)) {
    return { classId, rubricId, records: {} };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return {
      classId,
      rubricId,
      records: parsed.records && typeof parsed.records === 'object' ? parsed.records : {},
    };
  } catch {
    return { classId, rubricId, records: {} };
  }
}

function saveSession(classId, rubricId, session) {
  const filePath = sessionFilePath(classId, rubricId);
  const payload = {
    classId,
    rubricId,
    updatedAt: new Date().toISOString(),
    records: session.records || {},
  };
  fs.writeFileSync(filePath, JSON.stringify(payload, null, 2), 'utf8');
  return payload;
}

function setStudentEvaluation(classId, rubricId, studentId, evaluation) {
  const session = loadSession(classId, rubricId);
  session.records[studentId] = {
    evaluated: true,
    locked: true,
    updatedAt: new Date().toISOString(),
    evaluation,
  };
  return saveSession(classId, rubricId, session);
}

function removeStudentEvaluation(classId, rubricId, studentId) {
  const session = loadSession(classId, rubricId);
  delete session.records[studentId];
  return saveSession(classId, rubricId, session);
}

module.exports = {
  loadSession,
  saveSession,
  setStudentEvaluation,
  removeStudentEvaluation,
};
