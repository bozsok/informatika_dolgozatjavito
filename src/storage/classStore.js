const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const ExcelJS = require('exceljs');
const { getCurrentSchoolYear, resolveSchoolYear } = require('./sessionStore');

const DATA_DIR = process.env.APP_DATA_DIR
  ? path.resolve(process.env.APP_DATA_DIR)
  : path.join(__dirname, '..', '..', 'data');
const LEGACY_CLASSES_FILE = path.join(DATA_DIR, 'classes.json');
const DEFAULT_KRETA_FILE = path.join(__dirname, '..', '..', 'Source', 'tanulokexport.xlsx');

function safeKey(str) {
  return String(str || '').replace(/[^a-zA-Z0-9_-]/g, '_');
}

function classesFilePath(schoolYear) {
  const sy = resolveSchoolYear(schoolYear);
  return path.join(DATA_DIR, `classes__${safeKey(sy)}.json`);
}

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function makeId(prefix, text) {
  const hash = crypto.createHash('sha1').update(String(text)).digest('hex').slice(0, 8);
  const slug = String(text)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 20);
  return `${prefix}_${slug || 'elem'}_${hash}`;
}

function makeStudentId(className, studentName, occurrenceIndex = 1, omId = '') {
  if (omId) {
    return makeId('stu', `${className}::om:${omId}`);
  }
  if (occurrenceIndex > 1) {
    return makeId('stu', `${className}::${studentName}::#${occurrenceIndex}`);
  }
  return makeId('stu', `${className}::${studentName}`);
}

/**
 * Csupa nagybetűs KRÉTA-nevek (pl. "ÁDÁM BENCE TAMÁS") normalizálása magyar címbetűs alakra.
 * Ha vegyes kis-/nagybetűs, érintetlenül hagyja.
 */
function normalizeStudentName(rawName) {
  const clean = String(rawName || '').trim().replace(/\s+/g, ' ');
  if (!clean) return '';
  const hasLower = /[a-záéíóöőúüű]/.test(clean);
  if (hasLower) return clean;
  return clean
    .toLocaleLowerCase('hu-HU')
    .replace(/(^|[\s-])([a-záéíóöőúüű])/g, (_m, sep, ch) => sep + ch.toLocaleUpperCase('hu-HU'));
}

function sortHungarian(a, b) {
  return String(a).localeCompare(String(b), 'hu');
}

function writeJsonAtomic(filePath, data) {
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function readClassesFile(filePath) {
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.classes)) {
      throw new Error('Érvénytelen osztálynévsor-szerkezet.');
    }
    return parsed.classes;
  } catch (err) {
    const bakPath = `${filePath}.corrupt.${Date.now()}.bak`;
    try { fs.copyFileSync(filePath, bakPath); } catch { /* ignore */ }
    throw new Error(`Sérült az osztálynévsor fájl (${path.basename(filePath)}). Biztonsági másolat készült: ${path.basename(bakPath)}.`);
  }
}

function resolveLegacyClassesSchoolYear() {
  if (!fs.existsSync(LEGACY_CLASSES_FILE)) return null;
  try {
    const raw = fs.readFileSync(LEGACY_CLASSES_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.schoolYear === 'string' && /^\d{4}-\d{4}$/.test(parsed.schoolYear.trim())) {
      return parsed.schoolYear.trim();
    }
    if (parsed && parsed.updatedAt) {
      const d = new Date(parsed.updatedAt);
      if (!Number.isNaN(d.getTime())) return getCurrentSchoolYear(d);
    }
  } catch {
    // sérült JSON esetén az mtime-ból vagy az olvasáskor keletkező hibából dől el
  }
  try {
    const st = fs.statSync(LEGACY_CLASSES_FILE);
    return getCurrentSchoolYear(st.mtime);
  } catch {
    return getCurrentSchoolYear();
  }
}

function migrateLegacyClassesIfNeeded() {
  ensureDataDir();
  if (!fs.existsSync(LEGACY_CLASSES_FILE)) return null;
  const legacySy = resolveLegacyClassesSchoolYear();
  if (!legacySy) return null;
  const targetPath = classesFilePath(legacySy);
  if (!fs.existsSync(targetPath)) {
    const legacyClasses = readClassesFile(LEGACY_CLASSES_FILE);
    saveClasses(legacyClasses, legacySy);
  }
  return legacySy;
}

function loadClasses(schoolYear) {
  ensureDataDir();
  const sy = resolveSchoolYear(schoolYear);
  const syPath = classesFilePath(sy);
  // Ha a kért tanév saját fájlja már létezik, ne blokkolja egy esetleges sérült régi classes.json
  if (fs.existsSync(syPath)) {
    return readClassesFile(syPath);
  }
  if (fs.existsSync(LEGACY_CLASSES_FILE)) {
    const legacySy = resolveLegacyClassesSchoolYear();
    if (legacySy === sy) {
      migrateLegacyClassesIfNeeded();
      if (fs.existsSync(syPath)) {
        return readClassesFile(syPath);
      }
    }
  }
  return [];
}

function saveClasses(classes, schoolYear) {
  ensureDataDir();
  const sy = resolveSchoolYear(schoolYear);
  const syPath = classesFilePath(sy);
  const sorted = [...classes]
    .sort((a, b) => sortHungarian(a.name, b.name))
    .map((cls) => ({
      ...cls,
      students: [...(cls.students || [])].sort((a, b) => sortHungarian(a.name, b.name)),
    }));
  writeJsonAtomic(syPath, { schoolYear: sy, updatedAt: new Date().toISOString(), classes: sorted });
  return sorted;
}

/**
 * KRÉTA tanulokexport.xlsx feldolgozása: A oszlop (Neve) + G oszlop (Osztály), évfolyamszűréssel.
 * Támogatott szűrők: '5-8' (5–8. évfolyam), '6-8', '5.', '6.', '7.', '8.', 'all'.
 */
async function parseKretaExportBuffer(buffer, gradeFilter = '5-8') {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const ws = wb.worksheets[0];
  if (!ws) throw new Error('Az Excel-fájl nem tartalmaz munkalapot.');

  // Fejléc alapján is felismeri, de alapértelmezett az A (1) és G (7) oszlop
  let nameCol = 1;
  let classCol = 7;
  let omCol = 0;
  const headerRow = ws.getRow(1);
  headerRow.eachCell((cell, colNumber) => {
    const val = String(cell.value || '').trim().toLowerCase();
    if (val === 'neve' || val === 'név') nameCol = colNumber;
    if (val === 'osztály' || val === 'osztaly') classCol = colNumber;
    if (val.includes('oktatási azonosító') || val.includes('oktatasi azonosito') || val === 'om azonosító' || val === 'azonosító') {
      omCol = colNumber;
    }
  });

  const filterPrefix = String(gradeFilter || '').trim().toLowerCase();
  const classMap = new Map();
  const nameCountsByClass = new Map();

  ws.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const rawName = row.getCell(nameCol).value;
    const rawClass = row.getCell(classCol).value;
    const rawOm = omCol > 0 ? String(row.getCell(omCol).value || '').trim() : '';
    const className = String(rawClass || '').trim();
    const studentName = normalizeStudentName(rawName);
    if (!className || !studentName) return;

    if (filterPrefix === '5-8') {
      if (!/^[5678]\./i.test(className)) return;
    } else if (filterPrefix === '6-8') {
      if (!/^[678]\./i.test(className)) return;
    } else if (filterPrefix && filterPrefix !== 'all') {
      if (!className.toLowerCase().startsWith(filterPrefix)) return;
    }

    if (!classMap.has(className)) {
      classMap.set(className, []);
      nameCountsByClass.set(className, new Map());
    }
    const counts = nameCountsByClass.get(className);
    const nameKey = studentName.toLowerCase();
    const occ = (counts.get(nameKey) || 0) + 1;
    counts.set(nameKey, occ);

    classMap.get(className).push({
      id: makeStudentId(className, studentName, occ, rawOm),
      name: studentName,
    });
  });

  const classes = [];
  for (const [className, students] of classMap.entries()) {
    classes.push({
      id: makeId('cls', className),
      name: className,
      students: students.sort((a, b) => sortHungarian(a.name, b.name)),
    });
  }

  return classes.sort((a, b) => sortHungarian(a.name, b.name));
}

async function initClassesFromDefaultKretaIfNeeded(schoolYear) {
  ensureDataDir();
  const sy = resolveSchoolYear(schoolYear);
  const syPath = classesFilePath(sy);
  // Ha a kért tanév saját névsorfájlja már létezik, ne blokkolja egy esetleges sérült régi classes.json
  if (fs.existsSync(syPath)) {
    return loadClasses(sy);
  }
  // Másik (korábbi vagy jövőbeli) tanév esetén soha ne töltsük be automatikusan az alapértelmezett KRÉTA exportot
  if (sy !== getCurrentSchoolYear()) {
    return loadClasses(sy);
  }
  const legacySy = resolveLegacyClassesSchoolYear();
  if (legacySy === sy) {
    migrateLegacyClassesIfNeeded();
    if (fs.existsSync(syPath)) return loadClasses(sy);
  }
  // Ha egy korábbi tanévből származó régi classes.json létezik, az aktuális (új) tanévhez ne importáljunk automatikusan
  if (legacySy && legacySy !== sy) {
    return [];
  }
  if (!fs.existsSync(DEFAULT_KRETA_FILE)) return [];

  const buf = fs.readFileSync(DEFAULT_KRETA_FILE);
  const imported = await parseKretaExportBuffer(buf, '5-8');
  return saveClasses(imported, sy);
}

function upsertClass({ id, name, studentNames, schoolYear }) {
  const cleanName = String(name || '').trim();
  if (!cleanName) throw new Error('Az osztály neve nem lehet üres.');

  const sy = resolveSchoolYear(schoolYear);
  const classes = loadClasses(sy);
  const existingIdx = id
    ? classes.findIndex((c) => c.id === id)
    : classes.findIndex((c) => c.name.toLowerCase() === cleanName.toLowerCase());

  const existingStudentsByName = new Map();
  if (existingIdx >= 0) {
    for (const s of classes[existingIdx].students || []) {
      const k = s.name.toLowerCase();
      if (!existingStudentsByName.has(k)) existingStudentsByName.set(k, []);
      existingStudentsByName.get(k).push(s);
    }
  }

  const occurrenceByName = new Map();
  const usedIds = new Set();
  const students = [];
  for (const raw of studentNames || []) {
    const clean = normalizeStudentName(raw);
    if (!clean) continue;
    const key = clean.toLowerCase();
    const occ = (occurrenceByName.get(key) || 0) + 1;
    occurrenceByName.set(key, occ);

    const prevList = existingStudentsByName.get(key) || [];
    const prev = prevList[occ - 1];
    let stuId = prev && !usedIds.has(prev.id) ? prev.id : makeStudentId(cleanName, clean, occ);
    while (usedIds.has(stuId)) {
      stuId = makeStudentId(cleanName, clean, occ + usedIds.size);
    }
    usedIds.add(stuId);
    students.push({ id: stuId, name: clean });
  }

  const classObj = {
    id: existingIdx >= 0 ? classes[existingIdx].id : makeId('cls', cleanName),
    name: cleanName,
    students,
  };

  if (existingIdx >= 0) classes[existingIdx] = classObj;
  else classes.push(classObj);

  const saved = saveClasses(classes, sy);
  return { classObj, classes: saved };
}

function deleteClass(classId, schoolYear) {
  const sy = resolveSchoolYear(schoolYear);
  const classes = loadClasses(sy).filter((c) => c.id !== classId);
  return saveClasses(classes, sy);
}

module.exports = {
  loadClasses,
  saveClasses,
  migrateLegacyClassesIfNeeded,
  parseKretaExportBuffer,
  initClassesFromDefaultKretaIfNeeded,
  upsertClass,
  deleteClass,
};
