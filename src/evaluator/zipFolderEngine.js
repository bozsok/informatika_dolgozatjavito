const crypto = require('crypto');
const zlib = require('zlib');
const JSZip = require('jszip');
const h = require('./helpers');

function decodeTextBuffer(buf) {
  if (!buf || buf.length === 0) return '';
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return buf.slice(2).toString('utf16le');
  }
  // 5-Z07: UTF-16 BE BOM támogatása (bájtpárok cseréje UTF-16 LE-re)
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    const body = Buffer.from(buf.slice(2));
    for (let i = 0; i + 1 < body.length; i += 2) {
      const tmp = body[i];
      body[i] = body[i + 1];
      body[i + 1] = tmp;
    }
    return body.toString('utf16le');
  }
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return buf.slice(3).toString('utf8');
  }
  const utf8 = buf.toString('utf8');
  if (!utf8.includes('\uFFFD')) return utf8;
  try {
    return new TextDecoder('windows-1250').decode(buf);
  } catch {
    return utf8;
  }
}

// Szabványos IBM CP852 (magyar Windows Intéző OEM ZIP) 0x80–0xFF kódtábla
const CP852_HIGH = [
  '\u00C7','\u00FC','\u00E9','\u00E2','\u00E4','\u016F','\u0107','\u00E7','\u0142','\u00EB','\u0150','\u0151','\u00EE','\u0179','\u00C4','\u0106',
  '\u00C9','\u0139','\u013A','\u00F4','\u00F6','\u013D','\u013E','\u015A','\u015B','\u00D6','\u00DC','\u0164','\u0165','\u0141','\u00D7','\u010D',
  '\u00E1','\u00ED','\u00F3','\u00FA','\u0104','\u0105','\u017D','\u017E','\u0118','\u0119','\u00AC','\u017A','\u010C','\u015F','\u00AB','\u00BB',
  '\u2591','\u2592','\u2593','\u2502','\u2524','\u00C1','\u00C2','\u011A','\u015E','\u2563','\u2551','\u2557','\u255D','\u017B','\u017C','\u2510',
  '\u2514','\u2534','\u252C','\u251C','\u2500','\u253C','\u0102','\u0103','\u255A','\u2554','\u2569','\u2566','\u2560','\u2550','\u256C','\u00A4',
  '\u0111','\u0110','\u010E','\u00CB','\u010F','\u0147','\u00CD','\u00CE','\u011B','\u2518','\u250C','\u2588','\u2584','\u0162','\u016E','\u2580',
  '\u00D3','\u00DF','\u00D4','\u0143','\u0144','\u0148','\u0160','\u0161','\u0154','\u00DA','\u0155','\u0170','\u00FD','\u00DD','\u0163','\u00B4',
  '\u00AD','\u02DD','\u02DB','\u02C7','\u02D8','\u00A7','\u00F7','\u00B8','\u00B0','\u00A8','\u02D9','\u0171','\u0158','\u0159','\u25A0','\u00A0',
];

function decodeZipFileName(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes || []);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(u8).normalize('NFC');
  } catch {
    let out = '';
    for (let i = 0; i < u8.length; i++) {
      const b = u8[i];
      out += b < 0x80 ? String.fromCharCode(b) : CP852_HIGH[b - 0x80];
    }
    return out.normalize('NFC');
  }
}

function normalizeRelPath(p) {
  return String(p || '')
    .normalize('NFC')
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '')
    .replace(/\/+/g, '/');
}

/**
 * .zip archívum beolvasása és opcionális közös gyökérmappa (pl. "Kovács Anna/") lehántása,
 * ha a gyökérben nem közvetlenül az "Informatika" mappa áll.
 */
async function parseZipSubmission(buffer, anchorDir = 'Informatika') {
  const zip = await JSZip.loadAsync(buffer, { decodeFileName: decodeZipFileName });
  const rawDirs = new Set();
  const rawFiles = new Map(); // normalizedPath -> { path, buf, sha1, size }
  const parseWarnings = [];

  // Determinisztikus sorrend: localeCompare + pontos nyers kódpont-összehasonlítás (NFC/NFD duplikátumoknál is sorrendfüggetlen!)
  const sortedEntries = Object.entries(zip.files).sort((a, b) => {
    const cmp = a[0].localeCompare(b[0], 'hu');
    if (cmp !== 0) return cmp;
    return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0;
  });

  for (const [origName, entry] of sortedEntries) {
    const clean = normalizeRelPath(origName);
    if (!clean || clean.startsWith('__MACOSX')) continue;
    if (entry.dir) {
      rawDirs.add(clean);
    } else {
      const buf = await entry.async('nodebuffer');
      const sha1 = crypto.createHash('sha1').update(buf).digest('hex').slice(0, 12);
      if (rawFiles.has(clean)) {
        parseWarnings.push(`Névütközés a ZIP csomagban (azonos normalizált útvonal, pl. NFC/NFD duplikátum): „${clean}”.`);
        // Determinisztikus felülírás-szabály: nem bejegyzéssorrend, hanem nyers név + sha1 alapján
        const prev = rawFiles.get(clean);
        if (origName < prev.origName || (origName === prev.origName && sha1 < prev.sha1)) {
          rawFiles.set(clean, { path: clean, origName, buf, sha1, size: buf.length });
        }
      } else {
        rawFiles.set(clean, { path: clean, origName, buf, sha1, size: buf.length });
      }
      // Szülőmappák automatikus rögzítése is
      const parts = clean.split('/');
      for (let i = 1; i < parts.length; i++) {
        rawDirs.add(parts.slice(0, i).join('/'));
      }
    }
  }

  // 5-Z05: Egyértelmű közös dolgozati gyökér kiválasztása (determinisztikusan, többértelműség-figyelmeztetéssel)
  const anchorLower = anchorDir.toLowerCase();
  const sortedDirs = Array.from(rawDirs).sort((a, b) => a.localeCompare(b, 'hu'));
  const anchorCandidates = sortedDirs.filter((d) => {
    const dl = d.toLowerCase();
    return dl === anchorLower || dl.endsWith(`/${anchorLower}`);
  });

  let stripPrefix = '';
  let hasRootAnchor = false;
  if (anchorCandidates.length > 0) {
    const scoreCandidate = (cand) => {
      const prefix = cand.length === anchorDir.length ? '' : cand.slice(0, cand.length - anchorDir.length);
      const siblingCheck = (name) => sortedDirs.some((d) => d.toLowerCase() === `${prefix}${name}`.toLowerCase());
      let s = 0;
      if (siblingCheck('billentyűzet')) s += 2;
      if (siblingCheck('egér')) s += 2;
      if (prefix === '') s += 1;
      return { cand, prefix, score: s, depth: cand.split('/').length };
    };
    const ranked = anchorCandidates
      .map(scoreCandidate)
      .sort((a, b) => b.score - a.score || a.depth - b.depth || a.cand.localeCompare(b.cand, 'hu'));
    stripPrefix = ranked[0].prefix;
    hasRootAnchor = stripPrefix === '';
    if (anchorCandidates.length > 1) {
      parseWarnings.push(
        `A ZIP csomagban több „${anchorDir}” mappa is szerepel (${anchorCandidates.join(', ')}); az értékelés a(z) „${ranked[0].cand}” gyökér alapján készült.`
      );
    }
  }

  const dirs = new Map(); // lowerPath -> originalPath
  const files = new Map(); // lowerPath -> { path, buf, sha1, size }
  const lowerPrefix = stripPrefix.toLowerCase();

  // Ha külső burkolómappát hántunk le (stripPrefix !== ''), kizárólag az adott gyökér alatti elemeket vesszük fel (idegen ág nem olvad bele)
  const extractRel = (p) => {
    if (!stripPrefix) return p;
    if (p.toLowerCase().startsWith(lowerPrefix)) {
      return normalizeRelPath(p.slice(stripPrefix.length));
    }
    return '';
  };

  for (const d of sortedDirs) {
    const rel = extractRel(d);
    if (!rel) continue;
    const key = rel.toLowerCase();
    if (dirs.has(key) && dirs.get(key) !== rel) {
      parseWarnings.push(`Kis-/nagybetűs mappaütközés a csomagban: „${dirs.get(key)}” és „${rel}”.`);
    } else {
      dirs.set(key, rel);
    }
  }
  const sortedFileEntries = Array.from(rawFiles.entries()).sort((a, b) => a[0].localeCompare(b[0], 'hu'));
  for (const [, fObj] of sortedFileEntries) {
    const rel = extractRel(fObj.path);
    if (!rel) continue;
    const key = rel.toLowerCase();
    if (files.has(key) && files.get(key).path !== rel) {
      parseWarnings.push(`Kis-/nagybetűs fájlnév-ütközés a csomagban: „${files.get(key).path}” és „${rel}”.`);
    } else {
      files.set(key, { ...fObj, path: rel });
    }
  }

  return { dirs, files, warnings: parseWarnings, hasRootAnchor };
}

function findDir(submission, relPath) {
  const key = normalizeRelPath(relPath).toLowerCase();
  return submission.dirs.get(key) || null;
}

function findFile(submission, relPath, acceptedExts = null) {
  const norm = normalizeRelPath(relPath);
  const direct = submission.files.get(norm.toLowerCase());
  if (direct) return direct;
  if (Array.isArray(acceptedExts) && acceptedExts.length > 0) {
    const base = norm.replace(/\.[^/.]+$/, '');
    for (const ext of acceptedExts) {
      const cand = submission.files.get(`${base}.${ext}`.toLowerCase());
      if (cand) return cand;
    }
  }
  return null;
}

function findDoubleExtHint(submission, relPath) {
  const norm = normalizeRelPath(relPath);
  const m = norm.match(/\.([^/.]+)$/);
  if (!m) return null;
  const ext = m[1];
  const doubled = submission.files.get(`${norm}.${ext}`.toLowerCase());
  return doubled ? doubled.path : null;
}

function levenshteinDist(a, b) {
  const s = String(a || '');
  const t = String(b || '');
  if (s === t) return 0;
  if (!s.length) return t.length;
  if (!t.length) return s.length;
  const dp = Array.from({ length: t.length + 1 }, (_, j) => j);
  for (let i = 1; i <= s.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= t.length; j++) {
      const temp = dp[j];
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[t.length];
}

function findSimilarDirHint(submission, relPath) {
  const norm = normalizeRelPath(relPath);
  const expAscii = h.stripAccents(norm);
  const expParts = expAscii.split('/');
  const expParent = expParts.slice(0, -1).join('/');
  const expLeaf = expParts[expParts.length - 1] || '';

  let bestFuzzy = null;
  for (const [, origDir] of submission.dirs.entries()) {
    const candAscii = h.stripAccents(origDir);
    if (candAscii === expAscii) return { path: origDir, reason: 'accent' };
    const parts = candAscii.split('/');
    const parent = parts.slice(0, -1).join('/');
    const leaf = parts[parts.length - 1] || '';
    if (parent === expParent && leaf && expLeaf) {
      const d = levenshteinDist(leaf, expLeaf);
      if (d <= 2 && (!bestFuzzy || d < bestFuzzy.d)) {
        bestFuzzy = { path: origDir, d, reason: 'typo' };
      }
    }
  }
  return bestFuzzy ? { path: bestFuzzy.path, reason: bestFuzzy.reason } : null;
}

function findSimilarFileHint(submission, relPath, acceptedExts = null) {
  const norm = normalizeRelPath(relPath);
  const expAscii = h.stripAccents(norm);
  const expBaseNoExt = expAscii.replace(/\.[^/.]+$/, '');
  const expExtM = expAscii.match(/\.([^/.]+)$/);
  const expExt = expExtM ? expExtM[1] : '';
  const validExts = new Set(
    Array.isArray(acceptedExts) && acceptedExts.length > 0
      ? acceptedExts.map((e) => String(e).toLowerCase())
      : (expExt ? [expExt] : [])
  );
  const expParts = expAscii.split('/');
  const expParent = expParts.slice(0, -1).join('/');
  const expFileLeaf = (expParts[expParts.length - 1] || '').replace(/\.[^/.]+$/, '');

  let bestFuzzy = null;
  let sameDirSameExt = null;
  let wrongFolderExact = null;
  for (const [, fObj] of submission.files.entries()) {
    const candAscii = h.stripAccents(fObj.path);
    const candBaseNoExt = candAscii.replace(/\.[^/.]+$/, '');
    const candExtM = candAscii.match(/\.([^/.]+)$/);
    const candExt = candExtM ? candExtM[1] : '';
    const extMatches = validExts.size === 0 || validExts.has(candExt);

    if (candAscii === expAscii || (candBaseNoExt === expBaseNoExt && extMatches)) {
      return { path: fObj.path, reason: 'accent' };
    }
    const parts = candAscii.split('/');
    const parent = parts.slice(0, -1).join('/');
    const leafNoExt = (parts[parts.length - 1] || '').replace(/\.[^/.]+$/, '');
    if (parent === expParent && extMatches) {
      const d = levenshteinDist(leafNoExt, expFileLeaf);
      if (d <= 2 && (!bestFuzzy || d < bestFuzzy.d)) {
        bestFuzzy = { path: fObj.path, d, reason: 'typo' };
      } else if (!sameDirSameExt) {
        sameDirSameExt = { path: fObj.path, reason: 'different_name' };
      }
    } else if (leafNoExt === expFileLeaf && extMatches && !wrongFolderExact) {
      wrongFolderExact = { path: fObj.path, reason: 'wrong_folder' };
    }
  }
  if (bestFuzzy) return { path: bestFuzzy.path, reason: bestFuzzy.reason };
  if (wrongFolderExact) return wrongFolderExact;
  return sameDirSameExt;
}

const HINT_PRIORITY = { accent: 1, typo: 2, wrong_folder: 3, different_name: 4 };

function findBestSimilarFileHint(submission, paths, acceptedExts = null) {
  let best = null;
  for (const p of paths) {
    if (!p) continue;
    const hObj = findSimilarFileHint(submission, p, acceptedExts);
    if (!hObj) continue;
    const prio = HINT_PRIORITY[hObj.reason] || 99;
    if (!best || prio < best.prio) {
      best = { ...hObj, prio };
      if (prio === 1) break;
    }
  }
  return best ? { path: best.path, reason: best.reason } : null;
}

function formatSimilarHintText(hint, kind = 'fájl') {
  if (!hint) return '';
  if (hint.reason === 'accent') return ` – ékezethibás néven található: „${hint.path}”`;
  if (hint.reason === 'typo') return ` – elírt néven található: „${hint.path}”`;
  if (hint.reason === 'wrong_folder') return ` – rossz mappában található: „${hint.path}”`;
  return ` – eltérő nevű ${kind} található a mappában: „${hint.path}”`;
}

const CRC32_TABLE = (() => {
  const tbl = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    tbl[n] = c >>> 0;
  }
  return tbl;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

/**
 * Tömörítetlen 24/32 bites Windows Paint .bmp kép átalakítása tömörített PNG előnézetté
 * (max 640 px, külső függőség nélkül, a 2+ MB-os BMP-ből ~15–40 KB PNG lesz).
 */
function bmpToPngPreviewBuffer(bmpBuf, maxDim = 640) {
  if (!bmpBuf || bmpBuf.length < 54 || bmpBuf[0] !== 0x42 || bmpBuf[1] !== 0x4d) return null;
  const pixelOffset = bmpBuf.readUInt32LE(10);
  const width = bmpBuf.readInt32LE(18);
  const rawHeight = bmpBuf.readInt32LE(22);
  const height = Math.abs(rawHeight);
  const topDown = rawHeight < 0;
  const bpp = bmpBuf.readUInt16LE(28);
  const compression = bmpBuf.readUInt32LE(30);

  if (width <= 0 || height <= 0 || width > 8192 || height > 8192) return null;
  if (bpp !== 24 && bpp !== 32) return null;
  if (compression !== 0 && !(bpp === 32 && compression === 3)) return null;

  const bytesPerPx = bpp / 8;
  const rowStride = Math.floor((bpp * width + 31) / 32) * 4;
  if (pixelOffset + rowStride * height > bmpBuf.length) return null;

  const scale = Math.min(1, maxDim / width, maxDim / height);
  const outW = Math.max(1, Math.round(width * scale));
  const outH = Math.max(1, Math.round(height * scale));
  const stepX = width / outW;
  const stepY = height / outH;

  const raw = Buffer.alloc(outH * (1 + outW * 3));
  for (let oy = 0; oy < outH; oy++) {
    const rowStart = oy * (1 + outW * 3);
    raw[rowStart] = 0; // PNG filter type 0
    const y0 = Math.floor(oy * stepY);
    const y1 = Math.min(height, Math.max(y0 + 1, Math.floor((oy + 1) * stepY)));
    for (let ox = 0; ox < outW; ox++) {
      const x0 = Math.floor(ox * stepX);
      const x1 = Math.min(width, Math.max(x0 + 1, Math.floor((ox + 1) * stepX)));
      // A vékony Paint vonalak megőrzéséhez a kis blokk legsötétebb pixelét választjuk
      let bestR = 255, bestG = 255, bestB = 255, bestLum = 1e9;
      for (let sy = y0; sy < y1; sy++) {
        const srcRow = topDown ? sy : (height - 1 - sy);
        const srcRowOff = pixelOffset + srcRow * rowStride;
        for (let sx = x0; sx < x1; sx++) {
          const pOff = srcRowOff + sx * bytesPerPx;
          const b = bmpBuf[pOff];
          const g = bmpBuf[pOff + 1];
          const r = bmpBuf[pOff + 2];
          const lum = r * 3 + g * 6 + b;
          if (lum < bestLum) {
            bestLum = lum;
            bestR = r;
            bestG = g;
            bestB = b;
          }
        }
      }
      const dst = rowStart + 1 + ox * 3;
      raw[dst] = bestR;
      raw[dst + 1] = bestG;
      raw[dst + 2] = bestB;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(outW, 0);
  ihdr.writeUInt32BE(outH, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw, { level: 6 });
  const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([
    pngSig,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', idat),
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function buildHuffmanTable(counts, symbols) {
  // Kanonikus JPEG Huffman-tábla: hossz -> Map(kód -> szimbólum)
  const byLen = Array.from({ length: 17 }, () => new Map());
  let code = 0;
  let symIdx = 0;
  for (let len = 1; len <= 16; len++) {
    for (let i = 0; i < counts[len - 1]; i++) {
      if (symIdx >= symbols.length) return null;
      byLen[len].set(code, symbols[symIdx++]);
      code += 1;
    }
    code <<= 1;
  }
  return byLen;
}

function validateBaselineJpegScan(buf, scanStart, eoiPos, sof, sosComps, dcTables, acTables, restartInterval) {
  const maxH = Math.max(...sof.comps.map((c) => c.h));
  const maxV = Math.max(...sof.comps.map((c) => c.v));
  if (maxH <= 0 || maxV <= 0) return false;

  const isInterleaved = sosComps.length > 1;
  const totalMcu = isInterleaved
    ? Math.ceil(sof.width / (maxH * 8)) * Math.ceil(sof.height / (maxV * 8))
    : (() => {
        const sc = sof.comps.find((c) => c.id === sosComps[0].id);
        if (!sc) return 0;
        return Math.ceil((sof.width * sc.h) / (maxH * 8)) * Math.ceil((sof.height * sc.v) / (maxV * 8));
      })();
  if (totalMcu <= 0 || totalMcu > 4000000) return false;

  const compPlan = sosComps.map((sc) => {
    const def = sof.comps.find((c) => c.id === sc.id);
    return {
      blocks: isInterleaved ? (def ? def.h * def.v : 0) : 1,
      dc: dcTables[sc.td],
      ac: acTables[sc.ta],
    };
  });
  if (compPlan.some((p) => p.blocks <= 0 || !p.dc || !p.ac)) return false;

  let pos = scanStart;
  let bitBuf = 0;
  let bitCount = 0;
  let eof = false;

  const nextByte = () => {
    if (pos >= eoiPos) {
      eof = true;
      return -1;
    }
    const b = buf[pos++];
    if (b === 0xff) {
      if (pos >= eoiPos) {
        eof = true;
        return -1;
      }
      const next = buf[pos++];
      if (next === 0x00) return 0xff; // byte-stuffed 0xFF adat
      // Váratlan marker a scan közepén (pl. idő előtti EOI)
      eof = true;
      return -1;
    }
    return b;
  };

  const readBit = () => {
    if (bitCount === 0) {
      const nb = nextByte();
      if (nb < 0) return -1;
      bitBuf = nb;
      bitCount = 8;
    }
    bitCount -= 1;
    return (bitBuf >> bitCount) & 1;
  };

  const skipBits = (n) => {
    for (let i = 0; i < n; i++) {
      if (readBit() < 0) return false;
    }
    return true;
  };

  const decodeHuff = (table) => {
    let code = 0;
    for (let len = 1; len <= 16; len++) {
      const bit = readBit();
      if (bit < 0) return -1;
      code = (code << 1) | bit;
      const sym = table[len].get(code);
      if (sym !== undefined) return sym;
    }
    return -1;
  };

  const consumeRestartMarker = () => {
    bitBuf = 0;
    bitCount = 0;
    while (pos < eoiPos && buf[pos] === 0xff) pos += 1;
    if (pos >= eoiPos) return false;
    const m = buf[pos++];
    return m >= 0xd0 && m <= 0xd7;
  };

  for (let mcu = 0; mcu < totalMcu; mcu++) {
    if (restartInterval > 0 && mcu > 0 && mcu % restartInterval === 0) {
      if (!consumeRestartMarker()) return false;
    }
    for (const cp of compPlan) {
      for (let b = 0; b < cp.blocks; b++) {
        // DC együttható
        const s = decodeHuff(cp.dc);
        if (s < 0 || s > 15 || !skipBits(s)) return false;
        // AC együtthatók (1..63)
        let k = 1;
        while (k < 64) {
          const rs = decodeHuff(cp.ac);
          if (rs < 0) return false;
          if (rs === 0x00) break; // EOB
          if (rs === 0xf0) {
            k += 16;
            if (k > 64) return false;
            continue;
          }
          const run = rs >> 4;
          const size = rs & 0x0f;
          k += run;
          if (k >= 64 || !skipBits(size)) return false;
          k += 1;
        }
        if (eof) return false;
      }
    }
  }
  return !eof;
}

function createJpegBitReader(buf, scanStart, limitPos) {
  let pos = scanStart;
  let bitBuf = 0;
  let bitCount = 0;
  let eof = false;

  const nextByte = () => {
    if (pos >= limitPos) {
      eof = true;
      return -1;
    }
    const b = buf[pos++];
    if (b === 0xff) {
      if (pos >= limitPos) {
        eof = true;
        return -1;
      }
      const next = buf[pos++];
      if (next === 0x00) return 0xff; // byte-stuffed 0xFF adat
      // Markerbe ütköztünk (pl. idő előtti EOI vagy következő SOS)
      pos -= 2;
      eof = true;
      return -1;
    }
    return b;
  };

  const readBit = () => {
    if (bitCount === 0) {
      const nb = nextByte();
      if (nb < 0) return -1;
      bitBuf = nb;
      bitCount = 8;
    }
    bitCount -= 1;
    return (bitBuf >> bitCount) & 1;
  };

  const readBits = (n) => {
    let val = 0;
    for (let i = 0; i < n; i++) {
      const bit = readBit();
      if (bit < 0) return -1;
      val = (val << 1) | bit;
    }
    return val;
  };

  const skipBits = (n) => {
    for (let i = 0; i < n; i++) {
      if (readBit() < 0) return false;
    }
    return true;
  };

  const decodeHuff = (table) => {
    let code = 0;
    for (let len = 1; len <= 16; len++) {
      const bit = readBit();
      if (bit < 0) return -1;
      code = (code << 1) | bit;
      const sym = table[len].get(code);
      if (sym !== undefined) return sym;
    }
    return -1;
  };

  const consumeRestartMarker = () => {
    bitBuf = 0;
    bitCount = 0;
    while (pos < limitPos && buf[pos] === 0xff) pos += 1;
    if (pos >= limitPos) return false;
    const m = buf[pos++];
    return m >= 0xd0 && m <= 0xd7;
  };

  const alignToNextMarker = () => {
    bitBuf = 0;
    bitCount = 0;
    // A scan adat lezáró padding 0xFF-je után a következő marker (0xFF + nem-0x00) következik
    while (pos + 1 < limitPos) {
      if (buf[pos] === 0xff) {
        if (buf[pos + 1] === 0x00) {
          pos += 2;
          continue;
        }
        return pos;
      }
      pos += 1;
    }
    return limitPos;
  };

  return {
    readBit,
    readBits,
    skipBits,
    decodeHuff,
    consumeRestartMarker,
    alignToNextMarker,
    isEof: () => eof,
    getPos: () => pos,
  };
}

function validateProgressiveJpegScan(buf, scanStart, limitPos, sof, sosComps, ss, se, ah, al, dcTables, acTables, restartInterval, compNonZero) {
  const maxH = Math.max(...sof.comps.map((c) => c.h));
  const maxV = Math.max(...sof.comps.map((c) => c.v));
  if (maxH <= 0 || maxV <= 0) return null;

  const isInterleaved = sosComps.length > 1;
  const reader = createJpegBitReader(buf, scanStart, limitPos);

  if (ss === 0) {
    // DC scan (first: ah === 0, refine: ah > 0)
    if (se !== 0) return null;
    const totalMcu = isInterleaved
      ? Math.ceil(sof.width / (maxH * 8)) * Math.ceil(sof.height / (maxV * 8))
      : (() => {
          const def = sof.comps.find((c) => c.id === sosComps[0].id);
          if (!def) return 0;
          return Math.ceil((sof.width * def.h) / (maxH * 8)) * Math.ceil((sof.height * def.v) / (maxV * 8));
        })();
    if (totalMcu <= 0 || totalMcu > 4000000) return null;
    const plan = sosComps.map((sc) => {
      const def = sof.comps.find((c) => c.id === sc.id);
      return {
        blocks: isInterleaved ? (def ? def.h * def.v : 0) : 1,
        dc: dcTables[sc.td],
      };
    });
    if (plan.some((p) => p.blocks <= 0 || (ah === 0 && !p.dc))) return null;

    for (let mcu = 0; mcu < totalMcu; mcu++) {
      if (restartInterval > 0 && mcu > 0 && mcu % restartInterval === 0) {
        if (!reader.consumeRestartMarker()) return null;
      }
      for (const cp of plan) {
        for (let b = 0; b < cp.blocks; b++) {
          if (ah === 0) {
            const s = reader.decodeHuff(cp.dc);
            if (s < 0 || s > 15 || !reader.skipBits(s)) return null;
          } else {
            if (reader.readBit() < 0) return null;
          }
          if (reader.isEof()) return null;
        }
      }
    }
    return reader.alignToNextMarker();
  }

  // AC scan (mindig 1 komponens)
  if (sosComps.length !== 1 || ss > se || se > 63) return null;
  const sc = sosComps[0];
  const def = sof.comps.find((c) => c.id === sc.id);
  const acTbl = acTables[sc.ta];
  if (!def || !acTbl) return null;

  const blkCols = Math.ceil((sof.width * def.h) / (maxH * 8));
  const blkRows = Math.ceil((sof.height * def.v) / (maxV * 8));
  const totalBlocks = blkCols * blkRows;
  if (totalBlocks <= 0 || totalBlocks > 4000000) return null;

  if (!compNonZero[sc.id]) {
    compNonZero[sc.id] = new Uint8Array(totalBlocks * 64);
  }
  const nz = compNonZero[sc.id];
  if (nz.length < totalBlocks * 64) return null;

  let eobRun = 0;
  for (let blk = 0; blk < totalBlocks; blk++) {
    if (restartInterval > 0 && blk > 0 && blk % restartInterval === 0) {
      eobRun = 0;
      if (!reader.consumeRestartMarker()) return null;
    }
    const base = blk * 64;
    if (ah === 0) {
      // AC first scan
      if (eobRun > 0) {
        eobRun -= 1;
        continue;
      }
      let k = ss;
      while (k <= se) {
        const rs = reader.decodeHuff(acTbl);
        if (rs < 0) return null;
        const r = rs >> 4;
        const s = rs & 0x0f;
        if (s === 0) {
          if (r === 15) {
            k += 16;
          } else {
            eobRun = 1 << r;
            if (r > 0) {
              const extra = reader.readBits(r);
              if (extra < 0) return null;
              eobRun += extra;
            }
            eobRun -= 1;
            break;
          }
        } else {
          k += r;
          if (k > se) return null;
          if (!reader.skipBits(s)) return null;
          nz[base + k] = 1;
          k += 1;
        }
      }
    } else {
      // AC refinement scan (Ah > 0)
      let k = ss;
      if (eobRun === 0) {
        while (k <= se) {
          const rs = reader.decodeHuff(acTbl);
          if (rs < 0) return null;
          let r = rs >> 4;
          const s = rs & 0x0f;
          let newNonZero = false;
          if (s === 0) {
            if (r !== 15) {
              eobRun = 1 << r;
              if (r > 0) {
                const extra = reader.readBits(r);
                if (extra < 0) return null;
                eobRun += extra;
              }
              break;
            }
          } else {
            if (s !== 1) return null; // AC refinementnél új nem-nulla együttható mérete mindig 1 bit (előjel)
            if (reader.readBit() < 0) return null;
            newNonZero = true;
          }
          // r darab nulla együttható átugrása, közben minden korábban nem-nulla együtthatónál 1 finomító bit
          while (k <= se) {
            if (nz[base + k]) {
              if (reader.readBit() < 0) return null;
            } else {
              if (r === 0) {
                if (newNonZero) nz[base + k] = 1;
                k += 1;
                break;
              }
              r -= 1;
            }
            k += 1;
          }
          if (newNonZero && k > se + 1) return null;
        }
      }
      if (eobRun > 0) {
        while (k <= se) {
          if (nz[base + k]) {
            if (reader.readBit() < 0) return null;
          }
          k += 1;
        }
        eobRun -= 1;
      }
    }
    if (reader.isEof()) return null;
  }
  return reader.alignToNextMarker();
}

function validateImageFile(fileObj) {
  if (!fileObj || !Buffer.isBuffer(fileObj.buf) || fileObj.buf.length === 0) {
    return { valid: false, reason: 'üres fájl (0 bájt)' };
  }
  const buf = fileObj.buf;
  // BMP ellenőrzés ("BM" magic + DIB fejléc + méret- és adatkeret)
  if (buf.length >= 54 && buf[0] === 0x42 && buf[1] === 0x4d) {
    const pixelOffset = buf.readUInt32LE(10);
    const dibSize = buf.readUInt32LE(14);
    const width = buf.readInt32LE(18);
    const height = Math.abs(buf.readInt32LE(22));
    const bpp = buf.readUInt16LE(28);
    const compression = buf.readUInt32LE(30);
    const validBpp = [1, 4, 8, 16, 24, 32].includes(bpp);
    if (dibSize < 12 || width <= 0 || height <= 0 || width > 16384 || height > 16384 || !validBpp) {
      return { valid: false, reason: 'sérült vagy érvénytelen BMP fejléc' };
    }
    if (pixelOffset < 54 || pixelOffset >= buf.length) {
      return { valid: false, reason: 'érvénytelen BMP adateltolás' };
    }
    if (compression === 0) {
      const rowStride = Math.floor((bpp * width + 31) / 32) * 4;
      if (pixelOffset + rowStride * height > buf.length) {
        return { valid: false, reason: 'csonka vagy sérült BMP képadat' };
      }
    }
    return { valid: true, kind: 'bmp', width, height };
  }
  // PNG ellenőrzés (8 bájtos szignatúra + IHDR + ténylegesen dekódolható IDAT képadat + IEND)
  if (
    buf.length >= 33 &&
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
    buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a
  ) {
    let offset = 8;
    let width = 0;
    let height = 0;
    let bitDepth = 0;
    let colorType = 0;
    let hasIhdr = false;
    let hasIend = false;
    const idatChunks = [];
    while (offset + 12 <= buf.length) {
      const chunkLen = buf.readUInt32BE(offset);
      const chunkType = buf.slice(offset + 4, offset + 8).toString('ascii');
      const dataStart = offset + 8;
      const dataEnd = dataStart + chunkLen;
      if (dataEnd + 4 > buf.length) {
        return { valid: false, reason: 'csonka PNG chunk-szerkezet' };
      }
      if (chunkType === 'IHDR') {
        if (chunkLen !== 13) return { valid: false, reason: 'érvénytelen PNG IHDR fejléc' };
        width = buf.readUInt32BE(dataStart);
        height = buf.readUInt32BE(dataStart + 4);
        bitDepth = buf[dataStart + 8];
        colorType = buf[dataStart + 9];
        hasIhdr = true;
      } else if (chunkType === 'IDAT' && chunkLen > 0) {
        idatChunks.push(buf.slice(dataStart, dataEnd));
      } else if (chunkType === 'IEND') {
        hasIend = true;
        break;
      }
      offset = dataEnd + 4;
    }
    const channelsByColor = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
    const channels = channelsByColor[colorType];
    if (!hasIhdr || width <= 0 || height <= 0 || width > 16384 || height > 16384 || !channels || ![1, 2, 4, 8, 16].includes(bitDepth)) {
      return { valid: false, reason: 'érvénytelen PNG fejléc vagy képméret' };
    }
    if (idatChunks.length === 0 || !hasIend) {
      return { valid: false, reason: 'hiányzó PNG képadat (IDAT) vagy lezárás (IEND)' };
    }
    try {
      const inflated = zlib.inflateSync(Buffer.concat(idatChunks));
      const minExpectedBytes = height * (1 + Math.ceil((width * channels * bitDepth) / 8));
      if (inflated.length < minExpectedBytes) {
        return { valid: false, reason: 'hiányos PNG képadat' };
      }
    } catch {
      return { valid: false, reason: 'sérült, nem kibontható PNG képadat' };
    }
    return { valid: true, kind: 'png', width, height };
  }
  // JPEG ellenőrzés (SOI FF D8 + DQT/DHT + SOF + SOS + teljes baseline VAGY progresszív Huffman MCU-dekódolás + EOI FF D9)
  if (buf.length >= 16 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    let offset = 2;
    let sof = null;
    let hasDqt = false;
    let hasDht = false;
    let hasValidBaselineScan = false;
    let progScanCount = 0;
    let hitEoi = false;
    let restartInterval = 0;
    const dcTables = {};
    const acTables = {};
    const compNonZero = {};
    const progDcDone = new Set();
    const progAcDone = new Set();
    const sofMarkers = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
    const eoiPos = buf.lastIndexOf(Buffer.from([0xff, 0xd9]));
    if (eoiPos < 16) {
      return { valid: false, reason: 'csonka JPEG fájl (hiányzó EOI lezárás)' };
    }
    while (offset + 1 <= eoiPos + 1 && offset + 1 < buf.length) {
      if (buf[offset] !== 0xff) break;
      while (offset < buf.length && buf[offset] === 0xff) offset += 1;
      if (offset >= buf.length) break;
      const marker = buf[offset];
      offset += 1;
      if (marker === 0xd9) {
        hitEoi = true;
        break;
      }
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (offset + 2 > buf.length) break;
      const segLen = buf.readUInt16BE(offset);
      if (segLen < 2 || offset + segLen > buf.length) {
        return { valid: false, reason: 'sérült vagy csonka JPEG szegmens' };
      }
      if (marker === 0xdb) {
        hasDqt = true;
      } else if (marker === 0xdd && segLen >= 4) {
        restartInterval = buf.readUInt16BE(offset + 2);
      } else if (marker === 0xc4) {
        hasDht = true;
        let p = offset + 2;
        const end = offset + segLen;
        while (p + 17 <= end) {
          const tcTh = buf[p++];
          const tc = tcTh >> 4;
          const th = tcTh & 0x0f;
          const counts = [];
          let totalSyms = 0;
          for (let i = 0; i < 16; i++) {
            const c = buf[p++];
            counts.push(c);
            totalSyms += c;
          }
          if (p + totalSyms > end) return { valid: false, reason: 'sérült JPEG Huffman-tábla' };
          const syms = buf.slice(p, p + totalSyms);
          p += totalSyms;
          const tbl = buildHuffmanTable(counts, syms);
          if (!tbl) return { valid: false, reason: 'érvénytelen JPEG Huffman-tábla' };
          if (tc === 0) dcTables[th] = tbl;
          else acTables[th] = tbl;
        }
      } else if (sofMarkers.has(marker) && segLen >= 8) {
        const height = buf.readUInt16BE(offset + 3);
        const width = buf.readUInt16BE(offset + 5);
        const numComp = buf[offset + 7];
        if (width > 0 && height > 0 && width <= 16384 && height <= 16384 && segLen >= 8 + numComp * 3) {
          const comps = [];
          for (let i = 0; i < numComp; i++) {
            const id = buf[offset + 8 + i * 3];
            const hv = buf[offset + 9 + i * 3];
            comps.push({ id, h: hv >> 4, v: hv & 0x0f });
          }
          sof = { marker, width, height, comps };
        }
      } else if (marker === 0xda) {
        if (!sof || !hasDqt || !hasDht) {
          return { valid: false, reason: 'hiányzó JPEG fejléc vagy tábla' };
        }
        const ns = buf[offset + 2];
        if (segLen < 3 + ns * 2 + 3) {
          return { valid: false, reason: 'sérült JPEG SOS szegmens' };
        }
        const sosComps = [];
        for (let i = 0; i < ns; i++) {
          const id = buf[offset + 3 + i * 2];
          const tdta = buf[offset + 4 + i * 2];
          sosComps.push({ id, td: tdta >> 4, ta: tdta & 0x0f });
        }
        const ss = buf[offset + 3 + ns * 2];
        const se = buf[offset + 4 + ns * 2];
        const ahAl = buf[offset + 5 + ns * 2];
        const ah = ahAl >> 4;
        const al = ahAl & 0x0f;
        const scanStart = offset + segLen;
        if (sof.marker === 0xc0 || sof.marker === 0xc1) {
          hasValidBaselineScan = validateBaselineJpegScan(buf, scanStart, eoiPos, sof, sosComps, dcTables, acTables, restartInterval);
          if (!hasValidBaselineScan) {
            return { valid: false, reason: 'csonkított vagy sérült JPEG képadat (hiányos MCU-blokkok)' };
          }
          hitEoi = true;
          break;
        }
        if (sof.marker === 0xc2) {
          const nextPos = validateProgressiveJpegScan(
            buf, scanStart, eoiPos + 2, sof, sosComps, ss, se, ah, al, dcTables, acTables, restartInterval, compNonZero
          );
          if (nextPos == null) {
            return { valid: false, reason: 'csonkított vagy sérült progresszív JPEG képadat' };
          }
          progScanCount += 1;
          if (ss === 0 && se === 0 && al === 0) {
            for (const sc of sosComps) progDcDone.add(sc.id);
          }
          if (ss > 0 && se === 63 && al === 0) {
            for (const sc of sosComps) progAcDone.add(sc.id);
          }
          offset = nextPos;
          continue;
        }
        return { valid: false, reason: 'nem támogatott JPEG kódolási mód' };
      }
      offset += segLen;
    }
    if (sof && hasDqt && hasDht && hitEoi) {
      if (sof.marker === 0xc0 || sof.marker === 0xc1) {
        if (hasValidBaselineScan) return { valid: true, kind: 'jpeg', width: sof.width, height: sof.height };
      } else if (sof.marker === 0xc2) {
        const allDcComplete = sof.comps.every((c) => progDcDone.has(c.id));
        const allAcComplete = sof.comps.every((c) => progAcDone.has(c.id));
        if (progScanCount > 0 && allDcComplete && allAcComplete) {
          return { valid: true, kind: 'jpeg', width: sof.width, height: sof.height };
        }
        return { valid: false, reason: 'hiányos progresszív JPEG (nem teljesültek a záró DC/AC menetek)' };
      }
    }
    return { valid: false, reason: 'hiányzó JPEG fejléc/tábla vagy csonka képadat' };
  }
  return { valid: false, reason: 'nem érvényes, megnyitható képfájl (hibás formátum vagy átnevezett szövegfájl)' };
}

function buildPreview(fileObj, previewKind) {
  if (!fileObj || !previewKind) return {};
  if (previewKind === 'text') {
    const text = decodeTextBuffer(fileObj.buf).trim();
    if (text.length > 1200) {
      return {
        previewText: `${text.slice(0, 1200)}\n… [Csonkolva: az összesen ${text.length} karakterből az első 1200 karakter látható. A teljes szöveg az eredeti .txt fájlban olvasható.]`,
        previewTruncated: true,
        previewFullLength: text.length,
      };
    }
    return { previewText: text };
  }
  if (previewKind === 'image') {
    const imgCheck = validateImageFile(fileObj);
    if (!imgCheck.valid) {
      return { previewNote: `Előnézet nem készíthető: ${imgCheck.reason}.` };
    }
    if (fileObj.size > 15 * 1024 * 1024) {
      return { previewNote: 'Előnézet nem készíthető: a képfájl meghaladja a 15 MB-os előnézeti korlátot.' };
    }
    if (imgCheck.kind === 'bmp') {
      const pngBuf = bmpToPngPreviewBuffer(fileObj.buf, 640);
      if (pngBuf) {
        return { previewImageDataUrl: `data:image/png;base64,${pngBuf.toString('base64')}` };
      }
      if (fileObj.size <= 4 * 1024 * 1024) {
        return { previewImageDataUrl: `data:image/bmp;base64,${fileObj.buf.toString('base64')}` };
      }
      return { previewNote: 'Előnézet nem készíthető: nem támogatott BMP színmélység vagy túl nagy fájl.' };
    }
    if (fileObj.size <= 5 * 1024 * 1024) {
      const mime = imgCheck.kind === 'png' ? 'image/png' : 'image/jpeg';
      return { previewImageDataUrl: `data:${mime};base64,${fileObj.buf.toString('base64')}` };
    }
    return { previewNote: 'Előnézet nem készíthető: a képfájl meghaladja az 5 MB-os korlátot.' };
  }
  return {};
}

function isNonEmptyFile(fileObj, kind) {
  if (!fileObj) return { ok: false, reason: 'hiányzó fájl' };
  if (kind === 'text') {
    const hasText = decodeTextBuffer(fileObj.buf).trim().length > 0;
    return hasText ? { ok: true } : { ok: false, reason: 'üres szöveges fájl (nincs benne tartalom)' };
  }
  const imgCheck = validateImageFile(fileObj);
  return imgCheck.valid ? { ok: true } : { ok: false, reason: imgCheck.reason };
}

function evaluateZipCheck(check, ctx) {
  const { submission } = ctx;
  const max = check.points || 1;

  switch (check.type) {
    case 'zip_dir_exists': {
      const found = findDir(submission, check.path);
      const similarDir = !found ? findSimilarDirHint(submission, check.path) : null;
      return {
        label: check.label,
        score: found ? max : 0,
        max,
        status: found ? 'ok' : 'fail',
        detail: found
          ? `A(z) „${found}” mappa létezik a megfelelő helyen.`
          : `Hiányzik a(z) „${check.path}” mappa${formatSimilarHintText(similarDir, 'mappa')}.`,
      };
    }

    case 'zip_file_exists': {
      let fileObj = findFile(submission, check.path, check.acceptedExts);
      let usedFallback = false;
      if (!fileObj && Array.isArray(check.fallbackPaths)) {
        for (const fp of check.fallbackPaths) {
          const cand = findFile(submission, fp, check.acceptedExts);
          if (cand) {
            fileObj = cand;
            usedFallback = true;
            break;
          }
        }
      }
      if (!fileObj) {
        const doubleHint = findDoubleExtHint(submission, check.path);
        const similarFile = !doubleHint
          ? findBestSimilarFileHint(
              submission,
              [check.path, ...(Array.isArray(check.fallbackPaths) ? check.fallbackPaths : [])],
              check.acceptedExts
            )
          : null;
        return {
          label: check.label,
          score: 0,
          max,
          status: 'fail',
          detail: doubleHint
            ? `Hiányzik a(z) „${check.path}” fájl – kettős kiterjesztéssel található: „${doubleHint}”.`
            : `Hiányzik a(z) „${check.path}” fájl${formatSimilarHintText(similarFile, 'fájl')}.`,
        };
      }
      const preview = buildPreview(fileObj, check.preview);
      const locNote = usedFallback ? ` (másodlagos helyen megtalálva: „${fileObj.path}”)` : '';
      if (check.requireNonEmpty) {
        const contentRes = isNonEmptyFile(fileObj, check.preview === 'image' ? 'image' : 'text');
        if (!contentRes.ok) {
          return {
            label: check.label,
            score: 0,
            max,
            status: 'fail',
            detail: `A(z) „${fileObj.path}” fájl nem fogadható el: ${contentRes.reason}.`,
            ...preview,
          };
        }
        return {
          label: check.label,
          score: max,
          max,
          status: 'ok',
          needsReview: true,
          reviewStatus: 'pending',
          detail: `A(z) „${fileObj.path}” fájl érvényes (${fileObj.size} bájt)${locNote} – előzetes pont, tanári tartalmi jóváhagyásra vár.`,
          ...preview,
        };
      }
      return {
        label: check.label,
        score: max,
        max,
        status: 'ok',
        detail: `A(z) „${fileObj.path}” fájl megtalálható${locNote}.`,
        ...preview,
      };
    }

    case 'zip_file_copied': {
      const src = findFile(submission, check.sourcePath, check.acceptedExts);
      const dst = findFile(submission, check.copyPath, check.acceptedExts);
      const bothExist = Boolean(src && dst);
      const same = bothExist && src.sha1 === dst.sha1;
      const isImageCopy = Array.isArray(check.acceptedExts) && check.acceptedExts.some((e) => ['bmp', 'png', 'jpg', 'jpeg'].includes(e));
      const srcImg = isImageCopy && src ? validateImageFile(src) : { valid: true };
      const dstImg = isImageCopy && dst ? validateImageFile(dst) : { valid: true };
      const validContent = isImageCopy ? (srcImg.valid && dstImg.valid) : Boolean(src && src.size > 0);
      const ok = Boolean(bothExist && same && validContent);
      const preview = buildPreview(dst || src, check.preview);
      let detail;
      if (ok) {
        detail = 'A másolás rendben: mindkét helyen megvan, bájtszinten azonos és érvényes fájl.';
      } else if (!dst) {
        detail = `Hiányzik a másolat innen: „${check.copyPath}”.`;
      } else if (!src) {
        detail = `Hiányzik az eredeti példány innen: „${check.sourcePath}” (másolás helyett valószínűleg áthelyezte).`;
      } else if (!same) {
        detail = 'Mindkét helyen szerepel a fájl, de a tartalmuk eltérő (nem azonos másolat).';
      } else {
        detail = `Mindkét fájl megvan, de nem érvényes képfájl (${!srcImg.valid ? srcImg.reason : dstImg.reason}).`;
      }
      return {
        label: check.label,
        score: ok ? max : 0,
        max,
        status: ok ? 'ok' : 'fail',
        detail,
        ...preview,
      };
    }

    case 'zip_file_moved': {
      const oldLoc = findFile(submission, check.fromPath, check.acceptedExts);
      const newLoc = findFile(submission, check.toPath, check.acceptedExts);
      const ok = Boolean(!oldLoc && newLoc);
      const preview = buildPreview(newLoc || oldLoc, check.preview);
      const similarTo = !newLoc ? findSimilarFileHint(submission, check.toPath, check.acceptedExts) : null;
      return {
        label: check.label,
        score: ok ? max : 0,
        max,
        status: ok ? 'ok' : 'fail',
        detail: ok
          ? `Végállapot rendben: „${newLoc.path}” a célmappában szerepel, a forráshelyen („${check.fromPath}”) nem található.`
          : !newLoc
            ? `Hiányzik a(z) „${check.toPath}” fájl a célmappából${formatSimilarHintText(similarTo, 'fájl')}.`
            : `A fájl még mindig szerepel a forráshelyen („${check.fromPath}”) – kivágás/áthelyezés helyett másolás történt.`,
        ...preview,
      };
    }

    case 'zip_file_absent': {
      if (check.requireParentDir) {
        const parts = normalizeRelPath(check.path).split('/');
        const parentDir = parts.slice(0, -1).join('/');
        if (parentDir && !findDir(submission, parentDir)) {
          return {
            label: check.label,
            score: 0,
            max,
            status: 'fail',
            detail: `A(z) „${parentDir}” mappa hiányzik, így a(z) „${check.path}” törlése nem igazolható.`,
          };
        }
      }
      if (Array.isArray(check.requireAnyExisting) && check.requireAnyExisting.length > 0) {
        const existsElsewhere = check.requireAnyExisting.some((p) => Boolean(findFile(submission, p, check.acceptedExts)));
        if (!existsElsewhere) {
          return {
            label: check.label,
            score: 0,
            max,
            status: 'fail',
            detail: `A fájl a célhelyen sem található meg, így nem igazolható, hogy valóban létrejött és törölve lett.`,
          };
        }
      }
      const stillThere = findFile(submission, check.path, check.acceptedExts);
      const ok = !stillThere;
      return {
        label: check.label,
        score: ok ? max : 0,
        max,
        status: ok ? 'ok' : 'fail',
        detail: ok
          ? `Végállapot rendben: a(z) „${check.path}” fájl nem szerepel a mappában.`
          : `A(z) „${stillThere.path}” fájl még mindig megtalálható (nem lett törölve).`,
      };
    }

    default:
      return {
        label: check.label,
        score: 0,
        max,
        status: 'fail',
        detail: `Ismeretlen ZIP ellenőrzési típus: ${check.type}`,
      };
  }
}

async function evaluateZipFolderSubmission(buffer, filename, studentName, rubric) {
  const submission = await parseZipSubmission(buffer, rubric.anchorDir || 'Informatika');
  const ctx = { submission, filename };

  const items = [];
  let totalScore = 0;
  let totalMax = 0;

  for (const item of rubric.items) {
    const subResults = [];
    let itemScore = 0;
    let itemMax = 0;

    for (const check of item.checks) {
      const res = evaluateZipCheck(check, ctx);
      subResults.push(res);
      itemScore += res.score;
      itemMax += res.max;
    }

    const status = itemScore === itemMax ? 'ok' : itemScore > 0 ? 'partial' : 'fail';
    const itemNeedsReview = subResults.some((r) => r.needsReview);
    items.push({
      id: item.id,
      title: item.title,
      score: itemScore,
      autoScore: itemScore,
      max: itemMax,
      status,
      ...(itemNeedsReview ? { needsReview: true, reviewStatus: 'pending' } : {}),
      overrideNote: '',
      checks: subResults,
    });

    totalScore += itemScore;
    totalMax += itemMax;
  }

  const pendingReviewCount = items.filter((it) => it.needsReview && it.reviewStatus === 'pending').length;
  const { percent, grade } = h.calculateGrade(totalScore, totalMax);

  const warnings = [...(submission.warnings || [])];
  // Előírttól eltérő nevű / rossz mappában lévő / nem várt fájlok pontos, tételszinttel összhangban lévő jelzése (a pontszámot nem módosítja)
  const expectedFileKeys = new Set();
  const expectedFileLeaves = new Set();
  const expectedEntriesByParent = new Map(); // asciiParent -> Array<{ leafNoExt, validExts }>
  const addExpectedPath = (rel, exts) => {
    if (!rel) return;
    const norm = normalizeRelPath(rel);
    expectedFileKeys.add(norm.toLowerCase());
    const parts = h.stripAccents(norm).split('/');
    const parent = parts.slice(0, -1).join('/');
    const leaf = parts[parts.length - 1] || '';
    const leafNoExt = leaf.replace(/\.[^/.]+$/, '');
    const extM = leaf.match(/\.([^/.]+)$/);
    const validExts = new Set(
      Array.isArray(exts) && exts.length > 0
        ? exts.map((e) => String(e).toLowerCase())
        : (extM ? [extM[1]] : [])
    );
    expectedFileLeaves.add(leaf);
    if (!expectedEntriesByParent.has(parent)) expectedEntriesByParent.set(parent, []);
    expectedEntriesByParent.get(parent).push({ leafNoExt, validExts });
    if (Array.isArray(exts) && exts.length > 0) {
      const base = norm.replace(/\.[^/.]+$/, '');
      for (const e of exts) {
        expectedFileKeys.add(`${base}.${e}`.toLowerCase());
        expectedFileLeaves.add(`${leafNoExt}.${String(e).toLowerCase()}`);
      }
    }
  };
  for (const item of rubric.items || []) {
    for (const ch of item.checks || []) {
      if (ch.type === 'zip_file_exists') {
        addExpectedPath(ch.path, ch.acceptedExts);
        if (Array.isArray(ch.fallbackPaths)) ch.fallbackPaths.forEach((fp) => addExpectedPath(fp, ch.acceptedExts));
      } else if (ch.type === 'zip_file_copied') {
        addExpectedPath(ch.sourcePath, ch.acceptedExts);
        addExpectedPath(ch.copyPath, ch.acceptedExts);
      } else if (ch.type === 'zip_file_moved') {
        addExpectedPath(ch.fromPath, ch.acceptedExts);
        addExpectedPath(ch.toPath, ch.acceptedExts);
      } else if (ch.type === 'zip_file_absent') {
        addExpectedPath(ch.path, ch.acceptedExts);
      }
    }
  }
  const wrongNameFiles = [];
  const wrongFolderFiles = [];
  const extraFiles = [];
  for (const [k, fObj] of submission.files.entries()) {
    const baseName = fObj.path.split('/').pop().toLowerCase();
    if (baseName === 'desktop.ini' || baseName === 'thumbs.db' || baseName === '.ds_store') continue;
    if (expectedFileKeys.has(k)) continue;
    const asciiParts = h.stripAccents(fObj.path).split('/');
    const asciiParent = asciiParts.slice(0, -1).join('/');
    const asciiLeaf = asciiParts[asciiParts.length - 1] || '';
    const asciiLeafNoExt = asciiLeaf.replace(/\.[^/.]+$/, '');
    const extM = asciiLeaf.match(/\.([^/.]+)$/);
    const candExt = extM ? extM[1] : '';

    const parentExpectations = expectedEntriesByParent.get(asciiParent) || [];
    const matchesExpectedNameInSameDir = parentExpectations.some(
      (ex) =>
        (ex.validExts.size === 0 || ex.validExts.has(candExt)) &&
        (asciiLeafNoExt === ex.leafNoExt || levenshteinDist(asciiLeafNoExt, ex.leafNoExt) <= 2)
    );
    // Prioritás: 1. azonos mappában ékezethibás/elírt név, 2. ismert elvárt fájlnév rossz mappában, 3. minden egyéb nem várt többletfájl
    if (matchesExpectedNameInSameDir) {
      wrongNameFiles.push(fObj.path);
    } else if (expectedFileLeaves.has(asciiLeaf)) {
      wrongFolderFiles.push(fObj.path);
    } else {
      extraFiles.push(fObj.path);
    }
  }
  const formatFileList = (list) => {
    const shown = list.slice(0, 12).map((p) => `„${p}”`).join(', ');
    return list.length > 12 ? `${shown} (+${list.length - 12} további)` : shown;
  };
  if (wrongNameFiles.length > 0) {
    warnings.push(`Előírttól eltérő nevű fájl(ok): ${formatFileList(wrongNameFiles)}.`);
  }
  if (wrongFolderFiles.length > 0) {
    warnings.push(`Rossz mappában lévő fájl(ok): ${formatFileList(wrongFolderFiles)}.`);
  }
  if (extraFiles.length > 0) {
    warnings.push(`Nem várt fájl(ok) a csomagban: ${formatFileList(extraFiles)}.`);
  }

  if (pendingReviewCount > 0) {
    warnings.unshift(
      `Előzetes értékelés: ${pendingReviewCount} tartalmi tétel (.txt fogalom vagy Paint rajz) még tanári jóváhagyásra vár.`
    );
  }

  return {
    rubricId: rubric.id,
    rubricVersion: rubric.rubricVersion || '2026.2',
    rubricTitle: rubric.title,
    studentName: studentName || filename.replace(/\.zip$/i, ''),
    filename,
    sheetName: 'Mappa- és fájlkezelés (.zip)',
    evaluatedAt: new Date().toISOString(),
    score: totalScore,
    maxScore: totalMax,
    percent,
    grade,
    isProvisional: pendingReviewCount > 0,
    pendingReviewCount,
    thresholds: h.buildThresholds(totalMax),
    warnings,
    items,
  };
}

module.exports = {
  parseZipSubmission,
  evaluateZipFolderSubmission,
};
