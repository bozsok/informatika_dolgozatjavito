const crypto = require('crypto');
const JSZip = require('jszip');
const { XMLParser } = require('fast-xml-parser');

const ARRAY_TAGS = new Set([
  'w:p',
  'w:r',
  'w:t',
  'w:sym',
  'w:drawing',
  'w:tbl',
  'w:tr',
  'w:tc',
  'w:tab',
  'w:lvl',
  'w:abstractNum',
  'w:num',
  'w:style',
  'w:instrText',
  'w:sdt',
]);

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  trimValues: false,
  isArray: (tagName) => ARRAY_TAGS.has(tagName),
});

function twipToPt(val) {
  if (val == null || val === '') return null;
  const n = Number(val);
  return Number.isNaN(n) ? null : Math.round((n / 20) * 10) / 10;
}

function twipToCm(val) {
  if (val == null || val === '') return null;
  const n = Number(val);
  return Number.isNaN(n) ? null : Math.round((n / 566.929) * 100) / 100;
}

function emuToCm(val) {
  if (val == null || val === '') return null;
  const n = Number(val);
  return Number.isNaN(n) ? null : Math.round((n / 360000) * 100) / 100;
}

function halfPtToPt(val) {
  if (val == null || val === '') return null;
  const n = Number(val);
  return Number.isNaN(n) ? null : n / 2;
}

function isBoolOn(prop) {
  if (prop === undefined || prop === null) return false;
  if (typeof prop === 'boolean') return prop;
  if (typeof prop === 'string') return prop !== '0' && prop.toLowerCase() !== 'false';
  if (typeof prop === 'object') {
    const v = prop['@_w:val'];
    if (v === undefined) return true;
    return v !== '0' && String(v).toLowerCase() !== 'false';
  }
  return true;
}

function hexToRgb(hex) {
  if (!hex || typeof hex !== 'string') return null;
  const clean = hex.replace(/^#/, '').trim();
  if (!/^[0-9A-Fa-f]{6}$/.test(clean)) return null;
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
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

function matchHexColor(hex, category) {
  if (!hex || hex === 'auto') return false;
  const rgb = hexToRgb(hex);
  if (!rgb) return false;
  const [r, g, b] = rgb;
  const { h, s, l } = rgbToHsl(r, g, b);

  switch (category) {
    case 'white':
      return l >= 92;
    case 'black':
      return l <= 15;
    case 'gray':
      return s <= 18 && l >= 60 && l <= 96;
    case 'lightgray': {
      const clean = hex.replace(/^#/, '').trim().toUpperCase();
      const allowed = new Set(['F2F2F2', 'D9D9D9', 'BFBFBF', 'E7E6E6', 'D0CECE', 'EEECE1', 'DDD9C3']);
      return allowed.has(clean) || (s <= 10 && l >= 73 && l <= 96);
    }
    case 'red':
      return s >= 30 && l >= 10 && l <= 65 && (h <= 18 || h >= 340);
    case 'darkred':
      // Pontos Word Alapszínek -> Sötétvörös (#C00000)
      return hex.replace(/^#/, '').trim().toUpperCase() === 'C00000';
    case 'orange':
      return s >= 25 && l >= 20 && l <= 92 && h >= 10 && h <= 48;
    case 'green':
      return s >= 15 && l >= 15 && l <= 92 && h >= 65 && h <= 165;
    case 'blue':
      return s >= 18 && l >= 10 && l <= 92 && h >= 185 && h <= 255;
    case 'darkblue':
      // Pontos Word Alapszínek -> Sötétkék (#002060)
      return hex.replace(/^#/, '').trim().toUpperCase() === '002060';
    case 'purple':
      return s >= 20 && l >= 15 && l <= 80 && h >= 255 && h <= 325;
    case 'accent2_orange':
      // Pontos Word Narancs, 2. jelölőszín (#ED7D31)
      return hex.replace(/^#/, '').trim().toUpperCase() === 'ED7D31';
    case 'table_green': {
      // Zöld 6. jelölőszín oszlop + Alapszínek (Világoszöld, Zöld)
      const clean = hex.replace(/^#/, '').trim().toUpperCase();
      return new Set(['70AD47', 'E2EFDA', 'E2EFD9', 'C6E0B4', 'C5E0B4', 'C5E0B3', 'A9D08E', 'A8D08D', '548235', '538135', '375623', '385623', '92D050', '00B050']).has(clean);
    }
    case 'table_orange': {
      // Narancs 2. jelölőszín oszlop + Alapszínek (Narancs)
      const clean = hex.replace(/^#/, '').trim().toUpperCase();
      return new Set(['ED7D31', 'FCE4D6', 'FBE5D6', 'FBE4D5', 'F8CBAD', 'F7CAAC', 'F4B084', 'F4B083', 'C65911', 'C55A11', '833C0C', '833C0B', 'FFC000']).has(clean);
    }
    case 'table_blue': {
      // Kék 1. jelölőszín oszlop + Alapszínek (Világoskék, Kék, Sötétkék)
      const clean = hex.replace(/^#/, '').trim().toUpperCase();
      return new Set(['4472C4', 'D9E1F2', 'D9E2F3', 'B4C6E7', 'B4C6E6', '8EA9DB', '8EAADB', '305496', '2F5496', '203764', '1F3864', '00B0F0', '0070C0', '002060']).has(clean);
    }
    default:
      return false;
  }
}

function extractRunText(run) {
  if (!run) return '';
  const parts = [];
  if (Array.isArray(run['w:t'])) {
    for (const t of run['w:t']) {
      if (typeof t === 'object' && t !== null) parts.push(t['#text'] ?? '');
      else if (t != null) parts.push(String(t));
    }
  }
  return parts.join('');
}

function findFlip(obj) {
  if (!obj || typeof obj !== 'object') return false;
  if (
    obj['@_flipV'] === '1' || obj['@_flipV'] === 1 || obj['@_flipV'] === true ||
    obj['@_flipH'] === '1' || obj['@_flipH'] === 1 || obj['@_flipH'] === true
  ) return true;
  for (const val of Object.values(obj)) {
    if (typeof val === 'object' && val !== null && findFlip(val)) return true;
  }
  return false;
}

function findSrcRect(obj) {
  if (!obj || typeof obj !== 'object') return null;
  if (obj['a:srcRect'] && typeof obj['a:srcRect'] === 'object') {
    const sr = obj['a:srcRect'];
    return {
      t: Number(sr['@_t'] || 0),
      b: Number(sr['@_b'] || 0),
      l: Number(sr['@_l'] || 0),
      r: Number(sr['@_r'] || 0),
    };
  }
  for (const val of Object.values(obj)) {
    if (typeof val === 'object' && val !== null) {
      const found = findSrcRect(val);
      if (found) return found;
    }
  }
  return null;
}

function extractDrawingInfo(drawing) {
  if (!drawing || typeof drawing !== 'object') return null;
  const anchor = drawing['wp:anchor'];
  const inline = drawing['wp:inline'];
  const container = anchor || inline;
  if (!container) return null;

  const extent = container['wp:extent'] || {};
  const widthCm = emuToCm(extent['@_cx']);
  const heightCm = emuToCm(extent['@_cy']);

  let wrap = inline ? 'inline' : 'other';
  if (anchor) {
    if (anchor['wp:wrapSquare'] !== undefined) wrap = 'square';
    else if (anchor['wp:wrapTight'] !== undefined) wrap = 'tight';
    else if (anchor['wp:wrapThrough'] !== undefined) wrap = 'through';
    else if (anchor['wp:wrapTopAndBottom'] !== undefined) wrap = 'topAndBottom';
    else if (anchor['wp:wrapNone'] !== undefined) {
      wrap = anchor['@_behindDoc'] === '1' ? 'behind' : 'inFront';
    }
  }

  const posH = anchor ? anchor['wp:positionH'] : null;
  const posV = anchor ? anchor['wp:positionV'] : null;
  const alignH = posH?.['wp:align'] || null;
  const relH = posH?.['@_relativeFrom'] || null;
  const offsetHCm = posH?.['wp:posOffset'] != null ? emuToCm(posH['wp:posOffset']) : null;
  const alignV = posV?.['wp:align'] || null;
  const relV = posV?.['@_relativeFrom'] || null;
  const offsetVCm = posV?.['wp:posOffset'] != null ? emuToCm(posV['wp:posOffset']) : null;

  const flipV = findFlip(container);
  const srcRect = findSrcRect(container);
  const descr = container['wp:docPr']?.['@_descr'] || container['wp:docPr']?.['@_name'] || '';

  return {
    isAnchor: Boolean(anchor),
    isInline: Boolean(inline),
    widthCm,
    heightCm,
    wrap,
    alignH,
    relH,
    offsetHCm,
    alignV,
    relV,
    offsetVCm,
    flipV,
    cropTop: srcRect ? srcRect.t : 0,
    cropBottom: srcRect ? srcRect.b : 0,
    descr,
  };
}

function parseParagraph(pNode, defaults) {
  const pPr = pNode['w:pPr'] || {};
  const ind = pPr['w:ind'] || {};
  const sp = pPr['w:spacing'] || {};
  const pRPr = pPr['w:rPr'] || {};
  const pBdr = pPr['w:pBdr'] || null;

  const runs = [];
  const symbols = [];
  const drawings = [];
  let hasTabChar = false;
  let tabCharCount = 0;

  for (const r of pNode['w:r'] || []) {
    const rPr = r['w:rPr'] || {};
    const text = extractRunText(r);
    const fonts = rPr['w:rFonts'] || pRPr['w:rFonts'] || {};
    const font = fonts['@_w:ascii'] || fonts['@_w:hAnsi'] || fonts['@_w:cs'] || defaults.font;
    const sizePt = halfPtToPt(rPr['w:sz']?.['@_w:val'] ?? pRPr['w:sz']?.['@_w:val']) ?? defaults.sizePt;
    const bold = isBoolOn(rPr['w:b']);
    const italic = isBoolOn(rPr['w:i']);
    const underlineVal = rPr['w:u']?.['@_w:val'];
    const underline = Boolean(underlineVal && underlineVal !== 'none');
    const smallCaps = isBoolOn(rPr['w:smallCaps']);
    const color = rPr['w:color']?.['@_w:val'] || pRPr['w:color']?.['@_w:val'] || null;

    if (r['w:tab'] !== undefined) {
      hasTabChar = true;
      tabCharCount += Array.isArray(r['w:tab']) ? r['w:tab'].length : 1;
    }

    if (text) {
      runs.push({ text, font, sizePt, bold, italic, underline, smallCaps, color });
    }

    if (Array.isArray(r['w:sym'])) {
      for (const s of r['w:sym']) {
        symbols.push({
          font: s['@_w:font'] || font,
          char: s['@_w:char'] || '',
          sizePt,
          color,
        });
      }
    }

    if (Array.isArray(r['w:drawing'])) {
      for (const d of r['w:drawing']) {
        const info = extractDrawingInfo(d);
        if (info) drawings.push(info);
      }
    }
  }

  const tabs = [];
  const tabList = pPr['w:tabs']?.['w:tab'] || [];
  for (const tb of tabList) {
    tabs.push({
      val: tb['@_w:val'] || '',
      leader: tb['@_w:leader'] || 'none',
      posCm: twipToCm(tb['@_w:pos']),
    });
  }

  let borderInfo = null;
  if (pBdr) {
    const sides = ['top', 'bottom', 'left', 'right'];
    const activeSides = sides.filter((s) => pBdr[`w:${s}`] && pBdr[`w:${s}`]['@_w:val'] !== 'none' && pBdr[`w:${s}`]['@_w:val'] !== 'nil');
    const spaces = activeSides.map((s) => Number(pBdr[`w:${s}`]['@_w:space'] || 0));
    borderInfo = {
      sidesCount: activeSides.length,
      spaces,
    };
  }

  const fullText = runs.map((r) => r.text).join('');
  const jc = pPr['w:jc']?.['@_w:val'] || 'left';
  const spaceBeforePt = twipToPt(sp['@_w:before']);
  const spaceAfterPt = twipToPt(sp['@_w:after']);
  const lineSpacing = sp['@_w:line'] != null ? Number(sp['@_w:line']) : null;
  const lineRule = sp['@_w:lineRule'] || null;

  const leftCm = twipToCm(ind['@_w:left']) ?? 0;
  const rightCm = twipToCm(ind['@_w:right']) ?? 0;
  const firstLineCm = twipToCm(ind['@_w:firstLine']) ?? 0;

  const shdFill = pPr['w:shd']?.['@_w:fill'] || null;
  const numId = pPr['w:numPr']?.['w:numId']?.['@_w:val'] || null;
  const ilvl = pPr['w:numPr']?.['w:ilvl']?.['@_w:val'] || '0';
  const styleId = pPr['w:pStyle']?.['@_w:val'] || null;

  return {
    text: fullText,
    trimmedText: fullText.trim(),
    runs,
    symbols,
    drawings,
    tabs,
    hasTabChar,
    tabCharCount,
    borderInfo,
    jc,
    spaceBeforePt,
    spaceAfterPt,
    lineSpacing,
    lineRule,
    leftCm,
    rightCm,
    firstLineCm,
    shdFill,
    numId,
    ilvl,
    styleId,
  };
}

function parseTable(tblNode, defaults) {
  const rows = [];
  for (const tr of tblNode['w:tr'] || []) {
    const cells = [];
    for (const tc of tr['w:tc'] || []) {
      const tcPr = tc['w:tcPr'] || {};
      const gridSpan = Number(tcPr['w:gridSpan']?.['@_w:val'] || 1);
      const vMerge = tcPr['w:vMerge'] !== undefined ? (tcPr['w:vMerge']?.['@_w:val'] || 'continue') : null;
      const textDirection = tcPr['w:textDirection']?.['@_w:val'] || null;
      const shdFill = tcPr['w:shd']?.['@_w:fill'] || null;
      const tcBorders = tcPr['w:tcBorders'] || {};
      const borders = {
        top: tcBorders['w:top']?.['@_w:val'] || null,
        bottom: tcBorders['w:bottom']?.['@_w:val'] || null,
        left: tcBorders['w:left']?.['@_w:val'] || null,
        right: tcBorders['w:right']?.['@_w:val'] || null,
      };
      const paragraphs = (tc['w:p'] || []).map((p, idx) => ({ index: idx, ...parseParagraph(p, defaults) }));
      const text = paragraphs.map((p) => p.trimmedText).filter(Boolean).join('\n');
      cells.push({
        gridSpan,
        vMerge,
        textDirection,
        shdFill,
        borders,
        paragraphs,
        text,
      });
    }
    const logicalCols = cells.reduce((s, c) => s + c.gridSpan, 0);
    rows.push({ cells, logicalCols });
  }
  const maxCols = rows.reduce((m, r) => Math.max(m, r.logicalCols), 0);
  return { rowCount: rows.length, colCount: maxCols, rows };
}

/**
 * .docx fájl teljes elemzése (document.xml, styles.xml, numbering.xml, settings.xml, header/footer).
 */
async function parseDocx(buffer) {
  const zip = await JSZip.loadAsync(buffer);
  const docFile = zip.file('word/document.xml');
  if (!docFile) throw new Error('Érvénytelen Word (.docx) fájl: hiányzik a word/document.xml.');

  const docXml = await docFile.async('string');
  const docParsed = xmlParser.parse(docXml);
  const body = docParsed['w:document']?.['w:body'];
  if (!body) throw new Error('A Word dokumentum törzse üres.');

  // Alapértelmezett stílusok és Címsor stílusok (styles.xml)
  const defaults = { font: 'Calibri', sizePt: 11, spaceAfterPt: 8 };
  const stylesById = {};
  const stylesFile = zip.file('word/styles.xml');
  if (stylesFile) {
    try {
      const stXml = await stylesFile.async('string');
      const stParsed = xmlParser.parse(stXml);
      const docDef = stParsed['w:styles']?.['w:docDefaults'];
      const rPrDef = docDef?.['w:rPrDefault']?.['w:rPr'];
      const pPrDef = docDef?.['w:pPrDefault']?.['w:pPr'];
      if (rPrDef?.['w:rFonts']?.['@_w:ascii']) defaults.font = rPrDef['w:rFonts']['@_w:ascii'];
      if (rPrDef?.['w:sz']?.['@_w:val']) defaults.sizePt = halfPtToPt(rPrDef['w:sz']['@_w:val']);
      if (pPrDef?.['w:spacing']?.['@_w:after']) defaults.spaceAfterPt = twipToPt(pPrDef['w:spacing']['@_w:after']);

      for (const st of stParsed['w:styles']?.['w:style'] || []) {
        const id = st['@_w:styleId'];
        const name = st['w:name']?.['@_w:val'] || '';
        const pPr = st['w:pPr'] || {};
        const rPr = st['w:rPr'] || {};
        const sp = pPr['w:spacing'] || {};
        const fonts = rPr['w:rFonts'] || {};
        stylesById[id] = {
          id,
          name,
          font: fonts['@_w:ascii'] || fonts['@_w:hAnsi'] || null,
          sizePt: halfPtToPt(rPr['w:sz']?.['@_w:val']),
          bold: isBoolOn(rPr['w:b']),
          smallCaps: isBoolOn(rPr['w:smallCaps']),
          color: rPr['w:color']?.['@_w:val'] || null,
          pageBreakBefore: pPr['w:pageBreakBefore'] !== undefined && isBoolOn(pPr['w:pageBreakBefore']),
          spaceBeforePt: twipToPt(sp['@_w:before']),
          spaceAfterPt: twipToPt(sp['@_w:after']),
        };
      }
    } catch {
      // ignore
    }
  }

  // settings.xml (automatikus elválasztás, eltérő páros/páratlan fejléc)
  let autoHyphenation = false;
  let evenAndOddHeaders = false;
  const settingsFile = zip.file('word/settings.xml');
  if (settingsFile) {
    try {
      const setXml = await settingsFile.async('string');
      autoHyphenation = /<w:autoHyphenation(?:\s|\/|>)/.test(setXml) && !/<w:autoHyphenation[^>]*w:val="0"/.test(setXml);
      evenAndOddHeaders = /<w:evenAndOddHeaders(?:\s|\/|>)/.test(setXml);
    } catch {
      // ignore
    }
  }

  // Felsorolás / számozás (numbering.xml)
  const numberingMap = {};
  const numFile = zip.file('word/numbering.xml');
  if (numFile) {
    try {
      const numXml = await numFile.async('string');
      const numParsed = xmlParser.parse(numXml);
      const numRoot = numParsed['w:numbering'] || {};
      const abstractById = {};
      for (const ab of numRoot['w:abstractNum'] || []) {
        const abId = ab['@_w:abstractNumId'];
        const lvls = ab['w:lvl'] || [];
        const lvl0 = lvls[0] || {};
        abstractById[abId] = {
          numFmt: lvl0['w:numFmt']?.['@_w:val'] || null,
          lvlText: lvl0['w:lvlText']?.['@_w:val'] || '',
          font: lvl0['w:rPr']?.['w:rFonts']?.['@_w:ascii'] || null,
          color: lvl0['w:rPr']?.['w:color']?.['@_w:val'] || null,
        };
      }
      for (const num of numRoot['w:num'] || []) {
        const id = num['@_w:numId'];
        const abId = num['w:abstractNumId']?.['@_w:val'];
        if (id && abstractById[abId]) {
          numberingMap[id] = abstractById[abId];
        }
      }
    } catch {
      // ignore
    }
  }

  // Fejlécek és láblécek beolvasása
  const headers = [];
  const footers = [];
  for (const fname of Object.keys(zip.files)) {
    if (/^word\/header\d*\.xml$/i.test(fname)) {
      const hXml = await zip.file(fname).async('string');
      const hParsed = xmlParser.parse(hXml);
      const ps = (hParsed['w:hdr']?.['w:p'] || []).map((p, idx) => ({ index: idx, ...parseParagraph(p, defaults) }));
      headers.push({ file: fname, text: ps.map((p) => p.trimmedText).join(' ').trim(), paragraphs: ps, rawXml: hXml });
    } else if (/^word\/footer\d*\.xml$/i.test(fname)) {
      const fXml = await zip.file(fname).async('string');
      const fParsed = xmlParser.parse(fXml);
      const ps = (fParsed['w:ftr']?.['w:p'] || []).map((p, idx) => ({ index: idx, ...parseParagraph(p, defaults) }));
      footers.push({ file: fname, text: ps.map((p) => p.trimmedText).join(' ').trim(), paragraphs: ps, rawXml: fXml });
    }
  }

  // Oldalbeállítás (tájolás, eltérő első oldal)
  const sectPr = body['w:sectPr'] || {};
  const pgSz = sectPr['w:pgSz'] || {};
  const orientation = pgSz['@_w:orient'] === 'landscape' ? 'landscape' : 'portrait';
  const titlePg = sectPr['w:titlePg'] !== undefined;

  const paragraphs = (body['w:p'] || []).map((p, index) => ({
    index,
    ...parseParagraph(p, defaults),
  }));

  const tables = (body['w:tbl'] || []).map((tbl, index) => ({
    index,
    ...parseTable(tbl, defaults),
  }));

  const allDrawings = [];
  for (const p of paragraphs) {
    for (const d of p.drawings) {
      allDrawings.push({ ...d, paragraphIndex: p.index, paragraphJc: p.jc, paragraphFirstLineCm: p.firstLineCm, paragraphLeftCm: p.leftCm });
    }
  }

  // Médiafájlok SHA-1 ujjlenyomatai (helyes kép azonosításához)
  const mediaHashes = [];
  for (const fname of Object.keys(zip.files)) {
    if (/^word\/media\//i.test(fname) && !zip.files[fname].dir) {
      const mb = await zip.file(fname).async('nodebuffer');
      mediaHashes.push(crypto.createHash('sha1').update(mb).digest('hex').slice(0, 12));
    }
  }

  // Szövegdobozok (pl. képaláírások <w:txbxContent>) kinyerése
  const textboxes = [];
  for (const m of docXml.matchAll(/<w:txbxContent>([\s\S]*?)<\/w:txbxContent>/g)) {
    const inner = m[1];
    const jcMatch = inner.match(/<w:jc[^>]*w:val="([^"]+)"/);
    const jc = jcMatch ? jcMatch[1] : 'left';
    const text = [...inner.matchAll(/<w:t[^>]*>([\s\S]*?)<\/w:t>/g)].map((t) => t[1]).join('').trim();
    if (text) textboxes.push({ text, jc });
  }

  // Lábléc típusok (even / default) és igazításuk a sectPr + rels alapján
  const footerMeta = {};
  const relsFile = zip.file('word/_rels/document.xml.rels');
  if (relsFile) {
    try {
      const relsXml = await relsFile.async('string');
      const relMap = {};
      for (const m of relsXml.matchAll(/Id="([^"]+)"[^>]*Target="([^"]+)"/g)) {
        relMap[m[1]] = m[2];
      }
      for (const m of docXml.matchAll(/<w:footerReference[^>]*w:type="([^"]+)"[^>]*r:id="([^"]+)"/g)) {
        const type = m[1]; // even, default, first
        const target = relMap[m[2]];
        if (target) {
          const fObj = footers.find((f) => f.file.endsWith(target));
          if (fObj) {
            const jcs = [...fObj.rawXml.matchAll(/<w:jc[^>]*w:val="([^"]+)"/g)].map((x) => x[1]);
            footerMeta[type] = {
              hasPage: /\bPAGE\b/i.test(fObj.rawXml),
              jc: jcs[0] || 'left',
            };
          }
        }
      }
    } catch {
      // ignore
    }
  }

  // Automatikus tartalomjegyzék (TOC) és Nap alakzat (sun) nyers XML-ből
  const hasToc = /\bTOC\b/i.test(docXml) || /docPartGallery[^>]*Table of Contents/i.test(docXml);
  const hasSunShape = /prst="sun"/i.test(docXml) || /wps:wsp/i.test(docXml);

  return {
    defaults,
    stylesById,
    orientation,
    titlePg,
    autoHyphenation,
    evenAndOddHeaders,
    headers,
    footers,
    footerMeta,
    paragraphs,
    textboxes,
    tables,
    allDrawings,
    mediaHashes,
    numberingMap,
    hasToc,
    hasSunShape,
    rawDocXml: docXml,
  };
}

function getRunsCoveringSubstring(paragraph, substring) {
  if (!paragraph || !substring) return [];
  const normSub = substring.toLowerCase().replace(/\s+/g, '');
  const fullCompact = paragraph.runs.map((r) => r.text).join('').toLowerCase().replace(/\s+/g, '');
  const startIdx = fullCompact.indexOf(normSub);
  if (startIdx < 0) return [];
  const endIdx = startIdx + normSub.length;

  const matched = [];
  let pos = 0;
  for (const r of paragraph.runs) {
    const compact = r.text.toLowerCase().replace(/\s+/g, '');
    const rStart = pos;
    const rEnd = pos + compact.length;
    pos = rEnd;
    if (compact.length > 0 && rEnd > startIdx && rStart < endIdx) {
      matched.push(r);
    }
  }
  return matched;
}

module.exports = {
  parseDocx,
  matchHexColor,
  getRunsCoveringSubstring,
};
