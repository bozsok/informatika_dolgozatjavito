const crypto = require('crypto');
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
  return {
    isScheme,
    val: rawVal,
    alpha: alphaM ? Number(alphaM[1]) : 100000,
    lumMod: lumModM ? Number(lumModM[1]) : null,
    lumOff: lumOffM ? Number(lumOffM[1]) : null,
  };
}

function matchPptColor(colorObj, category) {
  if (!colorObj) return false;
  const v = String(colorObj.val || '').toLowerCase();
  const lm = colorObj.lumMod;

  if (category === 'white') {
    if (colorObj.isScheme) return (v === 'bg1' || v === 'lt1') && (lm == null || lm >= 95000);
    const rgb = hexToRgb(colorObj.val);
    return rgb ? rgbToHsl(...rgb).l >= 93 : false;
  }
  if (category === 'black') {
    if (colorObj.isScheme) return (v === 'tx1' || v === 'dk1') && (lm == null || lm <= 15000);
    const rgb = hexToRgb(colorObj.val);
    return rgb ? rgbToHsl(...rgb).l <= 15 : false;
  }
  if (category === 'red') {
    if (colorObj.isScheme) return false;
    const rgb = hexToRgb(colorObj.val);
    if (!rgb) return false;
    const { h, s, l } = rgbToHsl(...rgb);
    return s >= 45 && l >= 20 && l <= 65 && (h <= 18 || h >= 340);
  }
  if (category === 'gray') {
    if (colorObj.isScheme) {
      if (v === 'bg2' || v === 'lt2' || v === 'accent3') return true;
      if ((v === 'bg1' || v === 'lt1') && lm != null && lm < 95000 && lm >= 20000) return true;
      if ((v === 'tx1' || v === 'dk1') && colorObj.lumOff != null && colorObj.lumOff >= 15000) return true;
      return false;
    }
    const rgb = hexToRgb(colorObj.val);
    if (!rgb) return false;
    const { s, l } = rgbToHsl(...rgb);
    return s <= 18 && l >= 18 && l <= 92;
  }
  if (category === 'lightgray') {
    if (colorObj.isScheme) {
      if (v === 'bg2' || v === 'lt2') return lm == null || lm >= 65000;
      if ((v === 'bg1' || v === 'lt1') && lm != null && lm >= 65000 && lm < 98000) return true;
      if (v === 'accent3' && (colorObj.lumOff == null || colorObj.lumOff >= 20000)) return true;
      return false;
    }
    const rgb = hexToRgb(colorObj.val);
    if (!rgb) return false;
    const { s, l } = rgbToHsl(...rgb);
    return s <= 18 && l >= 60 && l <= 96;
  }
  if (category === 'darkgray') {
    if (colorObj.isScheme) {
      if ((v === 'bg1' || v === 'lt1' || v === 'bg2' || v === 'lt2' || v === 'accent3') && lm != null && lm <= 75000) return true;
      if ((v === 'tx1' || v === 'dk1') && colorObj.lumOff != null && colorObj.lumOff >= 15000 && colorObj.lumOff <= 70000) return true;
      return v === 'accent3';
    }
    const rgb = hexToRgb(colorObj.val);
    if (!rgb) return false;
    const { s, l } = rgbToHsl(...rgb);
    return s <= 18 && l >= 15 && l <= 70;
  }
  if (category === 'lightgreen') {
    if (colorObj.isScheme) return v === 'accent6';
    const rgb = hexToRgb(colorObj.val);
    if (!rgb) return false;
    const { h, s, l } = rgbToHsl(...rgb);
    return s >= 15 && l >= 40 && l <= 96 && h >= 65 && h <= 165;
  }
  if (category === 'light') {
    if (colorObj.isScheme) {
      if (v === 'bg2' || v === 'lt2') return true;
      if ((v === 'bg1' || v === 'lt1') && lm != null && lm >= 75000 && lm < 100000) return true;
      if (colorObj.lumOff != null && colorObj.lumOff >= 40000) return true;
      return false;
    }
    const rgb = hexToRgb(colorObj.val);
    if (!rgb) return false;
    const { l } = rgbToHsl(...rgb);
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

function colorSignature(colorObj) {
  if (!colorObj) return '';
  return `${colorObj.isScheme ? 'S' : 'R'}:${colorObj.val}:${colorObj.lumMod ?? ''}:${colorObj.lumOff ?? ''}`;
}

async function parsePptx(buffer) {
  const zip = await JSZip.loadAsync(buffer);
  const presFile = zip.file('ppt/presentation.xml');
  if (!presFile) throw new Error('Érvénytelen PowerPoint (.pptx) fájl: hiányzik a ppt/presentation.xml.');
  const presXml = await presFile.async('string');

  const sldSz = presXml.match(/<p:sldSz\b[^>]*cx="(\d+)"[^>]*cy="(\d+)"/i);
  const slideWidthEmu = sldSz ? Number(sldSz[1]) : 12192000;
  const slideHeightEmu = sldSz ? Number(sldSz[2]) : 6858000;

  // Média SHA-1 lenyomatok
  const mediaByPath = {};
  for (const fname of Object.keys(zip.files)) {
    if (/^ppt\/media\//i.test(fname) && !zip.files[fname].dir) {
      const mb = await zip.file(fname).async('nodebuffer');
      mediaByPath[fname.toLowerCase()] = crypto.createHash('sha1').update(mb).digest('hex').slice(0, 12);
    }
  }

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
  for (const m of presXml.matchAll(/<p:sldId\b[^>]*r:id="([^"]+)"/gi)) {
    const sp = presRelMap[m[1]];
    if (sp && zip.file(sp)) orderedSlidePaths.push(sp);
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
    const sDir = sf.slice(0, sf.lastIndexOf('/'));
    const sBase = sf.slice(sf.lastIndexOf('/') + 1);
    const relPath = `${sDir}/_rels/${sBase}.rels`;
    const relMap = {};
    let layoutName = '';

    if (zip.file(relPath)) {
      const relXml = await zip.file(relPath).async('string');
      for (const m of relXml.matchAll(/<Relationship\b([^>]*?)\/>/gi)) {
        const id = (m[1].match(/\bId="([^"]+)"/i) || [])[1];
        const type = (m[1].match(/\bType="([^"]+)"/i) || [])[1] || '';
        const tgt = (m[1].match(/\bTarget="([^"]+)"/i) || [])[1];
        if (id && tgt) {
          const resolved = resolveZipPath(sDir, tgt);
          relMap[id] = { type, path: resolved };
          if (/slideLayout/i.test(type) && zip.file(resolved)) {
            const lXml = await zip.file(resolved).async('string');
            layoutName = decodeXmlEntities((lXml.match(/<p:cSld[^>]*name="([^"]+)"/i) || [])[1] || '');
          }
        }
      }
    }

    // Dia háttér
    const bgMatch = xml.match(/<p:bg\b[\s\S]*?<\/p:bg>/i);
    const bgColor = bgMatch ? parseColorFromBlock(bgMatch[0]) : null;
    const bgSig = colorSignature(bgColor);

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
        const mediaHashes = embeds
          .map((rid) => relMap[rid] && mediaByPath[relMap[rid].path.toLowerCase()])
          .filter(Boolean);
        const mediaTargets = embeds.map((rid) => (relMap[rid] ? relMap[rid].path : '')).filter(Boolean);
        const hasBgRemoval = /imgEffect|backgroundRemoval/i.test(block)
          || mediaTargets.some((t) => /\.wdp$/i.test(t))
          || embeds.length > 1;
        const centerX = x != null && cx != null ? x + cx / 2 : null;
        const side = centerX == null ? 'unknown' : centerX < slideWidthEmu * 0.45 ? 'left' : centerX > slideWidthEmu * 0.55 ? 'right' : 'center';
        const coversSlide = cx != null && cy != null && cx >= slideWidthEmu * 0.96 && cy >= slideHeightEmu * 0.96;
        const fillsHeight = cy != null && cy >= slideHeightEmu * 0.94;
        pictures.push({
          id,
          orderIndex,
          x,
          y,
          cx,
          cy,
          mediaHashes,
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
        const fonts = [...new Set([...block.matchAll(/<a:latin[^>]*typeface="([^"]+)"/gi)].map((f) => f[1]).filter((f) => !f.startsWith('+')))];
        const sizesPt = [...new Set([
          ...[...block.matchAll(/<a:(?:rPr|defRPr|endParaRPr)\b[^>]*\bsz="(\d+)"/gi)].map((s) => Number(s[1]) / 100),
        ])];
        const textColors = [];
        for (const rm of block.matchAll(/<a:(?:rPr|defRPr)\b[\s\S]*?<\/a:(?:rPr|defRPr)>/gi)) {
          const c = parseColorFromBlock(rm[0]);
          if (c) textColors.push(c);
        }
        const isCircle = prst === 'ellipse' && cx != null && cy != null && Math.abs(cx - cy) <= Math.max(cx, cy) * 0.08;
        const centerX = x != null && cx != null ? x + cx / 2 : null;
        const side = centerX == null ? 'unknown' : centerX < slideWidthEmu * 0.45 ? 'left' : centerX > slideWidthEmu * 0.55 ? 'right' : 'center';

        shapes.push({
          id,
          orderIndex,
          phType,
          prst,
          x,
          y,
          cx,
          cy,
          side,
          isCircle,
          noFill,
          fillColor,
          lnWidthPt,
          lnNoFill,
          lnColor,
          text,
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
      layoutName,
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
    slides,
  };
}

module.exports = {
  parsePptx,
  matchPptColor,
};
