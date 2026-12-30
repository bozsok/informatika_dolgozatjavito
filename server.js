const path = require('path');
const express = require('express');
const multer = require('multer');
const JSZip = require('jszip');

const { getAllRubrics, getRubricById, getRubricEtalon, getRubricAssetPath } = require('./src/rubrics');
const { evaluateWorkbook } = require('./src/evaluator/engine');
const { evaluateWordDocument } = require('./src/evaluator/wordEngine');
const { evaluateTxtDocument } = require('./src/evaluator/txtEngine');
const { generateStudentHtml } = require('./src/evaluator/reportGenerator');

async function evaluateByRubric(buffer, filename, studentName, rubric) {
  const ft = (rubric.fileType || 'xlsx').toLowerCase();
  if (ft === 'txt') {
    return evaluateTxtDocument(buffer, filename, studentName, rubric);
  }
  if (ft === 'docx') {
    return evaluateWordDocument(buffer, filename, studentName, rubric);
  }
  return evaluateWorkbook(buffer, filename, studentName, rubric);
}
const { generateSummaryHtml } = require('./src/evaluator/summaryExporter');
const classStore = require('./src/storage/classStore');
const sessionStore = require('./src/storage/sessionStore');

const app = express();
const PORT = 3500;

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

    let finalClasses;
    if (replaceExisting) {
      finalClasses = classStore.saveClasses(imported);
    } else {
      const current = classStore.loadClasses();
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
    const session = sessionStore.loadSession(req.params.classId, req.params.rubricId);
    res.json({ session });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Nem sikerült betölteni a javítási munkamenetet.' });
  }
});

app.post('/api/sessions/:classId/:rubricId/evaluate-student', upload.single('file'), async (req, res) => {
  try {
    const { classId, rubricId } = req.params;
    const { studentId, studentName, forceOverwrite } = req.body || {};
    const rubric = getRubricById(rubricId);
    if (!rubric) return res.status(400).json({ error: 'Ismeretlen dolgozat-típus.' });
    if (!studentId) return res.status(400).json({ error: 'Hiányzik a tanuló azonosítója.' });
    if (!req.file) return res.status(400).json({ error: `Nem érkezett .${rubric.fileType || 'xlsx'} fájl.` });

    const existingSession = sessionStore.loadSession(classId, rubricId);
    const existingRecord = existingSession.records[studentId];
    if (existingRecord && existingRecord.locked && forceOverwrite !== 'true') {
      return res.status(409).json({
        error: 'Ez a tanuló már ki lett értékelve. Az újbóli beolvasáshoz használd az Újraolvasás gombot.',
      });
    }

    const decodedName = decodeOriginalName(req.file.originalname);
    const evaluation = await evaluateByRubric(req.file.buffer, decodedName, studentName, rubric);
    evaluation.studentId = studentId;
    evaluation.classId = classId;

    const updatedSession = sessionStore.setStudentEvaluation(classId, rubricId, studentId, evaluation);
    res.json({ evaluation, session: updatedSession });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Nem sikerült kiértékelni a fájlt.' });
  }
});

app.put('/api/sessions/:classId/:rubricId/student/:studentId', (req, res) => {
  try {
    const { classId, rubricId, studentId } = req.params;
    const { evaluation } = req.body || {};
    if (!evaluation) return res.status(400).json({ error: 'Hiányzó értékelési adat.' });
    const updatedSession = sessionStore.setStudentEvaluation(classId, rubricId, studentId, evaluation);
    res.json({ session: updatedSession });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Nem sikerült menteni a módosítást.' });
  }
});

app.delete('/api/sessions/:classId/:rubricId/student/:studentId', (req, res) => {
  try {
    const { classId, rubricId, studentId } = req.params;
    const updatedSession = sessionStore.removeStudentEvaluation(classId, rubricId, studentId);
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

app.post('/api/report/html', (req, res) => {
  try {
    const evaluation = req.body;
    if (!evaluation || !Array.isArray(evaluation.items)) {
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
    const { evaluations, className, rosterStudents } = req.body || {};
    if (!Array.isArray(evaluations) || evaluations.length === 0) {
      return res.status(400).json({ error: 'Nincs exportálható értékelés.' });
    }

    const zip = new JSZip();
    const usedNames = new Set();

    for (const ev of evaluations) {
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

    const prefix = className ? `${sanitizeFileName(className)} - ` : '';
    const rubricName = sanitizeFileName(getExportRubricName(evaluations[0]));
    const nowStamp = formatEvalTimestamp(new Date().toISOString());

    const summaryHtml = generateSummaryHtml(evaluations, {
      className,
      rosterStudents,
      rubricTitle: evaluations[0].rubricTitle,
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
    const { evaluations, className, rosterStudents, rubricId, rubricTitle } = req.body || {};
    if ((!Array.isArray(evaluations) || evaluations.length === 0) && (!Array.isArray(rosterStudents) || rosterStudents.length === 0)) {
      return res.status(400).json({ error: 'Nincs exportálható értékelés.' });
    }
    const evalList = evaluations || [];
    const effectiveRubricTitle = rubricTitle || (evalList[0] && evalList[0].rubricTitle) || 'Dolgozat';
    const html = generateSummaryHtml(evalList, {
      className,
      rosterStudents,
      rubricTitle: effectiveRubricTitle,
    });
    const prefix = className ? `${sanitizeFileName(className)} - ` : '';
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

  app.listen(PORT, () => {
    console.log(`Excel dolgozatjavító szerver elindult: http://localhost:${PORT}`);
  });
}

startServer();
