const crypto = require('crypto');
const zlib = require('zlib');
const JSZip = require('jszip');
const h = require('./helpers');

function decodeTextBuffer(buf) {
  if (!buf || buf.length === 0) return '';
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return buf.slice(2).toString('utf16le');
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

  for (const [origName, entry] of Object.entries(zip.files)) {
    const clean = normalizeRelPath(origName);
    if (!clean || clean.startsWith('__MACOSX')) continue;
    if (entry.dir) {
      rawDirs.add(clean);
    } else {
      const buf = await entry.async('nodebuffer');
      const sha1 = crypto.createHash('sha1').update(buf).digest('hex').slice(0, 12);
      rawFiles.set(clean, { path: clean, buf, sha1, size: buf.length });
      // Szülőmappák automatikus rögzítése is
      const parts = clean.split('/');
      for (let i = 1; i < parts.length; i++) {
        rawDirs.add(parts.slice(0, i).join('/'));
      }
    }
  }

  // Ha az anchorDir egyetlen közös külső mappában van (pl. "Sajátmappa/Informatika"), lehántjuk a külső előtagot
  const anchorLower = anchorDir.toLowerCase();
  let stripPrefix = '';
  const hasRootAnchor = Array.from(rawDirs).some((d) => d.toLowerCase() === anchorLower);
  if (!hasRootAnchor) {
    const match = Array.from(rawDirs).find((d) => d.toLowerCase().endsWith(`/${anchorLower}`));
    if (match) {
      stripPrefix = match.slice(0, match.length - anchorDir.length);
    }
  }

  const dirs = new Map(); // lowerPath -> originalPath
  const files = new Map(); // lowerPath -> { path, buf, sha1, size }

  const strip = (p) => {
    if (stripPrefix && p.startsWith(stripPrefix)) {
      return normalizeRelPath(p.slice(stripPrefix.length));
    }
    return p;
  };

  for (const d of rawDirs) {
    const rel = strip(d);
    if (rel) dirs.set(rel.toLowerCase(), rel);
  }
  for (const [, fObj] of rawFiles.entries()) {
    const rel = strip(fObj.path);
    if (rel) files.set(rel.toLowerCase(), { ...fObj, path: rel });
  }

  return { dirs, files };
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

function buildPreview(fileObj, previewKind) {
  if (!fileObj || !previewKind) return {};
  if (previewKind === 'text') {
    const text = decodeTextBuffer(fileObj.buf).trim();
    return { previewText: text.slice(0, 1200) };
  }
  if (previewKind === 'image' && fileObj.size > 0 && fileObj.size <= 15 * 1024 * 1024) {
    const ext = fileObj.path.split('.').pop().toLowerCase();
    if (ext === 'bmp') {
      const pngBuf = bmpToPngPreviewBuffer(fileObj.buf, 640);
      if (pngBuf) {
        return { previewImageDataUrl: `data:image/png;base64,${pngBuf.toString('base64')}` };
      }
      if (fileObj.size <= 4 * 1024 * 1024) {
        return { previewImageDataUrl: `data:image/bmp;base64,${fileObj.buf.toString('base64')}` };
      }
      return {};
    }
    if (fileObj.size <= 5 * 1024 * 1024) {
      const mime = ext === 'png' ? 'image/png' : 'image/jpeg';
      return { previewImageDataUrl: `data:${mime};base64,${fileObj.buf.toString('base64')}` };
    }
  }
  return {};
}

function isNonEmptyFile(fileObj, kind) {
  if (!fileObj) return false;
  if (kind === 'text') {
    return decodeTextBuffer(fileObj.buf).trim().length > 0;
  }
  // .bmp / kép: a Windows új üres bitkép 0 bájt; Paint mentés után > 54 bájt
  return fileObj.size > 54;
}

function evaluateZipCheck(check, ctx) {
  const { submission } = ctx;
  const max = check.points || 1;

  switch (check.type) {
    case 'zip_dir_exists': {
      const found = findDir(submission, check.path);
      return {
        label: check.label,
        score: found ? max : 0,
        max,
        status: found ? 'ok' : 'fail',
        detail: found
          ? `A(z) „${found}” mappa létezik a megfelelő helyen.`
          : `Hiányzik a(z) „${check.path}” mappa.`,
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
        return {
          label: check.label,
          score: 0,
          max,
          status: 'fail',
          detail: doubleHint
            ? `Hiányzik a(z) „${check.path}” fájl (kettős kiterjesztéssel található meg: „${doubleHint}”).`
            : `Hiányzik a(z) „${check.path}” fájl.`,
        };
      }
      const preview = buildPreview(fileObj, check.preview);
      const locNote = usedFallback ? ` (másodlagos helyen megtalálva: „${fileObj.path}”)` : '';
      if (check.requireNonEmpty) {
        const hasContent = isNonEmptyFile(fileObj, check.preview === 'image' ? 'image' : 'text');
        if (!hasContent) {
          return {
            label: check.label,
            score: 0,
            max,
            status: 'fail',
            detail: `A(z) „${fileObj.path}” fájl létezik, de üres (nincs benne tartalom/rajz).`,
            ...preview,
          };
        }
        return {
          label: check.label,
          score: max,
          max,
          status: 'ok',
          detail: `A(z) „${fileObj.path}” fájl létezik és tartalmaz adatot (${fileObj.size} bájt)${locNote} – tanári tartalmi ellenőrzésre előkészítve.`,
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
      const ok = Boolean(src && dst);
      const same = ok && src.sha1 === dst.sha1;
      const preview = buildPreview(dst || src, check.preview);
      return {
        label: check.label,
        score: ok ? max : 0,
        max,
        status: ok ? 'ok' : 'fail',
        detail: ok
          ? `A másolás rendben: mindkét helyen megvan (${same ? 'azonos tartalom' : 'eltérő tartalom'}).`
          : !dst
            ? `Hiányzik a másolat innen: „${check.copyPath}”.`
            : `Hiányzik az eredeti példány innen: „${check.sourcePath}” (másolás helyett valószínűleg áthelyezte).`,
        ...preview,
      };
    }

    case 'zip_file_moved': {
      const oldLoc = findFile(submission, check.fromPath, check.acceptedExts);
      const newLoc = findFile(submission, check.toPath, check.acceptedExts);
      const ok = Boolean(!oldLoc && newLoc);
      const preview = buildPreview(newLoc || oldLoc, check.preview);
      return {
        label: check.label,
        score: ok ? max : 0,
        max,
        status: ok ? 'ok' : 'fail',
        detail: ok
          ? `Az áthelyezés (kivágás) rendben: „${newLoc.path}” a célmappában van, a forráshelyről eltűnt.`
          : !newLoc
            ? `Hiányzik a(z) „${check.toPath}” fájl a célmappából.`
            : `A fájl még mindig ott van az eredeti helyen („${check.fromPath}”) – kivágás/áthelyezés helyett másolás történt.`,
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
          ? `A(z) „${check.path}” fájl sikeresen törölve lett.`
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
    items.push({
      id: item.id,
      title: item.title,
      score: itemScore,
      autoScore: itemScore,
      max: itemMax,
      status,
      overrideNote: '',
      checks: subResults,
    });

    totalScore += itemScore;
    totalMax += itemMax;
  }

  const { percent, grade } = h.calculateGrade(totalScore, totalMax);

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
    thresholds: h.buildThresholds(totalMax),
    warnings: ['A fogalom-meghatározások (.txt) és a Paint rajzok (.bmp) tartalmi minőségét kérjük a részletezőben megjelenő előnézet alapján ellenőrizd!'],
    items,
  };
}

module.exports = {
  parseZipSubmission,
  evaluateZipFolderSubmission,
};
