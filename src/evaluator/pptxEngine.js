const fs = require('fs');
const path = require('path');
const h = require('./helpers');
const ph = require('./pptxHelpers');
const { renderPptxSlidePreviews } = require('./pptxPreview');

let etalonMediaMetaCache = null;
function getEtalonMediaMetaBySha1() {
  if (etalonMediaMetaCache) return etalonMediaMetaCache;
  etalonMediaMetaCache = new Map();
  const etalonRoot = path.join(__dirname, '..', 'etalon');
  try {
    for (const sub of fs.readdirSync(etalonRoot)) {
      const dir = path.join(etalonRoot, sub);
      if (!fs.statSync(dir).isDirectory()) continue;
      for (const f of fs.readdirSync(dir)) {
        if (!/\.(jpg|jpeg|png)$/i.test(f)) continue;
        try {
          const meta = ph.parseMediaMeta(fs.readFileSync(path.join(dir, f)));
          if (meta && meta.hash) {
            etalonMediaMetaCache.set(meta.hash, meta);
          }
        } catch {
          // ignore
        }
      }
    }
  } catch {
    // ignore
  }
  return etalonMediaMetaCache;
}

function normText(s) {
  return String(s || '').normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
}

function stripTrailingPunct(s, allowedChars = null) {
  const n = normText(s);
  if (typeof allowedChars === 'string' && allowedChars.length > 0) {
    const escaped = allowedChars.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return n.replace(new RegExp(`[${escaped}]$`), '').trim();
  }
  return n.replace(/[.!]$/, '').trim();
}

function levenshtein(a, b) {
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

function studentNameMatchesSubtitle(rosterName, subtitleName) {
  const rn = h.stripAccents(String(rosterName || '')).replace(/[^a-z0-9\s]/g, ' ').trim();
  const sn = h.stripAccents(String(subtitleName || '')).replace(/[^a-z0-9\s]/g, ' ').trim();
  const rTokens = rn.split(/\s+/).filter((w) => w.length >= 2);
  // Ha nincs legalább 2 szavas valós névsori név (pl. 'Teszt' vagy önálló fájl), nem kényszerítünk névsor-egyezést
  if (rTokens.length < 2) return true;
  const sTokens = sn.split(/\s+/).filter((w) => w.length >= 2);
  if (sTokens.length === 0) return false;
  // 5-P04: Ha a készítőnév 2+ szavas (pl. Kovács Tamás vs. Kovács Virág), legalább 2 különböző névelemnek kell egyeznie!
  const tokenMatches = (st, rt) => st === rt || (rt.length >= 4 && st.length >= 4 && levenshtein(rt, st) <= 1);
  const usedRosterIdx = new Set();
  let matchedCount = 0;
  for (const st of sTokens) {
    const idx = rTokens.findIndex((rt, i) => !usedRosterIdx.has(i) && tokenMatches(st, rt));
    if (idx !== -1) {
      usedRosterIdx.add(idx);
      matchedCount += 1;
    }
  }
  const requiredMatches = Math.min(2, rTokens.length, sTokens.length);
  return matchedCount >= requiredMatches;
}

function getExpectedPptxMax(check) {
  if (typeof check.points === 'number') return check.points;
  if (Array.isArray(check.parts)) {
    return check.parts.reduce((s, p) => s + (p.points || 0), 0);
  }
  return 1;
}

function findTextShapeOnSlide(slide, check) {
  if (!slide) return null;
  const hasExplicitFilter = Boolean(check.phType || check.exactText || check.containsText || check.startsWithText);
  if (check.phType) {
    const byPh = slide.shapes.find((s) => s.phType.toLowerCase() === check.phType.toLowerCase());
    if (byPh) return byPh;
  }
  if (check.exactText) {
    const t = normText(check.exactText);
    const found = slide.shapes.find((s) => normText(s.text) === t);
    if (found) return found;
  }
  if (check.containsText) {
    const t = normText(check.containsText);
    const found = slide.shapes.find((s) => normText(s.text).includes(t));
    if (found) return found;
  }
  if (check.startsWithText) {
    const t = normText(check.startsWithText);
    const found = slide.shapes.find((s) => normText(s.text).startsWith(t));
    if (found) return found;
  }
  if (typeof check.textShapeIndex === 'number') {
    const textShapes = slide.shapes.filter((s) => s.text.length > 0);
    return textShapes[check.textShapeIndex] || null;
  }
  if (hasExplicitFilter) return null;
  return slide.shapes.find((s) => s.text.length > 0) || null;
}

function selectPrimaryPictureForSlide(slide, check) {
  if (!slide || !Array.isArray(slide.pictures) || slide.pictures.length === 0) return null;
  if (slide.pictures.length === 1) return slide.pictures[0];
  if (typeof check?.imageIndex === 'number' && check.imageIndex > 0) {
    return slide.pictures[check.imageIndex] || null;
  }
  // 5-P09: A dia összes képtétele ugyanazt a kanonikus fő képet vizsgálja (legnagyobb látható lefedettségű kép)
  const visible = slide.pictures.filter((p) => p.isOnSlide !== false);
  const pool = visible.length > 0 ? visible : slide.pictures;
  return [...pool].sort((a, b) => (b.slideCoverage || 0) - (a.slideCoverage || 0))[0] || null;
}

function evaluatePptxCheck(check, ctx) {
  const { doc, filename } = ctx;
  const max = getExpectedPptxMax(check);

  switch (check.type) {
    case 'filename_exact': {
      const base = filename.replace(/\.pptx$/i, '').normalize('NFC').trim();
      const accepted = Array.isArray(check.accepted) ? check.accepted : [check.expected];
      if (accepted.some((a) => normText(base) === normText(a))) {
        return { label: check.label, score: max, max, status: 'ok', detail: `Helyes fájlnév: „${filename}”.` };
      }
      // 5-P08: Részpont kizárólag ékezethiba vagy legfeljebb 2 karakteres elírás (Levenshtein <= 2) esetén
      const baseAscii = h.stripAccents(base);
      const minorTypo = accepted.some((a) => {
        const expAscii = h.stripAccents(a);
        return baseAscii === expAscii || levenshtein(baseAscii, expAscii) <= 2;
      });
      if (minorTypo) {
        const partial = Math.max(1, Math.floor(max / 2));
        return { label: check.label, score: partial, max, status: 'partial', detail: `Apró elírás vagy ékezethiba a fájlnévben („${filename}”). Elvárt: „${accepted[0]}.pptx”.` };
      }
      return { label: check.label, score: 0, max, status: 'fail', detail: `Eltérő fájlnév: „${filename}”. Elvárt: „${accepted[0]}.pptx”.` };
    }

    case 'pptx_slide_count': {
      const ok = doc.slideCount === check.expected && (doc.hiddenSlideCount || 0) === 0;
      const hiddenNote = doc.hiddenSlideCount > 0 ? ` (${doc.hiddenSlideCount} rejtett dia)` : '';
      return {
        label: check.label,
        score: ok ? max : 0,
        max,
        status: ok ? 'ok' : 'fail',
        detail: ok
          ? `Pontos diaszám: ${doc.slideCount} dia.`
          : `Eltérő vagy rejtett diát tartalmazó diaszám: ${doc.slideCount} dia${hiddenNote} (elvárt: pontosan ${check.expected} látható dia).`,
      };
    }

    case 'pptx_slide_layout': {
      const slide = doc.slides[check.slideIndex];
      if (!slide) {
        return { label: check.label, score: 0, max, status: 'fail', detail: `A(z) ${check.slideIndex + 1}. dia nem található.` };
      }
      const accepted = (Array.isArray(check.acceptedLayouts) ? check.acceptedLayouts : [check.expectedLayout])
        .map((l) => l.toLowerCase());
      const actual = (slide.layoutName || '').toLowerCase();
      const lType = (slide.layoutType || '').toLowerCase();
      const wantsBlank = accepted.some((a) => a.includes('blank') || a.includes('üres'));
      const wantsTitle = accepted.some((a) => a.includes('title') || a.includes('cím'));
      // 5-P10: Ha az elrendezés OOXML szerkezete ismert, az dönt (átnevezett, 2 helyőrzős elrendezés ne legyen „Üres”); a név csak ismeretlen szerkezetnél tartalék
      const byName = accepted.some((a) => actual.includes(a));
      const hasStructInfo = Boolean(lType) || slide.layoutPlaceholderCount != null;
      const byStruct =
        (wantsBlank && (lType === 'blank' || (lType === '' && slide.layoutPlaceholderCount === 0))) ||
        (wantsTitle && (lType === 'title' || slide.layoutHasCtrTitle === true));
      const ok = hasStructInfo ? byStruct : byName;
      return {
        label: check.label,
        score: ok ? max : 0,
        max,
        status: ok ? 'ok' : 'fail',
        detail: ok
          ? `A(z) ${check.slideIndex + 1}. dia elrendezése megfelelő („${slide.layoutName || slide.layoutType || 'szerkezet alapján'}”).`
          : `A(z) ${check.slideIndex + 1}. dia elrendezése „${slide.layoutName || slide.layoutType || 'ismeretlen'}” (elvárt: ${accepted[0]}).`,
      };
    }

    case 'pptx_text_shape': {
      const slide = doc.slides[check.slideIndex];
      const parts = check.parts || [];
      if (!slide) {
        return { label: check.label, score: 0, max, status: 'fail', detail: `A(z) ${check.slideIndex + 1}. dia nem található.` };
      }
      const shape = findTextShapeOnSlide(slide, check);
      if (!shape) {
        return { label: check.label, score: 0, max, status: 'fail', detail: `A(z) ${check.slideIndex + 1}. dián a kért szövegdoboz/felirat nem található.` };
      }
      if (shape.isOnSlide === false) {
        return { label: check.label, score: 0, max, status: 'fail', detail: `A(z) ${check.slideIndex + 1}. dián a szövegdoboz a dián kívül található (nem látható).` };
      }
      // 5-P06: STOP felirat legyen egy létező, látható nyolcszögön belül (ha a rubrika kéri: requireInsideOctagon)
      if (check.requireInsideOctagon) {
        const oct = slide.shapes.find((s) => s.prst === 'octagon' && s.isOnSlide !== false);
        if (!oct || shape.x == null || shape.cx == null || oct.x == null || oct.cx == null) {
          return { label: check.label, score: 0, max, status: 'fail', detail: 'Hiányzik a STOP tábla nyolcszög alakzata, így a STOP felirat elhelyezése nem felel meg.' };
        }
        const sx = shape.x + shape.cx / 2;
        const sy = shape.y + shape.cy / 2;
        const inside = sx >= oct.x && sx <= oct.x + oct.cx && sy >= oct.y && sy <= oct.y + oct.cy;
        if (!inside) {
          return { label: check.label, score: 0, max, status: 'fail', detail: 'A STOP felirat nem a nyolcszög alakzaton belül helyezkedik el.' };
        }
      }
      // 5-F03: leírás/alcím ne takarja át a címet (legyen alatta, ne egymásra helyezve)
      if (check.mustBeBelowTitle) {
        const titleShape = slide.shapes.find((s) => normText(s.text) === normText(check.mustBeBelowTitle) && s.isOnSlide !== false);
        if (titleShape && titleShape.y != null && shape.y != null && titleShape.cy != null && shape.cy != null) {
          const ox = Math.max(0, Math.min(shape.x + shape.cx, titleShape.x + titleShape.cx) - Math.max(shape.x, titleShape.x));
          const oy = Math.max(0, Math.min(shape.y + shape.cy, titleShape.y + titleShape.cy) - Math.max(shape.y, titleShape.y));
          const overlapRatio = (ox * oy) / Math.max(1, Math.min(shape.cx * shape.cy, titleShape.cx * titleShape.cy));
          if (overlapRatio > 0.15 || shape.y < titleShape.y + titleShape.cy * 0.5) {
            return { label: check.label, score: 0, max, status: 'fail', detail: 'A leírás és a cím egymásra takar vagy nincs a cím alatt elhelyezve.' };
          }
        }
      }

      let score = 0;
      let needsReview = false;
      let reviewNote = '';
      const errs = [];
      for (const part of parts) {
        const pts = part.points || 1;
        if (part.kind === 'exactText') {
          const ok = part.allowedTrailingPunct || part.allowTrailingPunct
            ? stripTrailingPunct(shape.text, part.allowedTrailingPunct) === stripTrailingPunct(part.value, part.allowedTrailingPunct)
            : normText(shape.text) === normText(part.value);
          if (ok) score += pts;
          else errs.push(`eltérő szöveg („${shape.text.slice(0, 50)}”)`);
        } else if (part.kind === 'containsText') {
          const ok = normText(shape.text).includes(normText(part.value));
          if (ok) score += pts;
          else errs.push(`hiányzó szövegrész („${part.value}”)`);
        } else if (part.kind === 'startsWithAndHasName') {
          const t = shape.text.trim();
          const escaped = String(part.prefix || '').trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/:$/, '\\s*:');
          const m = t.match(new RegExp(`^${escaped}\\s*(.+)$`, 'i'));
          const rest = m ? m[1].trim() : '';
          const ok = Boolean(rest.length >= 2);
          if (ok) {
            score += pts;
            // 5-P04: Ha hiteles névsori névtől teljesen eltér az alcímben lévő név, tanári jóváhagyásra jelöljük
            if (ctx.studentName && !studentNameMatchesSubtitle(ctx.studentName, rest)) {
              needsReview = true;
              reviewNote = `Az alcímben szereplő név („${rest}”) eltér a névsori névtől („${ctx.studentName}”) – előzetes pont, tanári ellenőrzésre vár.`;
            }
          } else {
            errs.push(`hiányzik a „${part.prefix} [saját név]” alcím (talált: „${t}”)`);
          }
        } else if (part.kind === 'font') {
          const runs = Array.isArray(shape.textRuns) ? shape.textRuns : [];
          const ok = runs.length > 0 && runs.every((r) => r.font && r.font.toLowerCase() === part.value.toLowerCase());
          if (ok) score += pts;
          else errs.push(`a teljes felirat betűtípusa nem ${part.value} (talált: ${shape.fonts.join(', ') || 'alapértelmezett'})`);
        } else if (part.kind === 'sizePt') {
          const runs = Array.isArray(shape.textRuns) ? shape.textRuns : [];
          const tol = part.tolerancePt ?? 0;
          const ok = runs.length > 0 && runs.every((r) => r.sizePt != null && Math.abs(r.sizePt - part.value) <= tol);
          if (ok) score += pts;
          else errs.push(`a teljes felirat betűmérete nem ${part.value} pt (talált: ${shape.sizesPt.join(', ') || 'alapértelmezett'} pt)`);
        } else if (part.kind === 'textColor') {
          const runs = Array.isArray(shape.textRuns) ? shape.textRuns : [];
          const ok = runs.length > 0 && runs.every((r) => r.textColor && ph.matchPptColor(r.textColor, part.value, slide.themeColors, slide.clrMap));
          if (ok) score += pts;
          else errs.push(`a teljes felirat betűszíne nem ${part.colorName || part.value}`);
        } else if (part.kind === 'fillColor') {
          const ok = Boolean(shape.fillColor && ph.matchPptColor(shape.fillColor, part.value, slide.themeColors, slide.clrMap));
          if (ok) score += pts;
          else errs.push(`háttérszín nem ${part.colorName || part.value}`);
        } else if (part.kind === 'fillAlpha50') {
          const alpha = shape.fillColor ? shape.fillColor.alpha : 100000;
          // PowerPoint 50% áttetszőség = 50000 ± 2500 (gyakran 50196)
          const ok = Boolean(shape.fillColor && Math.abs(alpha - 50000) <= 2500);
          if (ok) score += pts;
          else errs.push(`áttetszőség nem 50% (${Math.round((100000 - alpha) / 1000)}%)`);
        } else if (part.kind === 'noFill') {
          const ok = shape.noFill || !shape.fillColor;
          if (ok) score += pts;
          else errs.push('a szövegdoboz háttere nem lett eltávolítva');
        } else if (part.kind === 'position') {
          let ok = false;
          if (part.value === 'topLeft') {
            ok = shape.isOnSlide !== false && shape.x != null && shape.y != null &&
              shape.x >= -(shape.cx || 0) * 0.25 && shape.y >= -(shape.cy || 0) * 0.25 &&
              shape.x <= doc.slideWidthEmu * 0.25 && shape.y <= doc.slideHeightEmu * 0.22;
          } else if (part.value === 'centerX') {
            const cx = shape.x != null && shape.cx != null ? shape.x + shape.cx / 2 : null;
            ok = shape.isOnSlide !== false && cx != null && Math.abs(cx - doc.slideWidthEmu / 2) <= doc.slideWidthEmu * 0.12;
            // 5-P06: Audi felirat legyen a logó körök ALSÓ széle alatt
            if (ok && part.belowCircles) {
              const circles = slide.shapes.filter((s) => s.isCircle && s.isOnSlide !== false);
              if (circles.length >= 4) {
                const circlesMaxY = Math.max(...circles.map((c) => c.y + c.cy));
                const avgDiam = circles.reduce((s, c) => s + (c.cx + c.cy) / 2, 0) / circles.length;
                if (shape.y < circlesMaxY - avgDiam * 0.1) ok = false;
              }
            }
          } else if (part.value === 'left') {
            ok = shape.side === 'left';
          } else if (part.value === 'right') {
            ok = shape.side === 'right';
          }
          if (ok) score += pts;
          else errs.push(`elhelyezés nem megfelelő (${part.value})`);
        }
      }

      const status = score === max ? 'ok' : score > 0 ? 'partial' : 'fail';
      return {
        label: check.label,
        score,
        max,
        status,
        ...(needsReview ? { needsReview: true, reviewStatus: 'pending' } : {}),
        detail: status === 'ok'
          ? (reviewNote || `${check.label}: rendben.`)
          : errs.join('; ') + '.',
      };
    }

    case 'pptx_image': {
      const slide = doc.slides[check.slideIndex];
      const parts = check.parts || [];
      if (!slide) {
        return { label: check.label, score: 0, max, status: 'fail', detail: `A(z) ${check.slideIndex + 1}. dia nem található.` };
      }
      const pic = selectPrimaryPictureForSlide(slide, check);
      if (!pic) {
        return { label: check.label, score: 0, max, status: 'fail', detail: `A(z) ${check.slideIndex + 1}. dián nem található beszúrt kép.` };
      }

      const etalonMediaMap = getEtalonMediaMetaBySha1();
      const matchesExpectedMedia = (acceptedShaList) => {
        if (acceptedShaList.some((sh) => (pic.mediaHashes || []).includes(sh))) {
          return { exact: true, pixelMatch: false };
        }
        const refPixelHashes = acceptedShaList
          .map((sh) => etalonMediaMap.get(sh)?.pixelHash)
          .filter(Boolean);
        if (refPixelHashes.some((phash) => (pic.mediaPixelHashes || []).includes(phash))) {
          return { exact: false, pixelMatch: true };
        }
        return { exact: false, pixelMatch: false };
      };

      let score = 0;
      let needsReview = false;
      const errs = [];
      for (const part of parts) {
        const pts = part.points || 1;
        if (part.kind === 'exists') {
          if (pic.isOnSlide === false) {
            errs.push('a kép a dián kívül található (nem látható)');
          } else if (part.expectedSha1 || part.expectedDims) {
            const acceptedSha = Array.isArray(part.expectedSha1) ? part.expectedSha1 : (part.expectedSha1 ? [part.expectedSha1] : []);
            const mediaRes = matchesExpectedMedia(acceptedSha);
            const dimsOk = Array.isArray(part.expectedDims) && part.expectedDims.length === 2
              ? (pic.mediaDims || []).some((d) => d.width === part.expectedDims[0] && d.height === part.expectedDims[1])
              : false;
            const ratioOk = Array.isArray(part.expectedDims) && part.expectedDims.length === 2
              ? (pic.mediaDims || []).some((d) => {
                  const expR = part.expectedDims[0] / Math.max(1, part.expectedDims[1]);
                  const actR = d.width / Math.max(1, d.height);
                  return Math.abs(actR - expR) / expR <= 0.02;
                })
              : false;
            if (mediaRes.exact || mediaRes.pixelMatch) {
              score += pts;
            } else if ((dimsOk || ratioOk) && !pic.isSolidColorMedia) {
              // 5-F02 & 5-P09: módosított vagy PowerPoint által tömörített/átméretezett kép, azonos képaránnyal és nem egyszínű -> előzetes pont, tanári ellenőrzésre jelölve
              score += pts;
              needsReview = true;
            } else {
              errs.push('nem a diához előírt forráskép szerepel (felcserélt, idegen vagy egyszínű kép)');
            }
          } else if (part.preferredSha1) {
            // 5-P07: Választható internetes kép esetén a mellékelt kép automatikusan végleges, idegen képnél tanári téma-ellenőrzés
            const pref = Array.isArray(part.preferredSha1) ? part.preferredSha1 : [part.preferredSha1];
            const prefRes = matchesExpectedMedia(pref);
            score += pts;
            if (!prefRes.exact && !prefRes.pixelMatch) needsReview = true;
          } else {
            score += pts;
          }
        } else if (part.kind === 'correctMedia') {
          const accepted = Array.isArray(part.sha1) ? part.sha1 : [part.sha1];
          const mediaRes = pic.isOnSlide !== false ? matchesExpectedMedia(accepted) : { exact: false, pixelMatch: false };
          if (mediaRes.exact || mediaRes.pixelMatch) {
            score += pts;
          } else if (pic.isOnSlide !== false && !pic.isSolidColorMedia) {
            // 5-P09: Ha a fotót újratömörítették/újrakódolták (változott a képadat, de nem egy másik ismert mellékletkép, és a képarány egyezik ±2%-on belül),
            // előzetes pontot adunk és tanári ellenőrzésre jelöljük
            const acceptedSet = new Set(accepted);
            const otherEtalonHashes = new Set();
            for (const [k, m] of etalonMediaMap.entries()) {
              if (!acceptedSet.has(k)) {
                otherEtalonHashes.add(k);
                if (m.pixelHash) otherEtalonHashes.add(m.pixelHash);
              }
            }
            const isOtherKnownAsset =
              (pic.mediaHashes || []).some((sh) => otherEtalonHashes.has(sh)) ||
              (pic.mediaPixelHashes || []).some((phash) => otherEtalonHashes.has(phash));
            const refMetas = accepted.map((sh) => etalonMediaMap.get(sh)).filter((m) => m && m.width && m.height);
            const ratioMatchesRef = refMetas.some((rm) => {
              const expR = rm.width / Math.max(1, rm.height);
              return (pic.mediaDims || []).some((d) => {
                const actR = d.width / Math.max(1, d.height);
                return Math.abs(actR - expR) / expR <= 0.02;
              });
            });
            if (!isOtherKnownAsset && ratioMatchesRef) {
              score += pts;
              needsReview = true;
            } else {
              errs.push('nem az eredeti (elvárt) kép lett beszúrva');
            }
          } else {
            errs.push('nem az eredeti (elvárt) kép lett beszúrva');
          }
        } else if (part.kind === 'coversSlide') {
          if (pic.coversSlide) score += pts;
          else errs.push('a kép nem fedi le láthatóan a teljes diát');
        } else if (part.kind === 'fillsHeight') {
          if (pic.fillsHeight) score += pts;
          else errs.push('a kép látható magassága nem éri el a dia magasságát');
        } else if (part.kind === 'side') {
          if (pic.side === part.value) score += pts;
          else errs.push(`a kép nem a dia ${part.value === 'left' ? 'bal' : 'jobb'} oldalán látható`);
        } else if (part.kind === 'behindText') {
          const titleShape = slide.shapes.find((s) => s.text.length > 0 && normText(s.text).includes(normText(part.textContains || '')));
          const ok = Boolean(titleShape && titleShape.isOnSlide !== false && pic.isOnSlide !== false && pic.orderIndex < titleShape.orderIndex);
          if (ok) score += pts;
          else errs.push('a kép nincs hátraküldve a látható felirat mögé');
        } else if (part.kind === 'bgRemoved') {
          if (pic.isOnSlide !== false && pic.hasBgRemoval) score += pts;
          else errs.push('a kép háttere nem lett eltávolítva');
        }
      }

      const status = score === max ? 'ok' : score > 0 ? 'partial' : 'fail';
      return {
        label: check.label,
        score,
        max,
        status,
        ...(needsReview ? { needsReview: true, reviewStatus: 'pending' } : {}),
        detail: status === 'ok'
          ? (needsReview
              ? `${check.label}: egyedi vagy módosított kép – előzetes pont, tanári tartalmi/téma-ellenőrzésre vár.`
              : `${check.label}: rendben.`)
          : errs.join('; ') + '.',
      };
    }

    case 'pptx_slide_bg': {
      const slide = doc.slides[check.slideIndex];
      if (!slide) {
        return { label: check.label, score: 0, max, status: 'fail', detail: `A(z) ${check.slideIndex + 1}. dia nem található.` };
      }
      let ok = false;
      if (check.matchSlideIndex != null) {
        const refSlide = doc.slides[check.matchSlideIndex];
        ok = Boolean(
          slide.bgColor &&
          refSlide &&
          refSlide.bgColor &&
          ph.colorsVisuallyEqual(slide.bgColor, refSlide.bgColor, slide.themeColors, slide.clrMap, refSlide.themeColors, refSlide.clrMap)
        );
      } else if (check.colorCategory) {
        ok = Boolean(slide.bgColor && ph.matchPptColor(slide.bgColor, check.colorCategory, slide.themeColors, slide.clrMap));
      } else {
        ok = Boolean(slide.bgColor);
      }
      return {
        label: check.label,
        score: ok ? max : 0,
        max,
        status: ok ? 'ok' : 'fail',
        detail: ok
          ? `A(z) ${check.slideIndex + 1}. dia háttere rendben.`
          : check.matchSlideIndex != null
            ? `A(z) ${check.slideIndex + 1}. dia háttere nem egyezik a(z) ${check.matchSlideIndex + 1}. dia háttérszínével.`
            : `Hiányzó vagy nem megfelelő diaháttér a(z) ${check.slideIndex + 1}. dián.`,
      };
    }

    case 'pptx_audi_logo': {
      const slide = doc.slides[check.slideIndex];
      if (!slide) {
        return { label: check.label, score: 0, max, status: 'fail', detail: `A(z) ${check.slideIndex + 1}. dia nem található.` };
      }
      const allCircles = slide.shapes.filter((s) => s.isCircle && s.isOnSlide !== false);
      // 5-P05: Ha független plusz kör is van a dián, a 4 logókör-csoportot választjuk ki (szürke körvonal / 16 pt / azonos méretű sor)
      const selectAudiCircles = (list) => {
        if (list.length <= 4) return list;
        const scored = list.map((c) => {
          let s = 0;
          if (c.noFill || !c.fillColor) s += 2;
          if (c.lnColor && ph.matchPptColor(c.lnColor, 'gray', slide.themeColors, slide.clrMap)) s += 2;
          if (c.lnWidthPt != null && Math.abs(c.lnWidthPt - 16) <= 0.5) s += 2;
          return { c, s };
        });
        return scored.sort((a, b) => b.s - a.s).slice(0, 4).map((x) => x.c);
      };
      const circles = selectAudiCircles(allCircles);
      const parts = check.parts || [];
      let score = 0;
      const errs = [];

      for (const part of parts) {
        const pts = part.points || 1;
        if (part.kind === 'fourCircles') {
          if (circles.length === 4) score += pts;
          else errs.push(`${circles.length} szabályos kör található (elvárt: 4 db)`);
        } else if (part.kind === 'noFill') {
          if (circles.length === 4 && circles.every((c) => c.noFill || !c.fillColor)) score += pts;
          else errs.push('nem minden kör kitöltés nélküli');
        } else if (part.kind === 'grayOutline') {
          if (circles.length === 4 && circles.every((c) => c.lnColor && ph.matchPptColor(c.lnColor, 'gray', slide.themeColors, slide.clrMap))) score += pts;
          else errs.push('nem minden kör szürke körvonalú');
        } else if (part.kind === 'outlineWidth16') {
          if (circles.length === 4 && circles.every((c) => c.lnWidthPt != null && Math.abs(c.lnWidthPt - 16) <= 0.5)) score += pts;
          else errs.push('a körvonal vastagsága nem pontosan 16 pt minden körnél');
        } else if (part.kind === 'offsetOverlap') {
          if (circles.length === 4 && circles.every((c) => c.isOnSlide !== false)) {
            const sorted = [...circles].sort((a, b) => a.x - b.x);
            const diams = sorted.map((c) => (c.cx + c.cy) / 2);
            const sameSize = Math.max(...diams) / Math.max(1, Math.min(...diams)) <= 1.15;
            const overlaps = sameSize && sorted.slice(0, 3).every((c, i) => {
              const next = sorted[i + 1];
              const c1x = c.x + c.cx / 2;
              const c1y = c.y + c.cy / 2;
              const c2x = next.x + next.cx / 2;
              const c2y = next.y + next.cy / 2;
              const dx = c2x - c1x;
              const dy = Math.abs(c2y - c1y);
              const r1 = (c.cx + c.cy) / 4;
              const r2 = (next.cx + next.cy) / 4;
              const dist = Math.hypot(dx, dy);
              return dy <= c.cy * 0.25 && dx > c.cx * 0.25 && dx < c.cx * 0.95 && dist < (r1 + r2) * 0.98;
            });
            if (overlaps) score += pts;
            else errs.push('a 4 kör nincs egy sorban, azonos méretben és ténylegesen átfedően elhelyezve');
          } else {
            errs.push('a 4 kör eltolása nem ellenőrizhető');
          }
        } else if (part.kind === 'centered') {
          if (circles.length === 4 && circles.every((c) => c.isOnSlide !== false)) {
            const minX = Math.min(...circles.map((c) => c.x));
            const maxX = Math.max(...circles.map((c) => c.x + c.cx));
            const groupCenterX = (minX + maxX) / 2;
            if (Math.abs(groupCenterX - doc.slideWidthEmu / 2) <= doc.slideWidthEmu * 0.1) score += pts;
            else errs.push('az Audi logó nincs vízszintesen középre igazítva');
          } else {
            errs.push('az Audi logó igazítása nem ellenőrizhető');
          }
        }
      }

      const status = score === max ? 'ok' : score > 0 ? 'partial' : 'fail';
      return {
        label: check.label,
        score,
        max,
        status,
        detail: status === 'ok' ? 'Audi logó (4 kör, szürke 16 pt, eltolva, középen) rendben.' : errs.join('; ') + '.',
      };
    }

    case 'pptx_stop_sign': {
      const slide = doc.slides[check.slideIndex];
      if (!slide) {
        return { label: check.label, score: 0, max, status: 'fail', detail: `A(z) ${check.slideIndex + 1}. dia nem található.` };
      }
      const oct = slide.shapes.find((s) => s.prst === 'octagon' && s.isOnSlide !== false);
      const post = slide.shapes.find((s) => s.prst === 'rect' && !s.text && s.cy > s.cx * 1.5 && s.isOnSlide !== false);
      const postAlignedToOct = (() => {
        if (!oct || !post || oct.x == null || post.x == null) return false;
        const octCx = oct.x + oct.cx / 2;
        const postCx = post.x + post.cx / 2;
        const octBottom = oct.y + oct.cy;
        const postBottom = post.y + post.cy;
        return Math.abs(postCx - octCx) <= oct.cx * 0.35 && postBottom > octBottom && post.y <= octBottom + oct.cy * 0.15;
      })();
      const parts = check.parts || [];
      let score = 0;
      const errs = [];

      for (const part of parts) {
        const pts = part.points || 1;
        if (part.kind === 'octagonExists') {
          if (oct) score += pts;
          else errs.push('hiányzik a látható nyolcszög alakzat');
        } else if (part.kind === 'octagonRedFill') {
          if (oct && oct.fillColor && ph.matchPptColor(oct.fillColor, 'red', slide.themeColors, slide.clrMap)) score += pts;
          else errs.push('a nyolcszög kitöltése nem piros');
        } else if (part.kind === 'octagonWhiteOutline16') {
          const whiteOk = Boolean(oct && oct.lnColor && ph.matchPptColor(oct.lnColor, 'white', slide.themeColors, slide.clrMap));
          const widthOk = Boolean(oct && oct.lnWidthPt != null && Math.abs(oct.lnWidthPt - 16) <= 0.5);
          if (whiteOk && widthOk) score += pts;
          else errs.push('a nyolcszög körvonala nem fehér és 16 pt vastag');
        } else if (part.kind === 'postExistsGray') {
          if (post && postAlignedToOct && post.fillColor && ph.matchPptColor(post.fillColor, 'darkgray', slide.themeColors, slide.clrMap)) score += pts;
          else errs.push('hiányzik a nyolcszög alá igazított, álló, sötétszürke oszlop téglalap');
        } else if (part.kind === 'postNoOutline') {
          if (post && postAlignedToOct && post.lnNoFill) score += pts;
          else errs.push('az oszlop körvonala nincs eltávolítva');
        }
      }

      const status = score === max ? 'ok' : score > 0 ? 'partial' : 'fail';
      return {
        label: check.label,
        score,
        max,
        status,
        detail: status === 'ok' ? 'STOP tábla és oszlop alakzatai rendben.' : errs.join('; ') + '.',
      };
    }

    case 'pptx_animations': {
      const slide = doc.slides[check.slideIndex];
      if (!slide) {
        return { label: check.label, score: 0, max, status: 'fail', detail: `A(z) ${check.slideIndex + 1}. dia nem található.` };
      }
      const anims = (slide.animations || []).filter((a) => a.presetClass === 'entr');
      const visiblePics = slide.pictures.filter((p) => p.isOnSlide !== false);
      const targetPic = (visiblePics.length > 0 ? visiblePics : slide.pictures)
        .slice()
        .sort((a, b) => (b.slideCoverage || 0) - (a.slideCoverage || 0))[0] || null;
      const titleShape = slide.shapes.find((s) => normText(s.text) === normText(check.titleText)) || null;
      // 5-F04: Az alcím/leírás célobjektumát az elvárt leírásszöveghez (subContains) kötjük, nem tetszőleges idegen dobozhoz
      const subShape = check.subContains
        ? (slide.shapes.find((s) => normText(s.text).includes(normText(check.subContains)) && (!titleShape || s.id !== titleShape.id)) || null)
        : (slide.shapes.find((s) => s.text.length > 0 && (!titleShape || s.id !== titleShape.id)) || null);
      const picAnim = targetPic ? anims.find((a) => a.targetSpId === targetPic.id) : null;
      const titleAnim = titleShape ? anims.find((a) => a.targetSpId === titleShape.id) : null;
      const subAnim = subShape ? anims.find((a) => a.targetSpId === subShape.id) : null;

      const parts = check.parts || [];
      let score = 0;
      const errs = [];

      for (const part of parts) {
        const pts = part.points || 1;
        if (part.kind === 'picFade') {
          // presetID 10 = Elhalványulás (Fade), kizárólag a célképen
          if (picAnim && picAnim.presetId === 10) score += pts;
          else errs.push('a képnek nincs Elhalványulás (belépés) animációja');
        } else if (part.kind === 'picDur1s') {
          if (picAnim && picAnim.durMs === 1000) score += pts;
          else errs.push(`a kép animációjának időtartama nem 1 mp (${picAnim ? picAnim.durMs + ' ms' : 'nincs'})`);
        } else if (part.kind === 'textsFlyIn') {
          // presetID 2 = Beúszás (Fly In), külön-külön a címen ÉS az alcímen/leíráson
          const ok = Boolean(titleAnim && subAnim && titleAnim.targetSpId !== subAnim.targetSpId && titleAnim.presetId === 2 && subAnim.presetId === 2);
          if (ok) score += pts;
          else errs.push('nem mindkét felirat (cím és leírás külön-külön) Beúszás animációjú');
        } else if (part.kind === 'textsDur1s') {
          const ok = Boolean(titleAnim && subAnim && titleAnim.targetSpId !== subAnim.targetSpId && titleAnim.durMs === 1000 && subAnim.durMs === 1000);
          if (ok) score += pts;
          else errs.push('a cím és a leírás animációjának időtartama nem 1 mp');
        } else if (part.kind === 'textsDirection') {
          // presetSubtype: 2 = jobbról (ha a feliratok láthatóan jobb oldalon), 8 = balról (ha bal oldalon)
          const expectedSubtype = check.expectedTextSide === 'right' ? 2 : 8;
          const shapesVisibleOnSide = Boolean(
            titleShape && subShape && titleShape.isOnSlide !== false && subShape.isOnSlide !== false &&
            titleShape.side === check.expectedTextSide && subShape.side === check.expectedTextSide
          );
          const ok = Boolean(
            shapesVisibleOnSide &&
            titleAnim && subAnim && titleAnim.targetSpId !== subAnim.targetSpId &&
            titleAnim.presetSubtype === expectedSubtype && subAnim.presetSubtype === expectedSubtype
          );
          if (ok) score += pts;
          else errs.push(`a beúszás iránya vagy a feliratok elhelyezése nem egyezik (${check.expectedTextSide === 'right' ? 'jobbról' : 'balról'})`);
        } else if (part.kind === 'orderPicTitleSub') {
          const iPic = picAnim ? anims.indexOf(picAnim) : -1;
          const iTitle = titleAnim ? anims.indexOf(titleAnim) : -1;
          const iSub = subAnim ? anims.indexOf(subAnim) : -1;
          if (iPic >= 0 && iTitle > iPic && iSub > iTitle) score += pts;
          else errs.push('az animációk sorrendje nem: kép → cím → leírás');
        }
      }

      const status = score === max ? 'ok' : score > 0 ? 'partial' : 'fail';
      return {
        label: check.label,
        score,
        max,
        status,
        detail: status === 'ok' ? `A(z) ${check.slideIndex + 1}. dia animációi (típus, 1 mp, irány, sorrend) rendben.` : errs.join('; ') + '.',
      };
    }

    default:
      return {
        label: check.label,
        score: 0,
        max,
        status: 'fail',
        detail: `Ismeretlen PowerPoint ellenőrzési típus: ${check.type}`,
      };
  }
}

async function evaluatePptxDocument(buffer, filename, studentName, rubric, options = {}) {
  const doc = await ph.parsePptx(buffer);
  const ctx = { doc, filename, studentName };

  const items = [];
  let totalScore = 0;
  let totalMax = 0;

  for (const item of rubric.items) {
    const subResults = [];
    let itemScore = 0;
    let itemMax = 0;

    for (const check of item.checks) {
      const res = evaluatePptxCheck(check, ctx);
      subResults.push(res);
      itemScore += res.score;
      itemMax += res.max;
    }

    const status = itemScore === itemMax ? 'ok' : itemScore > 0 ? 'partial' : 'fail';
    const firstSlideCheck = (item.checks || []).find((c) => typeof c.slideIndex === 'number');
    const slideNumber = firstSlideCheck ? firstSlideCheck.slideIndex + 1 : null;
    const itemNeedsReview = subResults.some((r) => r.needsReview);
    items.push({
      id: item.id,
      title: item.title,
      ...(slideNumber ? { slideNumber } : {}),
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
  const previewResult = doc.slideCount > 0
    ? await renderPptxSlidePreviews(buffer, { ...options, expectedSlideCount: doc.slideCount })
    : { available: false, slides: [], notice: '' };

  return {
    rubricId: rubric.id,
    rubricVersion: rubric.rubricVersion || '2026.2',
    rubricTitle: rubric.title,
    studentName: studentName || filename.replace(/\.pptx$/i, ''),
    filename,
    sheetName: `PowerPoint bemutató (${doc.slideCount} dia)`,
    slideCount: doc.slideCount,
    evaluatedAt: new Date().toISOString(),
    score: totalScore,
    maxScore: totalMax,
    percent,
    grade,
    isProvisional: pendingReviewCount > 0,
    pendingReviewCount,
    warnings: pendingReviewCount > 0
      ? [`Előzetes értékelés: ${pendingReviewCount} tétel (módosított kép vagy eltérő készítőnév) még tanári jóváhagyásra vár.`]
      : [],
    thresholds: h.buildThresholds(totalMax),
    slidePreviews: previewResult.slides,
    slidePreviewNotice: previewResult.notice,
    items,
  };
}

module.exports = {
  evaluatePptxDocument,
};
