const path = require('path');
const express = require('express');
const multer = require('multer');
const JSZip = require('jszip');

const { getAllRubrics, getRubricById, getRubricEtalon, getRubricAssetPath } = require('./src/rubrics');
const { evaluateWorkbook } = require('./src/evaluator/engine');
const { evaluateWordDocument } = require('./src/evaluator/wordEngine');
const { evaluateTxtDocument } = require('./src/evaluator/txtEngine');
const { calculateGrade, buildThresholds } = require('./src/evaluator/helpers');
const { generateStudentHtml } = require('./src/evaluator/reportGenerator');

async function evaluateByRubric(buffer, filename, studentName, rubric, options = {}) {
  const ft = (rubric.fileType || 'xlsx').toLowerCase();
  if (ft === 'txt') {
    return evaluateTxtDocument(buffer, filename, studentName, rubric);
  }
  if (ft === 'docx') {
    return evaluateWordDocument(buffer, filename, studentName, rubric);
  }
  return evaluateWorkbook(buffer, filename, studentName, rubric, options);
}
const { generateSummaryHtml } = require('./src/evaluator/summaryExporter');
const classStore = require('./src/storage/classStore');
const sessionStore = require('./src/storage/sessionStore');

const app = express();
const PORT = 3500;
const HOST = '127.0.0.1';

// S-01: Host és Origin védelem (kizárólag helyi loopback elérés engedélyezett)
app.use((req, res, next) => {
  const activePort = (req.socket && req.socket.localPort) || PORT;
  const host = String(req.headers.host || '').toLowerCase();
  const allowedHosts = new Set([`localhost:${activePort}`, `127.0.0.1:${activePort}`]);
  if (host && !allowedHosts.has(host)) {
    return res.status(403).json({ error: 'Hozzáférés megtagadva: csak helyi (localhost) elérés engedélyezett.' });
  }
  if (['POST', 'PUT', 'DELETE', 'PATCH'].includes(req.method)) {
    const origin = String(req.headers.origin || '').toLowerCase();
    const allowedOrigins = new Set([`http://localhost:${activePort}`, `http://127.0.0.1:${activePort}`]);
    if (origin && !allowedOrigins.has(origin)) {
      return res.status(403).json({ error: 'Érvénytelen kérés-eredet (Origin).' });
    }
  }
  next();
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024, files: 100 },
});

app.use(express.json({ limit: '25mb' }));
app.use(express.static(path.join(__dirname, 'public')));

function sanitizeFileName(name) {
  return String(name || 'ertekeles')
    .replace(/[<>:"/\\|?*]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
}

function decodeOriginalName(rawName) {
  return Buffer.from(rawName || '', 'latin1').toString('utf8');
}

function inferStudentName(relativePath, originalName) {
  if (relativePath && relativePath.includes('/')) {
    const parts = relativePath.split('/').filter(Boolean);
    if (parts.length >= 2) {
      return parts[parts.length - 2].trim();
    }
  }
  return originalName.replace(/\.xlsx$/i, '').trim();
}

// --- Egészségellenőrzés (inditas.bat számára) ---
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, app: 'informatika-dolgozatjavito', port: PORT });
});

app.get('/api/school-years', (_req, res) => {
  try {
    res.json(sessionStore.listAvailableSchoolYears());
  } catch (err) {
    res.status(500).json({ error: err.message || 'Nem sikerült betölteni a tanéveket.' });
  }
});

// --- Dolgozat-szabályzatok és Etalon anyagok ---
app.get('/api/rubrics', (_req, res) => {
  res.json({ rubrics: getAllRubrics() });
});

app.get('/api/rubrics/:id/etalon', (req, res) => {
  const etalon = getRubricEtalon(req.params.id);
  if (!etalon) {
    return res.status(404).json({ error: 'Nem található a kért dolgozat etalon anyaga.' });
  }
  res.json({ etalon });
});

app.get('/api/rubrics/:id/asset/:filename', (req, res) => {
  const fullPath = getRubricAssetPath(req.params.id, req.params.filename);
  if (!fullPath) {
    return res.status(404).json({ error: 'Nem található a kért fájl.' });
  }
  const safeName = path.basename(fullPath);
  if (/\.(jpg|jpeg|png|webp|gif)$/i.test(safeName)) {
    return res.sendFile(fullPath);
  }
  res.download(fullPath, safeName);
});

// --- Osztályok és névsorok ---
app.get('/api/classes', async (_req, res) => {
  try {
    const classes = await classStore.initClassesFromDefaultKretaIfNeeded();
    res.json({ classes });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Nem sikerült betölteni az osztályokat.' });
  }
});

app.post('/api/classes', (req, res) => {
  try {
    const { id, name, studentNames } = req.body || {};
    const { classObj, classes } = classStore.upsertClass({ id, name, studentNames });
    res.json({ classObj, classes });
  } catch (err) {
    res.status(400).json({ error: err.message || 'Nem sikerült elmenteni az osztályt.' });
  }
});

app.delete('/api/classes/:id', (req, res) => {
  try {
    const classes = classStore.deleteClass(req.params.id);
    res.json({ classes });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Nem sikerült törölni az osztályt.' });
  }
});

app.post('/api/classes/import-kreta', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Nem érkezett tanulokexport.xlsx fájl.' });
    }
    const gradeFilter = req.body.gradeFilter ?? '6-8';
    const replaceExisting = req.body.replaceExisting !== 'false';
    const imported = await classStore.parseKretaExportBuffer(req.file.buffer, gradeFilter);
    if (imported.length === 0) {
      return res.status(400).json({ error: `Nem található tanuló a megadott évfolyamszűrővel („${gradeFilter}”).` });
    }

    const current = classStore.loadClasses();
    const filterNorm = String(gradeFilter || '').trim().toLowerCase();
    const matchesFilter = (className) => {
      if (!filterNorm || filterNorm === 'all') return true;
      if (filterNorm === '6-8') return /^[678]\./i.test(className);
      return String(className || '').trim().toLowerCase().startsWith(filterNorm);
    };

    let finalClasses;
    if (replaceExisting) {
      // D-04: Csak a szűrővel érintett évfolyam(ok) osztályait cseréljük, a többi évfolyam megmarad
      const preserved = current.filter((c) => !matchesFilter(c.name));
      finalClasses = classStore.saveClasses([...preserved, ...imported]);
    } else {
      const map = new Map(current.map((c) => [c.name.toLowerCase(), c]));
      for (const c of imported) {
        map.set(c.name.toLowerCase(), c);
      }
      finalClasses = classStore.saveClasses(Array.from(map.values()));
    }

    res.json({ classes: finalClasses, importedCount: imported.length });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Nem sikerült feldolgozni a KRÉTA exportot.' });
  }
});

// --- Osztály + dolgozat munkamenet (névsor alapú javítás) ---
app.get('/api/sessions/:classId/:rubricId', (req, res) => {
  try {
    const schoolYear = req.query.schoolYear || undefined;
    const session = sessionStore.loadSession(req.params.classId, req.params.rubricId, schoolYear);
    // P-01: Régi mentett rekordok thresholds és jegyének egységesítése az aktuális szigorú szabállyal
    const normalizedRecords = {};
    for (const [sid, rec] of Object.entries(session.records || {})) {
      normalizedRecords[sid] = rec && rec.evaluation
        ? { ...rec, revision: Number.isInteger(rec.revision) ? rec.revision : 0, evaluation: recomputeEvaluationServerSide(rec.evaluation) }
        : rec;
    }
    res.json({ session: { ...session, records: normalizedRecords } });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Nem sikerült betölteni a javítási munkamenetet.' });
  }
});

function recomputeEvaluationServerSide(evaluation) {
  if (!evaluation || !Array.isArray(evaluation.items)) return evaluation;
  let totalScore = 0;
  let totalMax = 0;
  const cleanItems = evaluation.items.map((it) => {
    const max = Number.isFinite(Number(it.max)) && Number(it.max) >= 0 ? Number(it.max) : 0;
    const rawScore = Number(it.score);
    const score = Number.isFinite(rawScore) ? Math.max(0, Math.min(max, Math.round(rawScore))) : 0;
    const status = score >= max ? 'ok' : score > 0 ? 'partial' : 'fail';
    totalScore += score;
    totalMax += max;
    return {
      ...it,
      score,
      max,
      status,
      overrideNote: typeof it.overrideNote === 'string' ? it.overrideNote.slice(0, 1000) : '',
    };
  });
  const { percent, grade } = calculateGrade(totalScore, totalMax);
  return {
    ...evaluation,
    rubricVersion: evaluation.rubricVersion || 'legacy',
    items: cleanItems,
    score: totalScore,
    maxScore: totalMax,
    percent,
    grade,
    thresholds: buildThresholds(totalMax),
  };
}

app.post('/api/sessions/:classId/:rubricId/evaluate-student', upload.single('file'), async (req, res) => {
  try {
    const { classId, rubricId } = req.params;
    const { studentId, studentName, forceOverwrite, schoolYear, sheetName } = req.body || {};
    const rubric = getRubricById(rubricId);
    if (!rubric) return res.status(400).json({ error: 'Ismeretlen dolgozat-típus.' });
    if (!studentId) return res.status(400).json({ error: 'Hiányzik a tanuló azonosítója.' });
    if (!req.file) return res.status(400).json({ error: `Nem érkezett .${rubric.fileType || 'xlsx'} fájl.` });

    // D-01: Osztály és tanuló ellenőrzése a hiteles névsorból
    const allClasses = classStore.loadClasses();
    const cls = allClasses.find((c) => c.id === classId);
    if (!cls) return res.status(404).json({ error: 'A megadott osztály nem található.' });
    const rosterStudent = cls.students.find((s) => s.id === studentId);
    if (!rosterStudent) return res.status(404).json({ error: 'A megadott tanuló nem szerepel az osztály névsorában.' });

    const existingSession = sessionStore.loadSession(classId, rubricId, schoolYear);
    const existingRecord = existingSession.records[studentId];
    if (existingRecord && existingRecord.locked && forceOverwrite !== 'true') {
      return res.status(409).json({
        error: 'Ez a tanuló már ki lett értékelve. Az újbóli beolvasáshoz használd az Újraolvasás gombot.',
      });
    }

    const decodedName = decodeOriginalName(req.file.originalname);
    const canonicalName = rosterStudent.name || studentName;
    const rawEval = await evaluateByRubric(req.file.buffer, decodedName, canonicalName, rubric, {
      sheetName: sheetName || undefined,
    });
    rawEval.studentId = studentId;
    rawEval.classId = classId;
    rawEval.schoolYear = existingSession.schoolYear;
    const evaluation = recomputeEvaluationServerSide(rawEval);

    const updatedSession = sessionStore.setStudentEvaluation(classId, rubricId, studentId, evaluation, schoolYear);
    res.json({ evaluation, session: updatedSession });
  } catch (err) {
    if (err && err.code === 'SHEET_SELECTION_REQUIRED') {
      return res.status(422).json({
        code: 'SHEET_SELECTION_REQUIRED',
        sheets: err.sheets || [],
        expectedSheetName: err.expectedSheetName || '',
        error: err.message,
      });
    }
    res.status(500).json({ error: err.message || 'Nem sikerült kiértékelni a fájlt.' });
  }
});

app.put('/api/sessions/:classId/:rubricId/student/:studentId', (req, res) => {
  try {
    const { classId, rubricId, studentId } = req.params;
    const { evaluation, expectedRevision, schoolYear } = req.body || {};
    const rubric = getRubricById(rubricId);
    if (!rubric) return res.status(400).json({ error: 'Ismeretlen dolgozat-típus.' });
    if (!evaluation || !Array.isArray(evaluation.items)) {
      return res.status(400).json({ error: 'Hiányzó vagy érvénytelen értékelési adat.' });
    }

    // D-01 & D-03: Csak a meglévő szerveroldali értékelés módosítható, revízió-ellenőrzéssel két fül ellen
    const existingSession = sessionStore.loadSession(classId, rubricId, schoolYear);
    const existingRecord = existingSession.records[studentId];
    if (!existingRecord || !existingRecord.evaluation) {
      return res.status(404).json({ error: 'A módosítani kívánt tanulói értékelés nem található.' });
    }

    const currentRevision = Number.isInteger(existingRecord.revision) ? existingRecord.revision : 0;
    if (expectedRevision !== undefined && expectedRevision !== null && Number(expectedRevision) !== currentRevision) {
      return res.status(409).json({
        error: 'Ütközés: ezt az értékelést közben egy másik böngészőfülön módosították. Állítsd vissza a szerveren tárolt friss állapotot!',
        code: 'REVISION_CONFLICT',
        serverRevision: currentRevision,
        serverEvaluation: recomputeEvaluationServerSide(existingRecord.evaluation),
      });
    }

    const incomingById = new Map(evaluation.items.map((it) => [String(it.id), it]));
    const mergedItems = existingRecord.evaluation.items.map((baseItem) => {
      const inc = incomingById.get(String(baseItem.id));
      if (!inc) return baseItem;
      const rawScore = Number(inc.score);
      const boundedScore = Number.isFinite(rawScore)
        ? Math.max(0, Math.min(baseItem.max, Math.round(rawScore)))
        : baseItem.score;
      return {
        ...baseItem,
        score: boundedScore,
        overrideNote: typeof inc.overrideNote === 'string' ? inc.overrideNote.slice(0, 1000) : (baseItem.overrideNote || ''),
      };
    });

    const sanitized = recomputeEvaluationServerSide({
      ...existingRecord.evaluation,
      items: mergedItems,
    });

    const updatedSession = sessionStore.setStudentEvaluation(classId, rubricId, studentId, sanitized, schoolYear);
    const savedRec = updatedSession.records[studentId];
    res.json({ evaluation: sanitized, revision: savedRec ? savedRec.revision : currentRevision + 1, session: updatedSession });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Nem sikerült menteni a módosítást.' });
  }
});

app.delete('/api/sessions/:classId/:rubricId/student/:studentId', (req, res) => {
  try {
    const { classId, rubricId, studentId } = req.params;
    const schoolYear = (req.query && req.query.schoolYear) || (req.body && req.body.schoolYear) || undefined;
    const updatedSession = sessionStore.removeStudentEvaluation(classId, rubricId, studentId, schoolYear);
    res.json({ session: updatedSession });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Nem sikerült törölni a tanuló értékelését.' });
  }
});

// --- Szabad / tömeges kiértékelés (osztálymappa vagy tetszőleges fájlok) ---
app.post('/api/evaluate', upload.array('files', 100), async (req, res) => {
  try {
    const rubricId = req.body.rubricId;
    const rubric = getRubricById(rubricId);
    if (!rubric) {
      return res.status(400).json({ error: 'Ismeretlen dolgozat-típus.' });
    }

    const files = req.files || [];
    if (files.length === 0) {
      return res.status(400).json({ error: 'Nem érkezett kiértékelendő .xlsx fájl.' });
    }

    let relativePaths = [];
    if (req.body.relativePaths) {
      try {
        relativePaths = JSON.parse(req.body.relativePaths);
      } catch {
        relativePaths = [];
      }
    }

    const results = [];
    const errors = [];

    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const decodedName = decodeOriginalName(f.originalname);
      const relPath = relativePaths[i] || decodedName;

      if (!/\.xlsx$/i.test(decodedName) || decodedName.startsWith('~$')) {
        continue;
      }

      const studentName = inferStudentName(relPath, decodedName);
      try {
        const evaluation = await evaluateWorkbook(f.buffer, decodedName, studentName, rubric);
        evaluation.relativePath = relPath;
        results.push(evaluation);
      } catch (err) {
        errors.push({
          filename: decodedName,
          studentName,
          error: err.message || 'Nem sikerült beolvasni a fájlt.',
        });
      }
    }

    res.json({ results, errors });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Váratlan hiba történt a kiértékelés során.' });
  }
});

// --- Export végpontok ---
const EXPORT_RUBRIC_NAMES = {
  '01_arosszehasonlitas': 'Gyakorlati jegy 01',
  '02_ki_mit_tud': 'Gyakorlati jegy 02',
  '03_szallodai_nyilvantartas': 'Gyakorlati jegy 03',
  '04_temazaro': 'Témazáró dolgozat',
};

function getExportRubricName(evaluation) {
  if (!evaluation) return 'Dolgozat';
  const r = getRubricById(evaluation.rubricId);
  if (r && r.exportShortName) return r.exportShortName;
  return EXPORT_RUBRIC_NAMES[evaluation.rubricId] || evaluation.rubricTitle || 'Dolgozat';
}

function formatEvalTimestamp(isoDate) {
  const d = isoDate ? new Date(isoDate) : new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}`;
}

function buildStudentHtmlFilename(evaluation) {
  const student = sanitizeFileName(evaluation.studentName);
  const rubricName = sanitizeFileName(getExportRubricName(evaluation));
  const stamp = formatEvalTimestamp(evaluation.evaluatedAt);
  return `${student} - ${rubricName} - ${stamp}`;
}

function resolveAuthoritativeClassEvaluations(classId, rubricId, schoolYear) {
  const cls = classStore.loadClasses().find((c) => c.id === classId);
  if (!cls) return null;
  const session = sessionStore.loadSession(classId, rubricId, schoolYear);
  const evaluations = [];
  for (const s of cls.students) {
    const rec = session.records[s.id];
    if (rec && rec.evaluation) {
      evaluations.push(recomputeEvaluationServerSide({ ...rec.evaluation, studentName: s.name }));
    }
  }
  return { cls, evaluations };
}

app.post('/api/report/html', (req, res) => {
  try {
    const incoming = req.body || {};
    let evaluation = null;

    // D-01 & D-06: Ha van classId + rubricId + studentId, KÖTELEZŐEN a megadott tanév szerveroldali rekordjából exportálunk
    if (incoming.classId && incoming.rubricId && incoming.studentId) {
      const session = sessionStore.loadSession(incoming.classId, incoming.rubricId, incoming.schoolYear);
      const rec = session.records[incoming.studentId];
      if (!rec || !rec.evaluation) {
        return res.status(404).json({ error: 'A kért tanulói értékelés nem található a szerveren.' });
      }
      evaluation = recomputeEvaluationServerSide(rec.evaluation);
    } else if (Array.isArray(incoming.items)) {
      evaluation = recomputeEvaluationServerSide(incoming);
    } else {
      return res.status(400).json({ error: 'Hiányzó értékelési adatok.' });
    }

    const html = generateStudentHtml(evaluation);
    const outName = `${buildStudentHtmlFilename(evaluation)}.html`;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(outName)}`);
    res.send(html);
  } catch (err) {
    res.status(500).json({ error: err.message || 'Nem sikerült a HTML riport elkészítése.' });
  }
});

app.post('/api/report/zip', async (req, res) => {
  try {
    const { classId, rubricId, schoolYear, evaluations, className, rosterStudents } = req.body || {};
    let cleanEvaluations = [];
    let effectiveClassName = className;
    let effectiveRoster = rosterStudents;

    if (classId && rubricId) {
      const resolved = resolveAuthoritativeClassEvaluations(classId, rubricId, schoolYear);
      if (!resolved) return res.status(404).json({ error: 'A megadott osztály nem található.' });
      cleanEvaluations = resolved.evaluations;
      effectiveClassName = resolved.cls.name;
      effectiveRoster = resolved.cls.students;
    } else if (Array.isArray(evaluations)) {
      cleanEvaluations = evaluations.map((ev) => recomputeEvaluationServerSide(ev));
    }

    if (cleanEvaluations.length === 0) {
      return res.status(400).json({ error: 'Nincs exportálható értékelés.' });
    }

    const zip = new JSZip();
    const usedNames = new Set();

    for (const ev of cleanEvaluations) {
      const baseName = buildStudentHtmlFilename(ev);
      let finalName = `${baseName}.html`;
      let idx = 2;
      while (usedNames.has(finalName.toLowerCase())) {
        finalName = `${baseName} (${idx}).html`;
        idx += 1;
      }
      usedNames.add(finalName.toLowerCase());
      zip.file(finalName, generateStudentHtml(ev));
    }

    const prefix = effectiveClassName ? `${sanitizeFileName(effectiveClassName)} - ` : '';
    const rubricName = sanitizeFileName(getExportRubricName(cleanEvaluations[0]));
    const nowStamp = formatEvalTimestamp(new Date().toISOString());

    const summaryHtml = generateSummaryHtml(cleanEvaluations, {
      className: effectiveClassName,
      rosterStudents: effectiveRoster,
      rubricTitle: cleanEvaluations[0].rubricTitle,
    });
    zip.file(`${prefix}${rubricName} - ${nowStamp} - Összesítő.html`, summaryHtml);

    const zipBuf = await zip.generateAsync({ type: 'nodebuffer' });
    const zipName = `${prefix}${rubricName} - ${nowStamp}.zip`;
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(zipName)}`);
    res.send(zipBuf);
  } catch (err) {
    res.status(500).json({ error: err.message || 'Nem sikerült a ZIP csomag elkészítése.' });
  }
});

app.post('/api/report/summary-html', (req, res) => {
  try {
    const { classId, rubricId, schoolYear, evaluations, className, rosterStudents, rubricTitle } = req.body || {};
    let evalList = [];
    let effectiveClassName = className;
    let effectiveRoster = rosterStudents;

    if (classId && rubricId) {
      const resolved = resolveAuthoritativeClassEvaluations(classId, rubricId, schoolYear);
      if (!resolved) return res.status(404).json({ error: 'A megadott osztály nem található.' });
      evalList = resolved.evaluations;
      effectiveClassName = resolved.cls.name;
      effectiveRoster = resolved.cls.students;
    } else {
      evalList = (evaluations || []).map((ev) => recomputeEvaluationServerSide(ev));
    }

    if (evalList.length === 0 && (!Array.isArray(effectiveRoster) || effectiveRoster.length === 0)) {
      return res.status(400).json({ error: 'Nincs exportálható értékelés.' });
    }
    const rubObj = rubricId ? getRubricById(rubricId) : null;
    const effectiveRubricTitle = (rubObj && rubObj.title) || rubricTitle || (evalList[0] && evalList[0].rubricTitle) || 'Dolgozat';
    const html = generateSummaryHtml(evalList, {
      className: effectiveClassName,
      rosterStudents: effectiveRoster,
      rubricTitle: effectiveRubricTitle,
    });
    const prefix = effectiveClassName ? `${sanitizeFileName(effectiveClassName)} - ` : '';
    const rubricName = sanitizeFileName(
      getExportRubricName(evalList[0] || { rubricId, rubricTitle: effectiveRubricTitle })
    );
    const nowStamp = formatEvalTimestamp(new Date().toISOString());
    const outName = `${prefix}${rubricName} - ${nowStamp} - Összesítő.html`;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(outName)}`);
    res.send(html);
  } catch (err) {
    res.status(500).json({ error: err.message || 'Nem sikerült az összesítő HTML elkészítése.' });
  }
});

async function startServer() {
  try {
    const classes = await classStore.initClassesFromDefaultKretaIfNeeded();
    console.log(`Betöltött osztályok: ${classes.map((c) => `${c.name} (${c.students.length} fő)`).join(', ') || 'nincs'}`);
  } catch (err) {
    console.warn('Nem sikerült az alapértelmezett KRÉTA export betöltése:', err.message);
  }

  app.listen(PORT, HOST, () => {
    console.log(`Informatika dolgozatjavító szerver elindult (csak helyi elérés): http://localhost:${PORT}`);
  });
}

if (require.main === module) {
  startServer();
}

module.exports = { app, startServer };
