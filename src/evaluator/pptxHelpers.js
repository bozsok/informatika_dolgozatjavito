const crypto = require('crypto');
const zlib = require('zlib');
const JSZip = require('jszip');

function decodeXmlEntities(s) {
  return String(s || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function resolveZipPath(baseDir, target) {
  const clean = String(target || '').replace(/\\/g, '/');
  if (clean.startsWith('/')) return clean.slice(1);
  const parts = `${baseDir}/${clean}`.split('/');
  const stack = [];
  for (const p of parts) {
    if (!p || p === '.') continue;
    if (p === '..') stack.pop();
    else stack.push(p);
  }
  return stack.join('/');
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

const DEFAULT_THEME_COLORS = {
  dk1: '000000',
  lt1: 'FFFFFF',
  dk2: '44546A',
  lt2: 'E7E6E6',
  accent1: '4472C4',
  accent2: 'ED7D31',
  accent3: 'A5A5A5',
  accent4: 'FFC000',
  accent5: '5B9BD5',
  accent6: '70AD47',
  hlink: '0563C1',
  folhlink: '954F72',
};

function hslToRgb(h, sPct, lPct) {
  const s = Math.max(0, Math.min(100, sPct)) / 100;
  const l = Math.max(0, Math.min(100, lPct)) / 100;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = ((h % 360) + 360) % 360 / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  let r1 = 0, g1 = 0, b1 = 0;
  if (hp < 1) { r1 = c; g1 = x; }
  else if (hp < 2) { r1 = x; g1 = c; }
  else if (hp < 3) { g1 = c; b1 = x; }
  else if (hp < 4) { g1 = x; b1 = c; }
  else if (hp < 5) { r1 = x; b1 = c; }
  else { r1 = c; b1 = x; }
  const m = l - c / 2;
  return [
    Math.round(Math.max(0, Math.min(255, (r1 + m) * 255))),
    Math.round(Math.max(0, Math.min(255, (g1 + m) * 255))),
    Math.round(Math.max(0, Math.min(255, (b1 + m) * 255))),
  ];
}

function parseColorFromBlock(xmlBlock) {
  if (!xmlBlock) return null;
  const srgb = xmlBlock.match(/<a:srgbClr\b[^>]*val="([0-9A-Fa-f]{6})"[^>]*>([\s\S]*?)<\/a:srgbClr>|<a:srgbClr\b[^>]*val="([0-9A-Fa-f]{6})"[^>]*\/>/i);
  const scheme = xmlBlock.match(/<a:schemeClr\b[^>]*val="([^"]+)"[^>]*>([\s\S]*?)<\/a:schemeClr>|<a:schemeClr\b[^>]*val="([^"]+)"[^>]*\/>/i);
  if (!srgb && !scheme) return null;
  const rawVal = srgb ? (srgb[1] || srgb[3]).toUpperCase() : (scheme[1] || scheme[3]);
  const inner = srgb ? (srgb[2] || '') : (scheme[2] || '');
  const isScheme = Boolean(!srgb && scheme);
  const alphaM = inner.match(/<a:alpha\b[^>]*val="(\d+)"/i);
  const lumModM = inner.match(/<a:lumMod\b[^>]*val="(\d+)"/i);
  const lumOffM = inner.match(/<a:lumOff\b[^>]*val="(\d+)"/i);
  const tintM = inner.match(/<a:tint\b[^>]*val="(\d+)"/i);
  const shadeM = inner.match(/<a:shade\b[^>]*val="(\d+)"/i);
  return {
    isScheme,
    val: rawVal,
    alpha: alphaM ? Number(alphaM[1]) : 100000,
    lumMod: lumModM ? Number(lumModM[1]) : null,
    lumOff: lumOffM ? Number(lumOffM[1]) : null,
    tint: tintM ? Number(tintM[1]) : null,
    shade: shadeM ? Number(shadeM[1]) : null,
  };
}

const DEFAULT_CLR_MAP = {
  bg1: 'lt1',
  tx1: 'dk1',
  bg2: 'lt2',
  tx2: 'dk2',
  accent1: 'accent1',
  accent2: 'accent2',
  accent3: 'accent3',
  accent4: 'accent4',
  accent5: 'accent5',
  accent6: 'accent6',
  hlink: 'hlink',
  folhlink: 'folhlink',
};

function parseClrMap(xml) {
  if (!xml) return null;
  const tag = (xml.match(/<(?:\w+:)?(?:clrMap|overrideClrMapping)\b[^>]*>/i) || [''])[0];
  if (!tag) return null;
  const map = {};
  for (const m of tag.matchAll(/\b(bg1|tx1|bg2|tx2|accent[1-6]|hlink|folHlink)="([^"]+)"/gi)) {
    map[m[1].toLowerCase()] = m[2].toLowerCase();
  }
  return Object.keys(map).length > 0 ? map : null;
}

function resolveColorRgba(colorObj, themeColors = DEFAULT_THEME_COLORS, clrMap = DEFAULT_CLR_MAP) {
  if (!colorObj) return null;
  let rgb = null;
  if (colorObj.isScheme) {
    const key = String(colorObj.val || '').toLowerCase();
    const mapped = (clrMap && clrMap[key]) || DEFAULT_CLR_MAP[key] || key;
    const hex = (themeColors && themeColors[mapped]) || DEFAULT_THEME_COLORS[mapped];
    rgb = hex ? hexToRgb(hex) : null;
  } else {
    rgb = hexToRgb(colorObj.val);
  }
  if (!rgb) return null;
  let [r, g, b] = rgb;
  if (colorObj.tint != null) {
    const t = colorObj.tint / 100000;
    r = Math.round(r * t + 255 * (1 - t));
    g = Math.round(g * t + 255 * (1 - t));
    b = Math.round(b * t + 255 * (1 - t));
  }
  if (colorObj.shade != null) {
    const sh = colorObj.shade / 100000;
    r = Math.round(r * sh);
    g = Math.round(g * sh);
    b = Math.round(b * sh);
  }
  if (colorObj.lumMod != null || colorObj.lumOff != null) {
    const hsl = rgbToHsl(r, g, b);
    let l = hsl.l;
    if (colorObj.lumMod != null) l = l * (colorObj.lumMod / 100000);
    if (colorObj.lumOff != null) l = l + (colorObj.lumOff / 1000);
    l = Math.max(0, Math.min(100, l));
    [r, g, b] = hslToRgb(hsl.h, hsl.s, l);
  }
  return { r, g, b, alpha: colorObj.alpha != null ? colorObj.alpha : 100000 };
}

function colorsVisuallyEqual(
  c1,
  c2,
  themeColors1 = DEFAULT_THEME_COLORS,
  clrMap1 = DEFAULT_CLR_MAP,
  themeColors2 = themeColors1,
  clrMap2 = clrMap1
) {
  if (!c1 || !c2) return false;
  const r1 = resolveColorRgba(c1, themeColors1, clrMap1);
  const r2 = resolveColorRgba(c2, themeColors2, clrMap2);
  if (!r1 || !r2) return colorSignature(c1, themeColors1, clrMap1) === colorSignature(c2, themeColors2, clrMap2);
  return (
    Math.abs(r1.r - r2.r) <= 8 &&
    Math.abs(r1.g - r2.g) <= 8 &&
    Math.abs(r1.b - r2.b) <= 8 &&
    Math.abs(r1.alpha - r2.alpha) <= 2500
  );
}

function matchPptColor(colorObj, category, themeColors = DEFAULT_THEME_COLORS, clrMap = DEFAULT_CLR_MAP) {
  if (!colorObj) return false;
  const resolved = resolveColorRgba(colorObj, themeColors, clrMap);
  if (!resolved) return false;
  const { h, s, l } = rgbToHsl(resolved.r, resolved.g, resolved.b);

  if (category === 'white') {
    return l >= 93;
  }
  if (category === 'black') {
    return l <= 15;
  }
  if (category === 'red') {
    return s >= 45 && l >= 20 && l <= 65 && (h <= 18 || h >= 340);
  }
  if (category === 'gray') {
    return s <= 18 && l >= 18 && l <= 92;
  }
  if (category === 'lightgray') {
    return s <= 18 && l >= 60 && l <= 96;
  }
  if (category === 'darkgray') {
    return s <= 18 && l >= 15 && l <= 70;
  }
  if (category === 'lightgreen') {
    return s >= 15 && l >= 40 && l <= 96 && h >= 65 && h <= 165;
  }
  if (category === 'light') {
    return l >= 72 && l < 99.5;
  }
  return false;
}

function extractAttrPair(tagXml, a1, a2) {
  if (!tagXml) return null;
  const m1 = tagXml.match(new RegExp(`\\b${a1}="(-?\\d+)"`, 'i'));
  const m2 = tagXml.match(new RegExp(`\\b${a2}="(-?\\d+)"`, 'i'));
  if (!m1 || !m2) return null;
  return [Number(m1[1]), Number(m2[1])];
}

function collectGroupTransforms(xml) {
  // Megkeresi a <p:grpSp> ... </p:grpSp> blokkok pozícióit (egymásba ágyazást is kezelve) és xfrm adataikat
  const groups = [];
  const stack = [];
  const tokenRe = /<p:grpSp\b[^>]*>|<\/p:grpSp>/gi;
  let tm;
  while ((tm = tokenRe.exec(xml)) !== null) {
    if (tm[0].startsWith('</')) {
      const open = stack.pop();
      if (open) {
        open.end = tm.index + tm[0].length;
        groups.push(open);
      }
    } else {
      stack.push({ start: tm.index, end: xml.length });
    }
  }
  return groups.map((g) => {
    const grpPrMatch = xml.slice(g.start, Math.min(g.end, g.start + 1500)).match(/<p:grpSpPr\b[\s\S]*?<\/p:grpSpPr>/i);
    if (!grpPrMatch) return null;
    const xfrm = (grpPrMatch[0].match(/<a:xfrm\b[\s\S]*?<\/a:xfrm>/i) || [''])[0];
    const off = extractAttrPair((xfrm.match(/<a:off\b[^>]*>/i) || [''])[0], 'x', 'y');
    const ext = extractAttrPair((xfrm.match(/<a:ext\b[^>]*>/i) || [''])[0], 'cx', 'cy');
    const chOff = extractAttrPair((xfrm.match(/<a:chOff\b[^>]*>/i) || [''])[0], 'x', 'y');
    const chExt = extractAttrPair((xfrm.match(/<a:chExt\b[^>]*>/i) || [''])[0], 'cx', 'cy');
    if (!off || !ext || !chOff || !chExt || chExt[0] <= 0 || chExt[1] <= 0) return null;
    return { start: g.start, end: g.end, off, ext, chOff, chExt };
  }).filter(Boolean);
}

function applyGroupTransforms(pos, x, y, cx, cy, groupTransforms) {
  if (x == null || y == null || cx == null || cy == null) return { x, y, cx, cy };
  // Belsőtől kifelé alkalmazzuk a befoglaló csoport-transzformációkat
  const enclosing = groupTransforms
    .filter((g) => g.start < pos && pos < g.end)
    .sort((a, b) => (a.end - a.start) - (b.end - b.start));
  let nx = x, ny = y, ncx = cx, ncy = cy;
  for (const g of enclosing) {
    nx = Math.round(g.off[0] + ((nx - g.chOff[0]) * g.ext[0]) / g.chExt[0]);
    ny = Math.round(g.off[1] + ((ny - g.chOff[1]) * g.ext[1]) / g.chExt[1]);
    ncx = Math.round((ncx * g.ext[0]) / g.chExt[0]);
    ncy = Math.round((ncy * g.ext[1]) / g.chExt[1]);
  }
  return { x: nx, y: ny, cx: ncx, cy: ncy };
}

function analyzePngPixels(buf, width, height, colorType, bitDepth) {
  // Valódi PNG IDAT kibontás + sor-unfilter: átlátszó/fedő pixelek aránya és színváltozatosság (egyszínű hamis kép ellen)
  if (bitDepth !== 8 || ![2, 4, 6].includes(colorType) || width * height > 4000000) {
    return { hasRealTransparency: false, hasOpaqueSubject: true, isSolidColor: false };
  }
  let o = 8;
  const idats = [];
  while (o + 12 <= buf.length) {
    const l = buf.readUInt32BE(o);
    const t = buf.slice(o + 4, o + 8).toString('ascii');
    if (o + 12 + l > buf.length) break;
    if (t === 'IDAT' && l > 0) idats.push(buf.slice(o + 8, o + 8 + l));
    if (t === 'IEND') break;
    o += 12 + l;
  }
  if (idats.length === 0) return { hasRealTransparency: false, hasOpaqueSubject: false, isSolidColor: true };
  let raw;
  try {
    raw = zlib.inflateSync(Buffer.concat(idats));
  } catch {
    return { hasRealTransparency: false, hasOpaqueSubject: false, isSolidColor: true };
  }
  const bpp = colorType === 6 ? 4 : colorType === 4 ? 2 : 3;
  const hasAlphaChan = colorType === 6 || colorType === 4;
  const stride = width * bpp;
  if (raw.length < height * (1 + stride)) {
    return { hasRealTransparency: false, hasOpaqueSubject: false, isSolidColor: true };
  }
  let transp = 0;
  let opaque = 0;
  const colorBuckets = new Set();
  const sampleStep = Math.max(1, Math.floor((width * height) / 16000));
  let prev = Buffer.alloc(stride);
  let pxIdx = 0;
  for (let y = 0; y < height; y++) {
    const rowOff = y * (1 + stride);
    const filter = raw[rowOff];
    const cur = Buffer.alloc(stride);
    for (let i = 0; i < stride; i++) {
      const x = raw[rowOff + 1 + i];
      const a = i >= bpp ? cur[i - bpp] : 0;
      const u = prev[i];
      const c = i >= bpp ? prev[i - bpp] : 0;
      let v = x;
      if (filter === 1) v = (x + a) & 255;
      else if (filter === 2) v = (x + u) & 255;
      else if (filter === 3) v = (x + ((a + u) >> 1)) & 255;
      else if (filter === 4) {
        const p = a + u - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - u);
        const pc = Math.abs(p - c);
        v = (x + (pa <= pb && pa <= pc ? a : pb <= pc ? u : c)) & 255;
      }
      cur[i] = v;
    }
    for (let x = 0; x < width; x++) {
      const base = x * bpp;
      const al = hasAlphaChan ? cur[base + bpp - 1] : 255;
      if (al < 200) {
        transp += 1;
      } else {
        opaque += 1;
        if (pxIdx % sampleStep === 0 && colorBuckets.size < 32) {
          const r = cur[base] >> 4;
          const g = bpp >= 3 ? (cur[base + 1] >> 4) : r;
          const b = bpp >= 3 ? (cur[base + 2] >> 4) : r;
          colorBuckets.add((r << 8) | (g << 4) | b);
        }
      }
      pxIdx += 1;
    }
    prev = cur;
  }
  const total = width * height;
  const transpRatio = total > 0 ? transp / total : 0;
  const opaqueRatio = total > 0 ? opaque / total : 0;
  return {
    hasRealTransparency: hasAlphaChan && transpRatio >= 0.05,
    hasOpaqueSubject: opaqueRatio >= 0.03,
    isSolidColor: colorBuckets.size <= 2,
  };
}

function parseMediaMeta(buf) {
  const hash = crypto.createHash('sha1').update(buf).digest('hex').slice(0, 12);
  let width = null;
  let height = null;
  let hasAlpha = false;
  let hasRealTransparency = false;
  let hasOpaqueSubject = true;
  let isSolidColor = false;
  // PNG méret + alfa-csatorna + valódi átlátszó pixelek és színváltozatosság
  if (
    buf.length >= 26 &&
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
    buf.slice(12, 16).toString('ascii') === 'IHDR'
  ) {
    width = buf.readUInt32BE(16);
    height = buf.readUInt32BE(20);
    const bitDepth = buf[24];
    const colorType = buf[25];
    hasAlpha = colorType === 4 || colorType === 6 || buf.indexOf(Buffer.from('tRNS', 'ascii')) !== -1;
    const px = analyzePngPixels(buf, width, height, colorType, bitDepth);
    hasRealTransparency = px.hasRealTransparency;
    hasOpaqueSubject = px.hasOpaqueSubject;
    isSolidColor = px.isSolidColor;
  } else if (buf.length >= 16 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    // JPEG SOF méret
    let o = 2;
    const sofSet = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
    while (o + 1 < buf.length) {
      if (buf[o] !== 0xff) break;
      while (o < buf.length && buf[o] === 0xff) o += 1;
      if (o >= buf.length) break;
      const m = buf[o++];
      if (m === 0xd9 || m === 0xda) break;
      if (m === 0x01 || (m >= 0xd0 && m <= 0xd7)) continue;
      if (o + 2 > buf.length) break;
      const l = buf.readUInt16BE(o);
      if (l < 2 || o + l > buf.length) break;
      if (sofSet.has(m) && l >= 7) {
        height = buf.readUInt16BE(o + 3);
        width = buf.readUInt16BE(o + 5);
        break;
      }
      o += l;
    }
  }
  // 5-P09: Metaadat-független (COM / APPn nélküli) képadat-lenyomat JPEG fájlokhoz
  let pixelHash = hash;
  if (buf.length >= 16 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    const hImg = crypto.createHash('sha1');
    let p = 2;
    let hashedAny = false;
    while (p + 1 < buf.length) {
      if (buf[p] !== 0xff) break;
      while (p < buf.length && buf[p] === 0xff) p += 1;
      if (p >= buf.length) break;
      const m = buf[p++];
      if (m === 0xd9) break;
      if (m === 0x01 || (m >= 0xd0 && m <= 0xd7)) continue;
      if (m === 0xda) {
        // SOS és a teljes tömörített képadat EOI-ig
        hImg.update(buf.slice(p - 2));
        hashedAny = true;
        break;
      }
      if (p + 2 > buf.length) break;
      const l = buf.readUInt16BE(p);
      if (l < 2 || p + l > buf.length) break;
      // Kihagyjuk a COM (0xFE) és APP0..APP15 (0xE0..0xEF) metaadat-szegmenseket
      if (m !== 0xfe && !(m >= 0xe0 && m <= 0xef)) {
        hImg.update(buf.slice(p - 2, p + l));
        hashedAny = true;
      }
      p += l;
    }
    if (hashedAny) pixelHash = hImg.digest('hex').slice(0, 12);
  }
  return { hash, pixelHash, width, height, hasAlpha, hasRealTransparency, hasOpaqueSubject, isSolidColor };
}

function computeVisibility(x, y, cx, cy, slideW, slideH, rotDeg = 0) {
  if (x == null || y == null || cx == null || cy == null || cx <= 0 || cy <= 0) {
    return { visW: 0, visH: 0, slideCoverage: 0, selfVisibleRatio: null, isOnSlide: true };
  }
  let effX = x;
  let effY = y;
  let effCx = cx;
  let effCy = cy;
  if (rotDeg && Math.abs(rotDeg % 360) > 0.5) {
    const rad = (rotDeg * Math.PI) / 180;
    const cos = Math.abs(Math.cos(rad));
    const sin = Math.abs(Math.sin(rad));
    const centerX = x + cx / 2;
    const centerY = y + cy / 2;
    effCx = cx * cos + cy * sin;
    effCy = cx * sin + cy * cos;
    effX = centerX - effCx / 2;
    effY = centerY - effCy / 2;
  }
  const x0 = Math.max(0, effX);
  const y0 = Math.max(0, effY);
  const x1 = Math.min(slideW, effX + effCx);
  const y1 = Math.min(slideH, effY + effCy);
  const visW = Math.max(0, x1 - x0);
  const visH = Math.max(0, y1 - y0);
  const visArea = visW * visH;
  const slideCoverage = slideW > 0 && slideH > 0 ? visArea / (slideW * slideH) : 0;
  const selfVisibleRatio = effCx > 0 && effCy > 0 ? visArea / (effCx * effCy) : 0;
  return { visW, visH, slideCoverage, selfVisibleRatio, isOnSlide: selfVisibleRatio >= 0.5 };
}

function colorSignature(colorObj, themeColors = DEFAULT_THEME_COLORS, clrMap = DEFAULT_CLR_MAP) {
  if (!colorObj) return '';
  const r = resolveColorRgba(colorObj, themeColors, clrMap);
  if (r) return `RGBA:${r.r},${r.g},${r.b},${Math.round(r.alpha / 1000)}`;
  return `${colorObj.isScheme ? 'S' : 'R'}:${colorObj.val}:${colorObj.lumMod ?? ''}:${colorObj.lumOff ?? ''}:${colorObj.alpha ?? 100000}`;
}

async function parseRelsForPart(zip, partPath) {
  const map = {};
  if (!partPath) return map;
  const dir = partPath.includes('/') ? partPath.slice(0, partPath.lastIndexOf('/')) : '';
  const base = partPath.includes('/') ? partPath.slice(partPath.lastIndexOf('/') + 1) : partPath;
  const relPath = dir ? `${dir}/_rels/${base}.rels` : `_rels/${base}.rels`;
  const f = zip.file(relPath);
  if (!f) return map;
  const relXml = await f.async('string');
  for (const m of relXml.matchAll(/<Relationship\b([^>]*?)\/>/gi)) {
    const id = (m[1].match(/\bId="([^"]+)"/i) || [])[1];
    const type = (m[1].match(/\bType="([^"]+)"/i) || [])[1] || '';
    const tgt = (m[1].match(/\bTarget="([^"]+)"/i) || [])[1];
    if (id && tgt) {
      map[id] = { type, path: resolveZipPath(dir, tgt) };
    }
  }
  return map;
}

function parseRPrBlock(rPrXml, themeFonts) {
  if (!rPrXml) return { font: null, sizePt: null, color: null };
  const szM = rPrXml.match(/\bsz="(\d+)"/i);
  const sizePt = szM ? Number(szM[1]) / 100 : null;
  const latM = rPrXml.match(/<a:latin\b[^>]*typeface="([^"]+)"/i);
  let font = latM ? latM[1] : null;
  if (font === '+mj-lt') font = (themeFonts && themeFonts.major) || null;
  else if (font === '+mn-lt') font = (themeFonts && themeFonts.minor) || null;
  else if (font && font.startsWith('+')) font = null;
  const fillM = rPrXml.match(/<a:solidFill\b[\s\S]*?<\/a:solidFill>/i);
  const color = fillM ? parseColorFromBlock(fillM[0]) : null;
  return { font, sizePt, color };
}

function mergeTextStyle(...styles) {
  const out = { font: null, sizePt: null, color: null };
  for (const st of styles) {
    if (!st) continue;
    if (st.font) out.font = st.font;
    if (st.sizePt != null) out.sizePt = st.sizePt;
    if (st.color) out.color = st.color;
  }
  return out;
}

function extractPlaceholderDefaults(xml, themeFonts) {
  const byPh = {};
  if (!xml) return byPh;
  for (const sm of xml.matchAll(/<p:sp\b[\s\S]*?<\/p:sp>/gi)) {
    const blk = sm[0];
    const phType = ((blk.match(/<p:ph[^>]*type="([^"]+)"/i) || [])[1] || '').toLowerCase();
    if (!phType) continue;
    const defRPr = (blk.match(/<a:lvl1pPr\b[\s\S]*?<\/a:lvl1pPr>/i) || blk.match(/<a:defRPr\b[^>]*\/>|<a:defRPr\b[^>]*>[\s\S]*?<\/a:defRPr>/i) || [''])[0];
    const rPr = (defRPr.match(/<a:defRPr\b[^>]*\/>|<a:defRPr\b[^>]*>[\s\S]*?<\/a:defRPr>/i) || [''])[0];
    byPh[phType] = parseRPrBlock(rPr, themeFonts);
  }
  return byPh;
}

function parseThemeInfo(themeXml) {
  const colors = { ...DEFAULT_THEME_COLORS };
  const fonts = { major: 'Calibri Light', minor: 'Calibri' };
  if (!themeXml) return { colors, fonts };
  const clrScheme = (themeXml.match(/<a:clrScheme\b[\s\S]*?<\/a:clrScheme>/i) || [''])[0];
  if (clrScheme) {
    for (const key of Object.keys(DEFAULT_THEME_COLORS)) {
      const m = clrScheme.match(new RegExp(`<a:${key}\\b[^>]*>([\\s\\S]*?)<\\/a:${key}>`, 'i'));
      if (!m) continue;
      const srgb = m[1].match(/<a:srgbClr\b[^>]*val="([0-9A-Fa-f]{6})"/i);
      const sys = m[1].match(/<a:sysClr\b[^>]*lastClr="([0-9A-Fa-f]{6})"/i);
      if (srgb) colors[key] = srgb[1].toUpperCase();
      else if (sys) colors[key] = sys[1].toUpperCase();
    }
  }
  const majBlock = (themeXml.match(/<a:majorFont\b[\s\S]*?<\/a:majorFont>/i) || [''])[0];
  const minBlock = (themeXml.match(/<a:minorFont\b[\s\S]*?<\/a:minorFont>/i) || [''])[0];
  const majLat = (majBlock.match(/<a:latin\b[^>]*typeface="([^"]+)"/i) || [])[1];
  const minLat = (minBlock.match(/<a:latin\b[^>]*typeface="([^"]+)"/i) || [])[1];
  if (majLat) fonts.major = majLat;
  if (minLat) fonts.minor = minLat;
  return { colors, fonts };
}

function parseMasterTxStyles(masterXml, themeFonts) {
  const out = { title: null, body: null, other: null };
  if (!masterXml) return out;
  const txStyles = (masterXml.match(/<p:txStyles\b[\s\S]*?<\/p:txStyles>/i) || [''])[0];
  if (!txStyles) return out;
  for (const [k, tag] of [['title', 'p:titleStyle'], ['body', 'p:bodyStyle'], ['other', 'p:otherStyle']]) {
    const blk = (txStyles.match(new RegExp(`<${tag}\\b[\\s\\S]*?<\\/${tag}>`, 'i')) || [''])[0];
    const lvl1 = (blk.match(/<a:lvl1pPr\b[\s\S]*?<\/a:lvl1pPr>/i) || [''])[0];
    const defRPr = (lvl1.match(/<a:defRPr\b[^>]*\/>|<a:defRPr\b[^>]*>[\s\S]*?<\/a:defRPr>/i) || [''])[0];
    out[k] = parseRPrBlock(defRPr, themeFonts);
  }
  return out;
}

async function parsePptx(buffer) {
  const zip = await JSZip.loadAsync(buffer);
  const presFile = zip.file('ppt/presentation.xml');
  if (!presFile) throw new Error('Érvénytelen PowerPoint (.pptx) fájl: hiányzik a ppt/presentation.xml.');
  const presXml = await presFile.async('string');

  const sldSz = presXml.match(/<p:sldSz\b[^>]*cx="(\d+)"[^>]*cy="(\d+)"/i);
  const slideWidthEmu = sldSz ? Number(sldSz[1]) : 12192000;
  const slideHeightEmu = sldSz ? Number(sldSz[2]) : 6858000;

  // Média SHA-1 lenyomatok, pixelméretek és alfa-csatorna
  const mediaByPath = {};
  for (const fname of Object.keys(zip.files)) {
    if (/^ppt\/media\//i.test(fname) && !zip.files[fname].dir) {
      const mb = await zip.file(fname).async('nodebuffer');
      mediaByPath[fname.toLowerCase()] = parseMediaMeta(mb);
    }
  }

  // Alapértelmezett (tartalék) téma és mesterdia útvonalak
  const fallbackThemePath = Object.keys(zip.files).find((f) => /^ppt\/theme\/theme\d*\.xml$/i.test(f)) || '';
  const fallbackMasterPath = Object.keys(zip.files).find((f) => /^ppt\/slideMasters\/slideMaster\d*\.xml$/i.test(f)) || '';
  const themeCache = new Map();
  const masterCache = new Map();

  async function loadThemeByPath(themePath) {
    const key = themePath || fallbackThemePath || '__default__';
    if (themeCache.has(key)) return themeCache.get(key);
    const tXml = key !== '__default__' && zip.file(key) ? await zip.file(key).async('string') : '';
    const info = parseThemeInfo(tXml);
    themeCache.set(key, info);
    return info;
  }

  async function loadMasterByPath(masterPath) {
    const key = masterPath || fallbackMasterPath || '__default__';
    if (masterCache.has(key)) return masterCache.get(key);
    const mXml = key !== '__default__' && zip.file(key) ? await zip.file(key).async('string') : '';
    const mRels = key !== '__default__' ? await parseRelsForPart(zip, key) : {};
    const themeRel = Object.values(mRels).find((r) => /\/theme$/i.test(r.type) || /ppt\/theme\//i.test(r.path));
    const themeInfo = await loadThemeByPath(themeRel ? themeRel.path : fallbackThemePath);
    const bgM = mXml.match(/<(?:\w+:)?bg\b[\s\S]*?<\/(?:\w+:)?bg>/i);
    const masterInfo = {
      themeColors: themeInfo.colors,
      themeFonts: themeInfo.fonts,
      txStyles: parseMasterTxStyles(mXml, themeInfo.fonts),
      phDefaults: extractPlaceholderDefaults(mXml, themeInfo.fonts),
      bgColor: bgM ? parseColorFromBlock(bgM[0]) : null,
      clrMap: parseClrMap(mXml) || {},
    };
    masterCache.set(key, masterInfo);
    return masterInfo;
  }

  const defaultMasterInfo = await loadMasterByPath(fallbackMasterPath);
  const themeColors = defaultMasterInfo.themeColors;
  const themeFonts = defaultMasterInfo.themeFonts;

  // Diák sorrendje a presentation.xml + presentation.xml.rels alapján
  const presRelsFile = zip.file('ppt/_rels/presentation.xml.rels');
  const presRelMap = {};
  if (presRelsFile) {
    const relXml = await presRelsFile.async('string');
    for (const m of relXml.matchAll(/<Relationship\b([^>]*?)\/>/gi)) {
      const id = (m[1].match(/\bId="([^"]+)"/i) || [])[1];
      const tgt = (m[1].match(/\bTarget="([^"]+)"/i) || [])[1];
      if (id && tgt) presRelMap[id] = resolveZipPath('ppt', tgt);
    }
  }

  const orderedSlidePaths = [];
  let missingSlideRelCount = 0;
  for (const m of presXml.matchAll(/<(?:\w+:)?sldId\b[^>]*r:id="([^"]+)"/gi)) {
    const sp = presRelMap[m[1]];
    if (sp && zip.file(sp)) orderedSlidePaths.push(sp);
    else missingSlideRelCount += 1;
  }
  if (orderedSlidePaths.length === 0) {
    Object.keys(zip.files)
      .filter((f) => /^ppt\/slides\/slide\d+\.xml$/i.test(f))
      .sort((a, b) => Number(a.match(/slide(\d+)/)[1]) - Number(b.match(/slide(\d+)/)[1]))
      .forEach((f) => orderedSlidePaths.push(f));
  }

  const slides = [];
  for (let sIdx = 0; sIdx < orderedSlidePaths.length; sIdx++) {
    const sf = orderedSlidePaths[sIdx];
    const xml = await zip.file(sf).async('string');
    const isHidden = /<(?:\w+:)?sld\b[^>]*\bshow="0"/i.test(xml);
    const relMap = await parseRelsForPart(zip, sf);
    let layoutPath = '';
    let layoutName = '';
    let layoutType = '';
    let layoutPlaceholderCount = null;
    let layoutHasCtrTitle = false;
    let layoutBgColor = null;
    let layoutClrMapOvr = null;
    let layoutXml = '';

    const layoutRel = Object.values(relMap).find((r) => /slideLayout/i.test(r.type) && zip.file(r.path));
    if (layoutRel) {
      layoutPath = layoutRel.path;
      layoutXml = await zip.file(layoutPath).async('string');
      layoutName = decodeXmlEntities((layoutXml.match(/<(?:\w+:)?cSld[^>]*name="([^"]+)"/i) || [])[1] || '');
      layoutType = ((layoutXml.match(/<(?:\w+:)?sldLayout\b[^>]*\btype="([^"]+)"/i) || [])[1] || '').toLowerCase();
      const phTypes = [...layoutXml.matchAll(/<(?:\w+:)?ph\b([^>]*?)(?:\/>|>)/gi)].map((pm) => {
        const tm = pm[1].match(/\btype="([^"]+)"/i);
        return tm ? tm[1].toLowerCase() : 'body';
      });
      const contentPhs = phTypes.filter((pt) => !['ftr', 'dt', 'sldnum'].includes(pt));
      layoutPlaceholderCount = contentPhs.length;
      layoutHasCtrTitle = contentPhs.includes('ctrtitle') || contentPhs.includes('title');
      const lBgMatch = layoutXml.match(/<(?:\w+:)?bg\b[\s\S]*?<\/(?:\w+:)?bg>/i);
      layoutBgColor = lBgMatch ? parseColorFromBlock(lBgMatch[0]) : null;
      layoutClrMapOvr = parseClrMap(layoutXml);
    }

    // 5-P02 & 5-P11: Diánkénti slideLayout -> slideMaster -> theme kapcsolatlánc feloldása
    const layoutRels = layoutPath ? await parseRelsForPart(zip, layoutPath) : {};
    const masterRel = Object.values(layoutRels).find((r) => /slideMaster/i.test(r.type) && zip.file(r.path));
    const slideMaster = await loadMasterByPath(masterRel ? masterRel.path : fallbackMasterPath);
    const slideThemeColors = slideMaster.themeColors;
    const slideThemeFonts = slideMaster.themeFonts;
    const masterTxStyles = slideMaster.txStyles;
    const masterPhDefaults = slideMaster.phDefaults;
    const masterBgColor = slideMaster.bgColor;
    const layoutPhDefaults = layoutXml ? extractPlaceholderDefaults(layoutXml, slideThemeFonts) : {};
    const slideClrMapOvr = parseClrMap(xml);
    const slideClrMap = {
      ...DEFAULT_CLR_MAP,
      ...(slideMaster.clrMap || {}),
      ...(layoutClrMapOvr || {}),
      ...(slideClrMapOvr || {}),
    };

    // Dia háttér (saját <p:bg>, hiányában elrendezésből vagy mesterdiából örökölt)
    const bgMatch = xml.match(/<p:bg\b[\s\S]*?<\/p:bg>/i);
    const ownBgColor = bgMatch ? parseColorFromBlock(bgMatch[0]) : null;
    const bgColor = ownBgColor || layoutBgColor || masterBgColor;
    const bgSig = colorSignature(bgColor, slideThemeColors, slideClrMap);

    // Képek és alakzatok dokumentumbeli rétegrenddel (orderIndex) és csoport-transzformációval
    const groupTransforms = collectGroupTransforms(xml);
    const pictures = [];
    const shapes = [];
    const elemMatches = [...xml.matchAll(/<(p:pic|p:sp)\b[\s\S]*?<\/\1>/gi)];

    elemMatches.forEach((m, orderIndex) => {
      const tag = m[1].toLowerCase();
      const block = m[0];
      const id = (block.match(/<p:cNvPr[^>]*id="(\d+)"/i) || [])[1] || '';
      const xfrmBlock = (block.match(/<a:xfrm\b[\s\S]*?<\/a:xfrm>/i) || [''])[0];
      const rotMatch = xfrmBlock.match(/<a:xfrm\b[^>]*\brot="(-?\d+)"/i);
      const rotDeg = rotMatch ? Number(rotMatch[1]) / 60000 : 0;
      const offPair = extractAttrPair((xfrmBlock.match(/<a:off\b[^>]*>/i) || [''])[0], 'x', 'y');
      const extPair = extractAttrPair((xfrmBlock.match(/<a:ext\b[^>]*>/i) || [''])[0], 'cx', 'cy');
      const transformed = applyGroupTransforms(
        m.index,
        offPair ? offPair[0] : null,
        offPair ? offPair[1] : null,
        extPair ? extPair[0] : null,
        extPair ? extPair[1] : null,
        groupTransforms
      );
      const { x, y, cx, cy } = transformed;

      if (tag === 'p:pic') {
        const embeds = [...block.matchAll(/r:embed="(rId\d+)"/gi)].map((e) => e[1]);
        const mediaMetas = embeds
          .map((rid) => relMap[rid] && mediaByPath[relMap[rid].path.toLowerCase()])
          .filter(Boolean);
        const mediaHashes = mediaMetas.map((mm) => mm.hash);
        const mediaPixelHashes = mediaMetas.map((mm) => mm.pixelHash || mm.hash);
        const mediaDims = mediaMetas
          .filter((mm) => mm.width && mm.height)
          .map((mm) => ({ width: mm.width, height: mm.height }));
        const hasAlphaMedia = mediaMetas.some((mm) => mm.hasAlpha);
        const hasRealTransparency = mediaMetas.some((mm) => mm.hasRealTransparency && mm.hasOpaqueSubject);
        const rasterMetas = mediaMetas.filter((mm) => mm.width && mm.height);
        const isSolidColorMedia = rasterMetas.length > 0 && rasterMetas.every((mm) => mm.isSolidColor);
        const hasBgEffectXml = /imgEffect|backgroundRemoval/i.test(block);
        // 5-F05: valódi átlátszó háttér + látható madár (vagy explicit backgroundRemoval effektus XML + nem egyszínű fedő PNG)
        const hasBgRemoval = hasRealTransparency || (hasBgEffectXml && !isSolidColorMedia && hasAlphaMedia);
        const vis = computeVisibility(x, y, cx, cy, slideWidthEmu, slideHeightEmu, rotDeg);
        const centerX = x != null && cx != null ? x + cx / 2 : null;
        const side = !vis.isOnSlide
          ? 'outside'
          : centerX == null
            ? 'unknown'
            : centerX < slideWidthEmu * 0.45
              ? 'left'
              : centerX > slideWidthEmu * 0.55
                ? 'right'
                : 'center';
        const coversSlide = vis.slideCoverage >= 0.94;
        const fillsHeight = vis.isOnSlide && vis.visH >= slideHeightEmu * 0.92;
        pictures.push({
          id,
          orderIndex,
          x,
          y,
          cx,
          cy,
          rotDeg,
          isOnSlide: vis.isOnSlide,
          slideCoverage: vis.slideCoverage,
          selfVisibleRatio: vis.selfVisibleRatio,
          mediaHashes,
          mediaPixelHashes,
          mediaDims,
          hasAlphaMedia,
          hasRealTransparency,
          isSolidColorMedia,
          hasBgRemoval,
          side,
          coversSlide,
          fillsHeight,
        });
      } else {
        const phType = (block.match(/<p:ph[^>]*type="([^"]+)"/i) || [])[1] || '';
        const prst = (block.match(/<a:prstGeom[^>]*prst="([^"]+)"/i) || [])[1] || '';
        const spPr = (block.match(/<p:spPr\b[\s\S]*?<\/p:spPr>/i) || [''])[0];
        const ln = (spPr.match(/<a:ln\b[\s\S]*?<\/a:ln>/i) || [''])[0];
        const lnW = (ln.match(/\bw="(\d+)"/i) || [])[1];
        const lnWidthPt = lnW ? Math.round((Number(lnW) / 12700) * 10) / 10 : null;
        const lnNoFill = /<a:noFill\b/i.test(ln);
        const lnColor = parseColorFromBlock(ln);
        const spPrNoLn = spPr.replace(/<a:ln\b[\s\S]*?<\/a:ln>/gi, '');
        const noFill = /<a:noFill\b/i.test(spPrNoLn);
        const fillBlock = (spPrNoLn.match(/<a:solidFill\b[\s\S]*?<\/a:solidFill>/i) || [''])[0];
        const fillColor = parseColorFromBlock(fillBlock);

        const text = [...block.matchAll(/<a:t\b[^>]*>([\s\S]*?)<\/a:t>/g)].map((t) => decodeXmlEntities(t[1])).join('').trim();
        // 5-P02: Tényleges nem-üres szövegfutások (<a:r>) formázása az öröklési lánc (mester -> layout -> shape -> bekezdés -> futás) alapján, endParaRPr nélkül!
        const phKey = phType.toLowerCase();
        const masterTxRole = (phKey === 'title' || phKey === 'ctrtitle')
          ? masterTxStyles.title
          : (phKey === 'subtitle' || phKey === 'body')
            ? masterTxStyles.body
            : masterTxStyles.other;
        const lstStyleXml = (block.match(/<a:lstStyle\b[\s\S]*?<\/a:lstStyle>/i) || [''])[0];
        const lstLvl1 = (lstStyleXml.match(/<a:lvl1pPr\b[\s\S]*?<\/a:lvl1pPr>/i) || [''])[0];
        const lstDefRPr = parseRPrBlock((lstLvl1.match(/<a:defRPr\b[^>]*\/>|<a:defRPr\b[^>]*>[\s\S]*?<\/a:defRPr>/i) || [''])[0], slideThemeFonts);
        const shapeBaseStyle = mergeTextStyle(
          { font: slideThemeFonts.minor, sizePt: null, color: { isScheme: true, val: 'tx1', alpha: 100000, lumMod: null, lumOff: null, tint: null, shade: null } },
          masterTxRole,
          phKey ? masterPhDefaults[phKey] : null,
          phKey ? layoutPhDefaults[phKey] : null,
          lstDefRPr
        );

        const textRuns = [];
        const txBody = (block.match(/<p:txBody\b[\s\S]*?<\/p:txBody>/i) || [''])[0];
        for (const pm of txBody.matchAll(/<a:p\b[\s\S]*?<\/a:p>/gi)) {
          const pXml = pm[0];
          const pPrXml = (pXml.match(/<a:pPr\b[\s\S]*?<\/a:pPr>/i) || [''])[0];
          const pDefRPr = parseRPrBlock((pPrXml.match(/<a:defRPr\b[^>]*\/>|<a:defRPr\b[^>]*>[\s\S]*?<\/a:defRPr>/i) || [''])[0], slideThemeFonts);
          const paraBaseStyle = mergeTextStyle(shapeBaseStyle, pDefRPr);
          for (const rm of pXml.matchAll(/<a:r\b[\s\S]*?<\/a:r>/gi)) {
            const rXml = rm[0];
            const runText = [...rXml.matchAll(/<a:t\b[^>]*>([\s\S]*?)<\/a:t>/g)].map((t) => decodeXmlEntities(t[1])).join('');
            if (!runText.trim()) continue;
            const rPrXml = (rXml.match(/<a:rPr\b[^>]*\/>|<a:rPr\b[^>]*>[\s\S]*?<\/a:rPr>/i) || [''])[0];
            const runStyle = mergeTextStyle(paraBaseStyle, parseRPrBlock(rPrXml, slideThemeFonts));
            textRuns.push({
              text: runText,
              font: runStyle.font,
              sizePt: runStyle.sizePt,
              textColor: runStyle.color,
            });
          }
        }
        const fonts = [...new Set(textRuns.map((r) => r.font).filter(Boolean))];
        const sizesPt = [...new Set(textRuns.map((r) => r.sizePt).filter((v) => v != null))];
        const textColors = textRuns.map((r) => r.textColor).filter(Boolean);
        const isCircle = prst === 'ellipse' && cx != null && cy != null && Math.abs(cx - cy) <= Math.max(cx, cy) * 0.08;
        const vis = computeVisibility(x, y, cx, cy, slideWidthEmu, slideHeightEmu);
        const centerX = x != null && cx != null ? x + cx / 2 : null;
        const side = !vis.isOnSlide
          ? 'outside'
          : centerX == null
            ? 'unknown'
            : centerX < slideWidthEmu * 0.45
              ? 'left'
              : centerX > slideWidthEmu * 0.55
                ? 'right'
                : 'center';

        shapes.push({
          id,
          orderIndex,
          phType,
          prst,
          x,
          y,
          cx,
          cy,
          isOnSlide: vis.isOnSlide,
          selfVisibleRatio: vis.selfVisibleRatio,
          side,
          isCircle,
          noFill,
          fillColor,
          lnWidthPt,
          lnNoFill,
          lnColor,
          text,
          textRuns,
          fonts,
          sizesPt,
          textColors,
        });
      }
    });

    // Animációk (<p:timing>) sorrendben, valós legnagyobb durMs-sel
    const animations = [];
    const timingMatch = xml.match(/<p:timing\b[\s\S]*?<\/p:timing>/i);
    if (timingMatch) {
      const tXml = timingMatch[0];
      const blocks = tXml.split(/(?=<p:cTn\b[^>]*\bpresetID=)/i).slice(1);
      for (const blk of blocks) {
        const head = (blk.match(/^<p:cTn\b[^>]*>/i) || [''])[0];
        const presetIdM = head.match(/\bpresetID="(\d+)"/i);
        const presetClassM = head.match(/\bpresetClass="([^"]+)"/i);
        const presetSubM = head.match(/\bpresetSubtype="(\d+)"/i);
        if (!presetIdM || !presetClassM || !presetSubM) continue;
        const durs = [...blk.matchAll(/\bdur="(\d+)"/gi)].map((d) => Number(d[1])).filter(Number.isFinite);
        const durMs = durs.length > 0 ? Math.max(...durs) : null;
        const targetSpId = (blk.match(/<p:spTgt[^>]*spid="(\d+)"/i) || [])[1] || '';
        const isPic = pictures.some((p) => p.id === targetSpId);
        const targetShape = shapes.find((s) => s.id === targetSpId) || null;
        animations.push({
          presetId: Number(presetIdM[1]),
          presetClass: presetClassM[1],
          presetSubtype: Number(presetSubM[1]),
          durMs,
          targetSpId,
          targetKind: isPic ? 'pic' : 'shape',
          targetText: targetShape ? targetShape.text : '',
          targetSide: targetShape ? targetShape.side : 'unknown',
        });
      }
    }

    slides.push({
      index: sIdx,
      isHidden,
      layoutName,
      layoutType,
      layoutPlaceholderCount,
      layoutHasCtrTitle,
      themeColors: slideThemeColors,
      themeFonts: slideThemeFonts,
      clrMap: slideClrMap,
      bgColor,
      bgSig,
      pictures,
      shapes,
      animations,
    });
  }

  return {
    slideWidthEmu,
    slideHeightEmu,
    slideCount: slides.length,
    hiddenSlideCount: slides.filter((s) => s.isHidden).length,
    missingSlideRelCount,
    themeColors,
    themeFonts,
    slides,
  };
}

module.exports = {
  parsePptx,
  parseMediaMeta,
  matchPptColor,
  resolveColorRgba,
  colorsVisuallyEqual,
};
