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

function findBlipEmbedId(obj) {
  if (!obj || typeof obj !== 'object') return null;
  if (obj['a:blip'] && typeof obj['a:blip'] === 'object') {
    const b = obj['a:blip'];
    return b['@_r:embed'] || b['@_r:link'] || null;
  }
  for (const val of Object.values(obj)) {
    if (typeof val === 'object' && val !== null) {
      const found = findBlipEmbedId(val);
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
  const embedId = findBlipEmbedId(container);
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
    embedId,
    descr,
  };
}

function resolveInheritedStyle(styleId, stylesById) {
  if (!stylesById) return null;
  const startId = styleId || (stylesById.Normal ? 'Normal' : null);
  if (!startId || !stylesById[startId]) return null;
  const chain = [];
  const visited = new Set();
  let curId = startId;
  while (curId && stylesById[curId] && !visited.has(curId)) {
    visited.add(curId);
    chain.push(stylesById[curId]);
    curId = stylesById[curId].basedOn;
  }
  const merged = {};
  for (let i = chain.length - 1; i >= 0; i--) {
    const st = chain[i];
    if (st.font != null) merged.font = st.font;
    if (st.sizePt != null) merged.sizePt = st.sizePt;
    if (st.bold !== undefined) merged.bold = st.bold;
    if (st.italic !== undefined) merged.italic = st.italic;
    if (st.smallCaps !== undefined) merged.smallCaps = st.smallCaps;
    if (st.color != null) merged.color = st.color;
    if (st.jc != null) merged.jc = st.jc;
    if (st.spaceBeforePt != null) merged.spaceBeforePt = st.spaceBeforePt;
    if (st.spaceAfterPt != null) merged.spaceAfterPt = st.spaceAfterPt;
    if (st.leftCm != null) merged.leftCm = st.leftCm;
    if (st.rightCm != null) merged.rightCm = st.rightCm;
    if (st.firstLineCm != null) merged.firstLineCm = st.firstLineCm;
  }
  return merged;
}

function parseParagraph(pNode, defaults, stylesById = null) {
  const pPr = pNode['w:pPr'] || {};
  const ind = pPr['w:ind'] || {};
  const sp = pPr['w:spacing'] || {};
  const pRPr = pPr['w:rPr'] || {};
  const pBdr = pPr['w:pBdr'] || null;
  const styleId = pPr['w:pStyle']?.['@_w:val'] || null;
  const inherited = resolveInheritedStyle(styleId, stylesById) || {};

  const runs = [];
  const symbols = [];
  const drawings = [];
  let hasTabChar = false;
  let tabCharCount = 0;

  for (const r of pNode['w:r'] || []) {
    const rPr = r['w:rPr'] || {};
    const text = extractRunText(r);
    const fonts = rPr['w:rFonts'] || pRPr['w:rFonts'] || {};
    const font = fonts['@_w:ascii'] || fonts['@_w:hAnsi'] || fonts['@_w:cs'] || inherited.font || defaults.font;
    const sizePt = halfPtToPt(rPr['w:sz']?.['@_w:val'] ?? pRPr['w:sz']?.['@_w:val']) ?? inherited.sizePt ?? defaults.sizePt;
    const bold = rPr['w:b'] !== undefined ? isBoolOn(rPr['w:b']) : Boolean(inherited.bold);
    const italic = rPr['w:i'] !== undefined ? isBoolOn(rPr['w:i']) : Boolean(inherited.italic);
    const underlineVal = rPr['w:u']?.['@_w:val'];
    const underline = Boolean(underlineVal && underlineVal !== 'none');
    const smallCaps = rPr['w:smallCaps'] !== undefined ? isBoolOn(rPr['w:smallCaps']) : Boolean(inherited.smallCaps);
    const color = rPr['w:color']?.['@_w:val'] || pRPr['w:color']?.['@_w:val'] || inherited.color || null;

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
  const jc = pPr['w:jc']?.['@_w:val'] || inherited.jc || 'left';
  const spaceBeforePt = sp['@_w:before'] !== undefined ? twipToPt(sp['@_w:before']) : (inherited.spaceBeforePt ?? null);
  const spaceAfterPt = sp['@_w:after'] !== undefined ? twipToPt(sp['@_w:after']) : (inherited.spaceAfterPt ?? null);
  const lineSpacing = sp['@_w:line'] != null ? Number(sp['@_w:line']) : null;
  const lineRule = sp['@_w:lineRule'] || null;

  const leftCm = ind['@_w:left'] !== undefined ? (twipToCm(ind['@_w:left']) ?? 0) : (inherited.leftCm ?? 0);
  const rightCm = ind['@_w:right'] !== undefined ? (twipToCm(ind['@_w:right']) ?? 0) : (inherited.rightCm ?? 0);
  const firstLineCm = ind['@_w:firstLine'] !== undefined ? (twipToCm(ind['@_w:firstLine']) ?? 0) : (inherited.firstLineCm ?? 0);

  const shdFill = pPr['w:shd']?.['@_w:fill'] || null;
  const numId = pPr['w:numPr']?.['w:numId']?.['@_w:val'] || null;
  const ilvl = pPr['w:numPr']?.['w:ilvl']?.['@_w:val'] || '0';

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

function parseTable(tblNode, defaults, stylesById = null) {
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
      const paragraphs = (tc['w:p'] || []).map((p, idx) => ({ index: idx, ...parseParagraph(p, defaults, stylesById) }));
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
        const basedOn = st['w:basedOn']?.['@_w:val'] || null;
        const pPr = st['w:pPr'] || {};
        const rPr = st['w:rPr'] || {};
        const sp = pPr['w:spacing'] || {};
        const ind = pPr['w:ind'] || {};
        const fonts = rPr['w:rFonts'] || {};
        stylesById[id] = {
          id,
          name,
          basedOn,
          font: fonts['@_w:ascii'] || fonts['@_w:hAnsi'] || null,
          sizePt: halfPtToPt(rPr['w:sz']?.['@_w:val']),
          bold: rPr['w:b'] !== undefined ? isBoolOn(rPr['w:b']) : undefined,
          italic: rPr['w:i'] !== undefined ? isBoolOn(rPr['w:i']) : undefined,
          smallCaps: rPr['w:smallCaps'] !== undefined ? isBoolOn(rPr['w:smallCaps']) : undefined,
          color: rPr['w:color']?.['@_w:val'] || null,
          jc: pPr['w:jc']?.['@_w:val'] || null,
          pageBreakBefore: pPr['w:pageBreakBefore'] !== undefined && isBoolOn(pPr['w:pageBreakBefore']),
          spaceBeforePt: twipToPt(sp['@_w:before']),
          spaceAfterPt: twipToPt(sp['@_w:after']),
          leftCm: twipToCm(ind['@_w:left']),
          rightCm: twipToCm(ind['@_w:right']),
          firstLineCm: twipToCm(ind['@_w:firstLine']),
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
    ...parseParagraph(p, defaults, stylesById),
  }));

  const tables = (body['w:tbl'] || []).map((tbl, index) => ({
    index,
    ...parseTable(tbl, defaults, stylesById),
  }));

  // Kapcsolatok (document.xml.rels) beolvasása képekhez és láblécekhez
  const relMap = {};
  const relsFile = zip.file('word/_rels/document.xml.rels');
  if (relsFile) {
    try {
      const relsXml = await relsFile.async('string');
      for (const m of relsXml.matchAll(/Id="([^"]+)"[^>]*Target="([^"]+)"/g)) {
        relMap[m[1]] = m[2];
      }
    } catch {
      // ignore
    }
  }

  // Médiafájlok SHA-1 ujjlenyomatai (útvonalhoz kötve és listaként is)
  const mediaHashes = [];
  const mediaHashByPath = {};
  for (const fname of Object.keys(zip.files)) {
    if (/^word\/media\//i.test(fname) && !zip.files[fname].dir) {
      const mb = await zip.file(fname).async('nodebuffer');
      const sha = crypto.createHash('sha1').update(mb).digest('hex').slice(0, 12);
      mediaHashes.push(sha);
      mediaHashByPath[fname.toLowerCase()] = sha;
    }
  }

  const allDrawings = [];
  for (const p of paragraphs) {
    for (const d of p.drawings) {
      let mediaHash = null;
      if (d.embedId && relMap[d.embedId]) {
        const rawTarget = relMap[d.embedId].replace(/\\/g, '/');
        const normalized = rawTarget.startsWith('/')
          ? rawTarget.slice(1)
          : `word/${rawTarget.replace(/^\.?\//, '')}`;
        mediaHash = mediaHashByPath[normalized.toLowerCase()] || null;
      }
      allDrawings.push({ ...d, mediaHash, paragraphIndex: p.index, paragraphJc: p.jc, paragraphFirstLineCm: p.firstLineCm, paragraphLeftCm: p.leftCm });
    }
  }

  // Szövegdobozok (pl. képaláírások <w:txbxContent>) kinyerése mc:Fallback duplikáció nélkül,
  // és a legközelebbi kép (allDrawings index) hozzárendelése dokumentumpizíció alapján
  const cleanDocXml = docXml.replace(/<mc:Fallback>[\s\S]*?<\/mc:Fallback>/g, '');
  const imgPositions = [...cleanDocXml.matchAll(/<a:blip\b[^>]*r:embed="(rId\d+)"/gi)].map((m) => m.index);
  const textboxes = [];
  for (const m of cleanDocXml.matchAll(/<w:txbxContent>([\s\S]*?)<\/w:txbxContent>/g)) {
    const inner = m[1];
    const jcMatch = inner.match(/<w:jc[^>]*w:val="([^"]+)"/);
    const jc = jcMatch ? jcMatch[1] : 'left';
    const text = [...inner.matchAll(/<w:t[^>]*>([\s\S]*?)<\/w:t>/g)].map((t) => t[1]).join('').trim();
    if (!text) continue;
    let nearestImageIndex = null;
    if (imgPositions.length > 0) {
      let bestDist = Infinity;
      imgPositions.forEach((imgPos, idx) => {
        const dist = Math.abs(m.index - imgPos);
        if (dist < bestDist) {
          bestDist = dist;
          nearestImageIndex = idx;
        }
      });
    }
    textboxes.push({ text, jc, nearestImageIndex });
  }

  // Lábléc típusok (even / default / first) és valódi PAGE mező + igazításuk a sectPr + rels alapján
  const hasRealPageField = (xml) => /<w:instrText[^>]*>[^<]*\bPAGE\b/i.test(xml) || /<w:fldSimple[^>]*w:instr="[^"]*\bPAGE\b/i.test(xml);
  const footerMeta = {};
  const headerMeta = {};
  if (Object.keys(relMap).length > 0) {
    try {
      for (const m of docXml.matchAll(/<w:footerReference[^>]*w:type="([^"]+)"[^>]*r:id="([^"]+)"/g)) {
        const type = m[1]; // even, default, first
        const target = relMap[m[2]];
        if (target) {
          const fObj = footers.find((f) => f.file.endsWith(target));
          if (fObj) {
            const jcs = [...fObj.rawXml.matchAll(/<w:jc[^>]*w:val="([^"]+)"/g)].map((x) => x[1]);
            footerMeta[type] = {
              hasPage: hasRealPageField(fObj.rawXml),
              jc: jcs[0] || 'left',
              text: fObj.text || '',
            };
          }
        }
      }
      for (const m of docXml.matchAll(/<w:headerReference[^>]*w:type="([^"]+)"[^>]*r:id="([^"]+)"/g)) {
        const type = m[1];
        const target = relMap[m[2]];
        if (target) {
          const hObj = headers.find((h) => h.file.endsWith(target));
          if (hObj) {
            headerMeta[type] = { text: hObj.text || '' };
          }
        }
      }
    } catch {
      // ignore
    }
  }

  // W-07: Valódi programmal generált tartalomjegyzék-mező (nem pusztán a "TOC" szó a szövegben)
  const hasToc = /<w:instrText[^>]*>[^<]*\bTOC\b/i.test(docXml)
    || /<w:fldSimple[^>]*w:instr="[^"]*\bTOC\b/i.test(docXml)
    || /docPartGallery[^>]*w:val="Table of Contents"/i.test(docXml);

  // W-07: Alakzatok (<wps:wsp>) strukturált kinyerése saját <wps:spPr> blokkjukkal (mc:Fallback nélkül)
  const shapes = [];
  for (const m of cleanDocXml.matchAll(/<wps:wsp\b[^>]*>([\s\S]*?)<\/wps:wsp>/gi)) {
    const wspInner = m[1];
    const spPrMatch = wspInner.match(/<wps:spPr\b[^>]*>([\s\S]*?)<\/wps:spPr>/i);
    const spPrXml = spPrMatch ? spPrMatch[1] : '';
    const prstMatch = spPrXml.match(/<a:prstGeom\b[^>]*\bprst="([^"]+)"/i);
    const prst = prstMatch ? prstMatch[1].toLowerCase() : null;
    if (!prst) continue;
    const lnMatch = spPrXml.match(/<a:ln\b[^>]*>([\s\S]*?)<\/a:ln>/i);
    const lnXml = lnMatch ? lnMatch[1] : '';
    const spPrWithoutLn = spPrXml.replace(/<a:ln\b[^>]*>[\s\S]*?<\/a:ln>/gi, '');
    const fillMatch = spPrWithoutLn.match(/<a:solidFill\b[^>]*>([\s\S]*?)<\/a:solidFill>/i);
    const fillXml = fillMatch ? fillMatch[1] : '';
    const effMatch = spPrXml.match(/<a:effectLst\b[^>]*>([\s\S]*?)<\/a:effectLst>/i);
    const effXml = effMatch ? effMatch[1] : '';
    shapes.push({ prst, fillXml, lnXml, effXml });
  }
  const hasSunShape = shapes.some((s) => s.prst === 'sun');

  return {
    defaults,
    stylesById,
    orientation,
    titlePg,
    autoHyphenation,
    evenAndOddHeaders,
    headers,
    footers,
    headerMeta,
    footerMeta,
    paragraphs,
    textboxes,
    tables,
    allDrawings,
    shapes,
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
