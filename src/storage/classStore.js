const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const ExcelJS = require('exceljs');

const DATA_DIR = path.join(__dirname, '..', '..', 'data');
const CLASSES_FILE = path.join(DATA_DIR, 'classes.json');
const DEFAULT_KRETA_FILE = path.join(__dirname, '..', '..', 'Source', 'tanulokexport.xlsx');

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

function loadClasses() {
  ensureDataDir();
  if (!fs.existsSync(CLASSES_FILE)) {
    return [];
  }
  try {
    const raw = fs.readFileSync(CLASSES_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed.classes) ? parsed.classes : [];
  } catch {
    return [];
  }
}

function saveClasses(classes) {
  ensureDataDir();
  const sorted = [...classes]
    .sort((a, b) => sortHungarian(a.name, b.name))
    .map((cls) => ({
      ...cls,
      students: [...(cls.students || [])].sort((a, b) => sortHungarian(a.name, b.name)),
    }));
  fs.writeFileSync(CLASSES_FILE, JSON.stringify({ updatedAt: new Date().toISOString(), classes: sorted }, null, 2), 'utf8');
  return sorted;
}

/**
 * KRÉTA tanulokexport.xlsx feldolgozása: A oszlop (Neve) + G oszlop (Osztály), évfolyamszűréssel.
 * Támogatott szűrők: '6-8' (6., 7., 8. évfolyam), '6.', '7.', '8.', '5.', 'all'.
 */
async function parseKretaExportBuffer(buffer, gradeFilter = '6-8') {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const ws = wb.worksheets[0];
  if (!ws) throw new Error('Az Excel-fájl nem tartalmaz munkalapot.');

  // Fejléc alapján is felismeri, de alapértelmezett az A (1) és G (7) oszlop
  let nameCol = 1;
  let classCol = 7;
  const headerRow = ws.getRow(1);
  headerRow.eachCell((cell, colNumber) => {
    const val = String(cell.value || '').trim().toLowerCase();
    if (val === 'neve' || val === 'név') nameCol = colNumber;
    if (val === 'osztály' || val === 'osztaly') classCol = colNumber;
  });

  const filterPrefix = String(gradeFilter || '').trim().toLowerCase();
  const classMap = new Map();

  ws.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const rawName = row.getCell(nameCol).value;
    const rawClass = row.getCell(classCol).value;
    const className = String(rawClass || '').trim();
    const studentName = normalizeStudentName(rawName);
    if (!className || !studentName) return;

    if (filterPrefix === '6-8') {
      if (!/^[678]\./i.test(className)) return;
    } else if (filterPrefix && filterPrefix !== 'all') {
      if (!className.toLowerCase().startsWith(filterPrefix)) return;
    }

    if (!classMap.has(className)) {
      classMap.set(className, []);
    }
    classMap.get(className).push({
      id: makeId('stu', `${className}::${studentName}`),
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

async function initClassesFromDefaultKretaIfNeeded() {
  const existing = loadClasses();
  const has6 = existing.some((c) => /^6\./i.test(c.name));
  const has7 = existing.some((c) => /^7\./i.test(c.name));
  const has8 = existing.some((c) => /^8\./i.test(c.name));
  if (has6 && has7 && has8) return existing;
  if (!fs.existsSync(DEFAULT_KRETA_FILE)) return existing;

  const buf = fs.readFileSync(DEFAULT_KRETA_FILE);
  const imported = await parseKretaExportBuffer(buf, '6-8');
  const map = new Map(existing.map((c) => [c.name.toLowerCase(), c]));
  for (const cls of imported) {
    if (!map.has(cls.name.toLowerCase())) {
      map.set(cls.name.toLowerCase(), cls);
    }
  }
  return saveClasses(Array.from(map.values()));
}

function upsertClass({ id, name, studentNames }) {
  const cleanName = String(name || '').trim();
  if (!cleanName) throw new Error('Az osztály neve nem lehet üres.');

  const classes = loadClasses();
  const existingIdx = id
    ? classes.findIndex((c) => c.id === id)
    : classes.findIndex((c) => c.name.toLowerCase() === cleanName.toLowerCase());

  const existingStudentsByName = new Map();
  if (existingIdx >= 0) {
    for (const s of classes[existingIdx].students || []) {
      existingStudentsByName.set(s.name.toLowerCase(), s);
    }
  }

  const seen = new Set();
  const students = [];
  for (const raw of studentNames || []) {
    const clean = normalizeStudentName(raw);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const prev = existingStudentsByName.get(key);
    students.push(prev || { id: makeId('stu', `${cleanName}::${clean}`), name: clean });
  }

  const classObj = {
    id: existingIdx >= 0 ? classes[existingIdx].id : makeId('cls', cleanName),
    name: cleanName,
    students,
  };

  if (existingIdx >= 0) classes[existingIdx] = classObj;
  else classes.push(classObj);

  const saved = saveClasses(classes);
  return { classObj, classes: saved };
}

function deleteClass(classId) {
  const classes = loadClasses().filter((c) => c.id !== classId);
  return saveClasses(classes);
}

module.exports = {
  loadClasses,
  saveClasses,
  parseKretaExportBuffer,
  initClassesFromDefaultKretaIfNeeded,
  upsertClass,
  deleteClass,
};
