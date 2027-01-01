const fs = require('fs');
const path = require('path');

const DATA_DIR = process.env.APP_DATA_DIR
  ? path.resolve(process.env.APP_DATA_DIR)
  : path.join(__dirname, '..', '..', 'data');
const SESSIONS_DIR = path.join(DATA_DIR, 'sessions');

function ensureSessionsDir() {
  if (!fs.existsSync(SESSIONS_DIR)) {
    fs.mkdirSync(SESSIONS_DIR, { recursive: true });
  }
}

function safeKey(str) {
  return String(str || '').replace(/[^a-zA-Z0-9_-]/g, '_');
}

function getCurrentSchoolYear(date = new Date()) {
  const y = date.getFullYear();
  const m = date.getMonth(); // 0-indexed: 8 = szeptember
  return m >= 8 ? `${y}-${y + 1}` : `${y - 1}-${y}`;
}

function listAvailableSchoolYears() {
  ensureSessionsDir();
  const current = getCurrentSchoolYear();
  const [startYear] = current.split('-').map((n) => parseInt(n, 10));
  const set = new Set([
    `${startYear - 1}-${startYear}`,
    current,
    `${startYear + 1}-${startYear + 2}`,
  ]);
  for (const fname of fs.readdirSync(SESSIONS_DIR)) {
    const m = fname.match(/^(\d{4}-\d{4})__/);
    if (m) set.add(m[1]);
  }
  if (fs.existsSync(DATA_DIR)) {
    for (const fname of fs.readdirSync(DATA_DIR)) {
      const m = fname.match(/^classes__(\d{4}-\d{4})\.json$/);
      if (m) set.add(m[1]);
    }
  }
  const schoolYears = Array.from(set).sort((a, b) => b.localeCompare(a));
  return { current, schoolYears };
}

function resolveSchoolYear(schoolYear) {
  const clean = String(schoolYear || '').trim();
  return clean || getCurrentSchoolYear();
}

function legacySessionFilePath(classId, rubricId) {
  ensureSessionsDir();
  return path.join(SESSIONS_DIR, `${safeKey(classId)}__${safeKey(rubricId)}.json`);
}

function sessionFilePath(classId, rubricId, schoolYear) {
  ensureSessionsDir();
  const sy = resolveSchoolYear(schoolYear);
  return path.join(SESSIONS_DIR, `${safeKey(sy)}__${safeKey(classId)}__${safeKey(rubricId)}.json`);
}

function writeJsonAtomic(filePath, data) {
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function parseSessionFile(filePath, classId, rubricId, schoolYear) {
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || !parsed.records || typeof parsed.records !== 'object' || Array.isArray(parsed.records)) {
      throw new Error('Érvénytelen munkamenet-szerkezet.');
    }
    return {
      classId,
      rubricId,
      schoolYear: parsed.schoolYear || schoolYear,
      records: parsed.records,
      updatedAt: parsed.updatedAt || null,
    };
  } catch {
    const bakPath = `${filePath}.corrupt.${Date.now()}.bak`;
    try { fs.copyFileSync(filePath, bakPath); } catch { /* ignore */ }
    throw new Error(`Sérült a munkamenet-fájl (${path.basename(filePath)}). Biztonsági másolat készült: ${path.basename(bakPath)}.`);
  }
}

function loadSession(classId, rubricId, schoolYear) {
  const sy = resolveSchoolYear(schoolYear);
  const filePath = sessionFilePath(classId, rubricId, sy);
  if (fs.existsSync(filePath)) {
    return parseSessionFile(filePath, classId, rubricId, sy);
  }
  // Visszafelé kompatibilitás: korábbi, tanév-előtag nélküli munkamenetfájl betöltése, ha ugyanabba a tanévbe tartozik
  const legacyPath = legacySessionFilePath(classId, rubricId);
  if (fs.existsSync(legacyPath)) {
    const legacy = parseSessionFile(legacyPath, classId, rubricId, sy);
    const legacyDate = legacy.updatedAt ? new Date(legacy.updatedAt) : null;
    const legacySy = legacyDate && !Number.isNaN(legacyDate.getTime()) ? getCurrentSchoolYear(legacyDate) : getCurrentSchoolYear();
    if (legacySy === sy) {
      return { ...legacy, schoolYear: sy };
    }
  }
  return { classId, rubricId, schoolYear: sy, records: {} };
}

function saveSession(classId, rubricId, session, schoolYear) {
  const sy = resolveSchoolYear(schoolYear || (session && session.schoolYear));
  const filePath = sessionFilePath(classId, rubricId, sy);
  const payload = {
    classId,
    rubricId,
    schoolYear: sy,
    updatedAt: new Date().toISOString(),
    records: session.records || {},
  };
  writeJsonAtomic(filePath, payload);
  return payload;
}

function setStudentEvaluation(classId, rubricId, studentId, evaluation, schoolYear) {
  const sy = resolveSchoolYear(schoolYear);
  const session = loadSession(classId, rubricId, sy);
  const prevRec = session.records[studentId];
  const nextRevision = (prevRec && Number.isInteger(prevRec.revision) ? prevRec.revision : 0) + 1;
  session.records[studentId] = {
    evaluated: true,
    locked: true,
    revision: nextRevision,
    updatedAt: new Date().toISOString(),
    evaluation,
  };
  return saveSession(classId, rubricId, session, sy);
}

function updateStudentSlidePreviews(classId, rubricId, studentId, evaluatedAt, previewPatch, schoolYear) {
  const sy = resolveSchoolYear(schoolYear);
  const session = loadSession(classId, rubricId, sy);
  const rec = session.records[studentId];
  if (!rec || !rec.evaluation) return null;
  if (evaluatedAt && rec.evaluation.evaluatedAt !== evaluatedAt) return null;
  rec.evaluation = {
    ...rec.evaluation,
    slidePreviews: Array.isArray(previewPatch.slidePreviews) ? previewPatch.slidePreviews : [],
    slidePreviewNotice: typeof previewPatch.slidePreviewNotice === 'string' ? previewPatch.slidePreviewNotice : '',
    slidePreviewPending: Boolean(previewPatch.slidePreviewPending),
  };
  return saveSession(classId, rubricId, session, sy);
}

function removeStudentEvaluation(classId, rubricId, studentId, schoolYear) {
  const sy = resolveSchoolYear(schoolYear);
  const session = loadSession(classId, rubricId, sy);
  delete session.records[studentId];
  return saveSession(classId, rubricId, session, sy);
}

module.exports = {
  getCurrentSchoolYear,
  resolveSchoolYear,
  listAvailableSchoolYears,
  loadSession,
  saveSession,
  setStudentEvaluation,
  updateStudentSlidePreviews,
  removeStudentEvaluation,
};
