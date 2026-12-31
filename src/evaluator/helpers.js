/**
 * Segédfüggvények Excel-munkafüzetek vizsgálatához (exceljs alapú).
 */

const EN_TO_HU_FUNCS = {
  SUM: 'SZUM',
  AVERAGE: 'ÁTLAG',
  MIN: 'MIN',
  MAX: 'MAX',
  COUNTIF: 'DARABTELI',
  IF: 'HA',
};

// Standard Office 2013/2016+ témaszín-paletta (RGB közelítés)
const OFFICE_THEME_COLORS = {
  0: [255, 255, 255], // Fehér (Background 1)
  1: [0, 0, 0],       // Fekete (Text 1)
  2: [231, 230, 230], // Világosszürke (Background 2)
  3: [68, 84, 106],   // Sötét kékes-szürke (Text 2)
  4: [68, 114, 196],  // Kék (Accent 1)
  5: [237, 125, 49],  // Narancs (Accent 2)
  6: [165, 165, 165], // Szürke (Accent 3)
  7: [255, 192, 0],   // Arany / Sárga (Accent 4)
  8: [91, 155, 213],  // Világoskék (Accent 5)
  9: [112, 173, 71],  // Zöld (Accent 6)
};

function colToNum(col) {
  let num = 0;
  const upper = col.toUpperCase();
  for (let i = 0; i < upper.length; i++) {
    num = num * 26 + (upper.charCodeAt(i) - 64);
  }
  return num;
}

function numToCol(num) {
  let str = '';
  let n = num;
  while (n > 0) {
    const rem = (n - 1) % 26;
    str = String.fromCharCode(65 + rem) + str;
    n = Math.floor((n - 1) / 26);
  }
  return str;
}

function parseCellRef(ref) {
  const m = String(ref).trim().toUpperCase().match(/^([A-Z]+)(\d+)$/);
  if (!m) throw new Error(`Érvénytelen cellahivatkozás: ${ref}`);
  return { col: colToNum(m[1]), row: parseInt(m[2], 10), colStr: m[1] };
}

function parseRange(rangeStr) {
  const parts = String(rangeStr).trim().toUpperCase().split(':');
  const start = parseCellRef(parts[0]);
  const end = parts[1] ? parseCellRef(parts[1]) : start;
  return {
    c1: Math.min(start.col, end.col),
    r1: Math.min(start.row, end.row),
    c2: Math.max(start.col, end.col),
    r2: Math.max(start.row, end.row),
  };
}

function expandRange(rangeStr) {
  const { c1, r1, c2, r2 } = parseRange(rangeStr);
  const cells = [];
  for (let r = r1; r <= r2; r++) {
    for (let c = c1; c <= c2; c++) {
      cells.push(`${numToCol(c)}${r}`);
    }
  }
  return cells;
}

function applyTint(rgb, tint) {
  if (!tint) return rgb;
  return rgb.map((v) => {
    if (tint < 0) return Math.round(v * (1 + tint));
    return Math.round(v + (255 - v) * tint);
  });
}

function colorObjToRgb(colorObj) {
  if (!colorObj) return null;
  if (colorObj.argb && typeof colorObj.argb === 'string') {
    const hex = colorObj.argb.length === 8 ? colorObj.argb.slice(2) : colorObj.argb;
    if (/^[0-9A-Fa-f]{6}$/.test(hex)) {
      return [
        parseInt(hex.slice(0, 2), 16),
        parseInt(hex.slice(2, 4), 16),
        parseInt(hex.slice(4, 6), 16),
      ];
    }
  }
  if (typeof colorObj.theme === 'number' && OFFICE_THEME_COLORS[colorObj.theme]) {
    return applyTint(OFFICE_THEME_COLORS[colorObj.theme], colorObj.tint || 0);
  }
  return null;
}

function rgbToHsl(r, g, b) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn: h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60; break;
      case gn: h = ((bn - rn) / d + 2) * 60; break;
      case bn: h = ((rn - gn) / d + 4) * 60; break;
    }
  }
  return { h, s: s * 100, l: l * 100 };
}

function matchColor(colorObj, category) {
  if (!colorObj) return false;

  // Közvetlen Office téma-egyezés
  if (typeof colorObj.theme === 'number') {
    if (category === 'white' && colorObj.theme === 0 && (colorObj.tint || 0) >= -0.1) return true;
    if (category === 'black' && colorObj.theme === 1 && (colorObj.tint || 0) <= 0.1) return true;
    if (category === 'blue' && (colorObj.theme === 4 || colorObj.theme === 8)) return true;
    if (category === 'orange' && colorObj.theme === 5) return true;
    if (category === 'gold' && colorObj.theme === 7) return true;
    if (category === 'green' && colorObj.theme === 9) return true;
  }

  const rgb = colorObjToRgb(colorObj);
  if (!rgb) return false;
  const [r, g, b] = rgb;
  const { h, s, l } = rgbToHsl(r, g, b);

  switch (category) {
    case 'white':
      return l >= 92;
    case 'black':
      return l <= 15;
    case 'red':
      return s >= 35 && l >= 15 && l <= 80 && (h <= 18 || h >= 340);
    case 'orange':
      return s >= 30 && l >= 20 && l <= 90 && h >= 12 && h <= 45;
    case 'gold':
      return s >= 25 && l >= 35 && l <= 95 && h >= 35 && h <= 65;
    case 'green':
      return s >= 18 && l >= 15 && l <= 92 && h >= 68 && h <= 165;
    case 'blue':
      return s >= 20 && l >= 15 && l <= 92 && h >= 185 && h <= 255;
    default:
      return false;
  }
}

function getCellFillColor(cell) {
  if (!cell || !cell.fill) return null;
  if (cell.fill.type === 'pattern' && cell.fill.pattern && cell.fill.pattern !== 'none') {
    return cell.fill.fgColor || null;
  }
  return cell.fill.fgColor || null;
}

function getCellFormula(cell) {
  if (!cell || cell.value == null) return null;
  if (typeof cell.value === 'object') {
    if (typeof cell.value.formula === 'string') return cell.value.formula.trim();
    if (typeof cell.value.sharedFormula === 'string' && cell.formula) {
      return String(cell.formula).trim();
    }
  }
  if (typeof cell.formula === 'string' && cell.formula.trim()) {
    return cell.formula.trim();
  }
  return null;
}

function getCellNumericOrTextValue(cell) {
  if (!cell || cell.value == null) return null;
  const v = cell.value;
  if (typeof v === 'object') {
    if (v instanceof Date) return v;
    if ('result' in v) return v.result;
    if (Array.isArray(v.richText)) {
      return v.richText.map((t) => t.text || '').join('');
    }
    if ('text' in v) return v.text;
    return null;
  }
  return v;
}

function getCellCommentText(cell) {
  if (!cell || !cell.note) return '';
  if (typeof cell.note === 'string') return cell.note.trim();
  if (cell.note && Array.isArray(cell.note.texts)) {
    return cell.note.texts.map((t) => t.text || '').join('').trim();
  }
  return '';
}

/**
 * X-06: Szigorú webes Excel megjegyzés-ellenőrzés („Nem támogatott funkció.”).
 * Támogatja a klasszikus jegyzetet, a webes Excel szálas megjegyzését és a
 * [Szálas megjegyzés] / [Threaded comment] visszafelé kompatibilis keretszövegét is,
 * de kizárólag akkor ad felmentést, ha a megjegyzés egészében a pontos előírt mondat.
 */
function isExactWebExcelUnsupportedText(raw) {
  if (!raw) return false;
  let text = String(raw).replace(/\r\n/g, '\n').trim();
  const threadedMatch = text.match(/(?:Megjegyzés|Comment)\s*:\s*([\s\S]+)$/i);
  if (threadedMatch && /\[(?:Szálas megjegyzés|Threaded comment)\]/i.test(text)) {
    text = threadedMatch[1].trim();
  } else {
    const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length >= 2 && /:$/.test(lines[0])) {
      text = lines.slice(1).join(' ');
    }
  }
  const normalized = text.replace(/\s+/g, ' ').replace(/\.+$/, '').trim().toLowerCase();
  return normalized === 'nem támogatott funkció';
}

function hasValidWebExcelUnsupportedNote(ws, cellAddr, threadedCommentsByCell = null) {
  if (!cellAddr) return false;
  const addrUpper = String(cellAddr).toUpperCase();
  if (threadedCommentsByCell && Array.isArray(threadedCommentsByCell[addrUpper])) {
    if (threadedCommentsByCell[addrUpper].some((t) => isExactWebExcelUnsupportedText(t))) {
      return true;
    }
  }
  const cell = ws.getCell(addrUpper);
  return isExactWebExcelUnsupportedText(getCellCommentText(cell));
}

function normalizeStr(s) {
  if (s == null) return '';
  return String(s).trim().replace(/\s+/g, ' ');
}

function stripAccents(s) {
  return normalizeStr(s)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function formulaToHungarian(formula) {
  if (!formula) return '(nincs képlet)';
  let res = formula.startsWith('=') ? formula : `=${formula}`;
  for (const [en, hu] of Object.entries(EN_TO_HU_FUNCS)) {
    const re = new RegExp(`\\b${en}\\(`, 'gi');
    res = res.replace(re, `${hu}(`);
  }
  // Argumentum-elválasztó vesszők cseréje pontosvesszőre a magyar kijelzéshez
  res = res.replace(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/g, ';');
  return res;
}

/**
 * Cellaegyesítés ellenőrzése (0 / 1 / 2 pont):
 * - 2 pont: pontosan a várt tartomány van egyesítve
 * - 1 pont: van egyesítés, amely fedi vagy érinti a várt tartományt, de eltérő méretű
 * - 0 pont: nincs egyesítés
 */
function checkMergeScore(ws, expectedRange) {
  const target = parseRange(expectedRange);
  const merges = (ws.model && Array.isArray(ws.model.merges)) ? ws.model.merges : [];
  let hasOverlap = false;
  let foundMerge = null;

  for (const m of merges) {
    const mr = parseRange(m);
    if (mr.c1 === target.c1 && mr.r1 === target.r1 && mr.c2 === target.c2 && mr.r2 === target.r2) {
      return {
        score: 2,
        max: 2,
        status: 'ok',
        detail: `Pontos cellaegyesítés (${expectedRange}).`,
      };
    }
    const overlaps = mr.c1 <= target.c2 && mr.c2 >= target.c1 && mr.r1 <= target.r2 && mr.r2 >= target.r1;
    if (overlaps) {
      hasOverlap = true;
      foundMerge = m;
    }
  }

  if (hasOverlap) {
    return {
      score: 1,
      max: 2,
      status: 'partial',
      detail: `Van cellaegyesítés (${foundMerge}), de nem a pontos ${expectedRange} tartományra.`,
    };
  }

  return {
    score: 0,
    max: 2,
    status: 'fail',
    detail: `Hiányzik a(z) ${expectedRange} tartomány cellaegyesítése.`,
  };
}

function isThickStyle(style) {
  return style === 'thick' || style === 'medium';
}

function isThinStyle(style) {
  return style === 'thin' || style === 'hair' || style === 'dotted';
}

function isDottedStyle(style) {
  // X-04: Csak valódi pontvonal (dotted) vagy hajszálvonal (hair); szaggatott (dashed/dashDot) kizárva
  return style === 'hair' || style === 'dotted';
}

function getDiagonalDirection(cell) {
  if (!cell || !cell.border || !cell.border.diagonal) return null;
  const d = cell.border.diagonal;
  if (!d.style || d.style === 'none') return null;
  if (d.up && d.down) return 'both';
  if (d.down) return 'down';
  if (d.up) return 'up';
  return null;
}

function hasDiagonal(cell) {
  return getDiagonalDirection(cell) !== null;
}

/**
 * X-05: Az Excel-számformátum első (pozitív) szakaszából eltávolítja az idézett szövegeket,
 * escapelt karaktereket és [...] zárójeles blokkokat, hogy a tényleges formátumtokenek vizsgálhatók legyenek.
 */
function stripNumFmtLiterals(numFmt) {
  if (!numFmt || typeof numFmt !== 'string') return '';
  const firstPart = numFmt.split(';')[0];
  return firstPart
    .replace(/"[^"]*"/g, '')
    .replace(/\\./g, '')
    .replace(/\[[^\]]*\]/g, '');
}

function hasCustomUnit(numFmt, acceptedUnits) {
  if (!numFmt || typeof numFmt !== 'string') return false;
  const firstPart = numFmt.split(';')[0];
  const tokens = stripNumFmtLiterals(firstPart);
  // Valódi számformátumnak kell lennie (General, 0 vagy # helyőrzővel)
  if (!/(?:General|[0#])/i.test(tokens)) return false;

  // Idézett literálok és zárójeles pénznem/egység szövegek kinyerése
  const literals = [];
  for (const m of firstPart.matchAll(/"([^"]*)"/g)) literals.push(m[1]);
  for (const m of firstPart.matchAll(/\[\$([^-\]]+)/g)) literals.push(m[1]);

  return acceptedUnits.some((u) => {
    const clean = u.toLowerCase().replace(/\./g, '\\.?');
    const exactUnitRe = new RegExp(`^\\s*${clean}\\s*$`, 'i');
    const wordUnitRe = new RegExp(`(?:^|\\s)${clean}(?:\\s|$)`, 'i');
    return literals.some((lit) => exactUnitRe.test(lit) || wordUnitRe.test(lit));
  });
}

function isCurrencyFt(numFmt, requireNoDecimals = false) {
  if (!numFmt || typeof numFmt !== 'string') return false;
  const firstPart = numFmt.split(';')[0];
  const tokens = stripNumFmtLiterals(firstPart);
  if (!/(?:General|[0#])/i.test(tokens)) return false;
  const hasFt = /"[^"]*\bft\b[^"]*"/i.test(firstPart) || /\[\$\s*ft\b/i.test(firstPart) || /\bhuf\b/i.test(firstPart);
  if (!hasFt) return false;
  if (requireNoDecimals) {
    if (/\.[0#?]+/.test(tokens)) return false;
  }
  return true;
}

function isCurrencyUsd(numFmt, requireTwoDecimals = true) {
  if (!numFmt || typeof numFmt !== 'string') return false;
  const firstPart = numFmt.split(';')[0];
  const tokens = stripNumFmtLiterals(firstPart);
  if (!/[0#]/.test(tokens)) return false;
  const hasDollar = /\[\$\$/.test(firstPart) || /\[\$\s*USD/i.test(firstPart) || /"[^"]*\$[^"]*"/.test(firstPart) || tokens.includes('$');
  if (!hasDollar) return false;
  if (requireTwoDecimals) {
    if (!hasTwoDecimals(numFmt)) return false;
  }
  return true;
}

function isPercentFormat(numFmt) {
  // X-05: Csak valódi % formátumtoken (idézőjelbe írt "%" literál nem százalékformátum!)
  const tokens = stripNumFmtLiterals(numFmt);
  return tokens.includes('%') && /[0#]/.test(tokens);
}

function hasTwoDecimals(numFmt) {
  // X-05: Pontosan 2 tizedesjegy az első formátumszakasz tényleges számformátum-tokenjeiben
  const tokens = stripNumFmtLiterals(numFmt);
  return /\.00(?![0#?])/.test(tokens);
}

function excelDateSerial(val) {
  if (val instanceof Date) {
    // Excel epoch: 1899-12-30
    return Math.round((val.getTime() - Date.UTC(1899, 11, 30)) / 86400000);
  }
  if (typeof val === 'number') return val;
  return null;
}

function approxEqual(a, b, tol = 0.05) {
  if (typeof a !== 'number' || typeof b !== 'number') return false;
  if (Number.isNaN(a) || Number.isNaN(b)) return false;
  return Math.abs(a - b) <= tol;
}

function normalizeFormulaForMatch(formula) {
  if (!formula) return '';
  return formula.replace(/^=/, '').replace(/\s+/g, '').toUpperCase();
}

function hasAbsRef(formula, col, row) {
  if (!formula) return false;
  const norm = normalizeFormulaForMatch(formula);
  const c = col.toUpperCase();
  const r = String(row);
  // Teljes abszolút ($D$3) vagy sorra/oszlopra rögzített vegyes (D$3 vagy $D3) – a feladatok $D$3-at kérnek
  return norm.includes(`$${c}$${r}`);
}

function hasAnyRef(formula, col, row) {
  if (!formula) return false;
  const norm = normalizeFormulaForMatch(formula);
  const re = new RegExp(`\\$?${col.toUpperCase()}\\$?${row}(?!\\d)`, 'i');
  return re.test(norm);
}

function stripOuterParens(expr) {
  let s = String(expr || '').trim();
  while (s.startsWith('(') && s.endsWith(')')) {
    let depth = 0;
    let inQuotes = false;
    let wrapsWhole = true;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (ch === '"') inQuotes = !inQuotes;
      else if (!inQuotes) {
        if (ch === '(') depth += 1;
        else if (ch === ')') {
          depth -= 1;
          if (depth === 0 && i < s.length - 1) {
            wrapsWhole = false;
            break;
          }
        }
      }
    }
    if (wrapsWhole && depth === 0) {
      s = s.slice(1, -1).trim();
    } else {
      break;
    }
  }
  return s;
}

function parseFunctionCall(formula) {
  if (!formula) return null;
  const cleaned = stripOuterParens(String(formula).trim().replace(/^=/, '').trim());
  const m = cleaned.match(/^([A-Za-z0-9_.]+)\(([\s\S]*)\)$/);
  if (!m) return null;
  const name = m[1].toUpperCase();
  const openIdx = m[1].length;
  let depth = 0;
  let inQuotes = false;
  for (let i = openIdx; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes) {
      if (ch === '(') depth += 1;
      else if (ch === ')') {
        depth -= 1;
        if (depth === 0 && i < cleaned.length - 1) return null;
      }
    }
  }
  if (depth !== 0) return null;

  const inner = m[2];
  const args = [];
  if (inner.trim().length > 0) {
    let cur = '';
    depth = 0;
    inQuotes = false;
    for (let i = 0; i < inner.length; i++) {
      const ch = inner[i];
      if (ch === '"') inQuotes = !inQuotes;
      else if (!inQuotes && ch === '(') depth += 1;
      else if (!inQuotes && ch === ')') depth -= 1;
      else if (!inQuotes && depth === 0 && (ch === ',' || ch === ';')) {
        args.push(cur.trim());
        cur = '';
        continue;
      }
      cur += ch;
    }
    args.push(cur.trim());
  }
  return { name, args };
}

function matchesCellRef(expr, col, row) {
  const s = stripOuterParens(expr).replace(/\s+/g, '').toUpperCase();
  const re = new RegExp(`^\\$?${col.toUpperCase()}\\$?${row}$`);
  return re.test(s);
}

function matchesRangeArg(arg, expectedRanges) {
  const clean = stripOuterParens(arg).replace(/\s+/g, '').replace(/\$/g, '').toUpperCase();
  if (!/^[A-Z]+\d+:[A-Z]+\d+$/.test(clean)) return false;
  const actual = parseRange(clean);
  return expectedRanges.some((er) => {
    const exp = parseRange(String(er).replace(/\$/g, '').toUpperCase());
    return actual.c1 === exp.c1 && actual.r1 === exp.r1 && actual.c2 === exp.c2 && actual.r2 === exp.r2;
  });
}

function splitTopLevelBinary(expr, opChar) {
  const s = stripOuterParens(expr);
  if (!s) return null;
  let depth = 0;
  let inQuotes = false;
  const positions = [];
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes) {
      if (ch === '(') depth += 1;
      else if (ch === ')') depth -= 1;
      else if (depth === 0 && ch === opChar) {
        positions.push(i);
      }
    }
  }
  if (positions.length !== 1) return null;
  const idx = positions[0];
  const left = s.slice(0, idx).trim();
  const right = s.slice(idx + 1).trim();
  if (!left || !right) return null;
  return { left, right };
}

function calculateGrade(score, maxScore) {
  if (!Number.isFinite(score) || !Number.isFinite(maxScore) || maxScore <= 0) {
    return { percent: 0, grade: 1 };
  }
  const pct = (score / maxScore) * 100;
  const eps = 1e-9;
  let grade = 1;
  if (pct + eps >= 90) grade = 5;
  else if (pct + eps >= 75) grade = 4;
  else if (pct + eps >= 55) grade = 3;
  else if (pct + eps >= 30) grade = 2;
  return {
    percent: Math.round(pct * 10) / 10,
    grade,
  };
}

function buildThresholds(maxScore) {
  const max = Number.isFinite(maxScore) && maxScore > 0 ? maxScore : 0;
  const eps = 1e-9;
  const g5 = Math.ceil(max * 0.9 - eps);
  const g4 = Math.ceil(max * 0.75 - eps);
  const g3 = Math.ceil(max * 0.55 - eps);
  const g2 = Math.ceil(max * 0.3 - eps);
  return [
    { grade: 5, min: g5, max, minPct: 90, maxPct: 100 },
    { grade: 4, min: g4, max: Math.max(g4, g5 - 1), minPct: 75, maxPct: 89 },
    { grade: 3, min: g3, max: Math.max(g3, g4 - 1), minPct: 55, maxPct: 74 },
    { grade: 2, min: g2, max: Math.max(g2, g3 - 1), minPct: 30, maxPct: 54 },
    { grade: 1, min: 0, max: Math.max(0, g2 - 1), minPct: 0, maxPct: 29 },
  ];
}

module.exports = {
  colToNum,
  numToCol,
  parseCellRef,
  parseRange,
  expandRange,
  matchColor,
  getCellFillColor,
  getCellFormula,
  getCellNumericOrTextValue,
  getCellCommentText,
  isExactWebExcelUnsupportedText,
  hasValidWebExcelUnsupportedNote,
  normalizeStr,
  stripAccents,
  formulaToHungarian,
  checkMergeScore,
  isThickStyle,
  isThinStyle,
  isDottedStyle,
  getDiagonalDirection,
  hasDiagonal,
  hasCustomUnit,
  isCurrencyFt,
  isCurrencyUsd,
  isPercentFormat,
  hasTwoDecimals,
  excelDateSerial,
  approxEqual,
  normalizeFormulaForMatch,
  hasAbsRef,
  hasAnyRef,
  stripOuterParens,
  parseFunctionCall,
  matchesCellRef,
  matchesRangeArg,
  splitTopLevelBinary,
  calculateGrade,
  buildThresholds,
};
