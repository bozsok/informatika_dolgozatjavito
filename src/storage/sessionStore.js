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

function writeJsonAtomic(filePath, data) {
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function loadSession(classId, rubricId) {
  const filePath = sessionFilePath(classId, rubricId);
  if (!fs.existsSync(filePath)) {
    return { classId, rubricId, records: {} };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || !parsed.records || typeof parsed.records !== 'object' || Array.isArray(parsed.records)) {
      throw new Error('Érvénytelen munkamenet-szerkezet.');
    }
    return {
      classId,
      rubricId,
      records: parsed.records,
    };
  } catch {
    const bakPath = `${filePath}.corrupt.${Date.now()}.bak`;
    try { fs.copyFileSync(filePath, bakPath); } catch { /* ignore */ }
    throw new Error(`Sérült a munkamenet-fájl (${path.basename(filePath)}). Biztonsági másolat készült: ${path.basename(bakPath)}.`);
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
  writeJsonAtomic(filePath, payload);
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
