const h = require('./helpers');
const ph = require('./pptxHelpers');
const { renderPptxSlidePreviews } = require('./pptxPreview');

function normText(s) {
  return String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();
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

function evaluatePptxCheck(check, ctx) {
  const { doc, filename } = ctx;
  const max = getExpectedPptxMax(check);

  switch (check.type) {
    case 'filename_exact': {
      const base = filename.replace(/\.pptx$/i, '').trim();
      const accepted = Array.isArray(check.accepted) ? check.accepted : [check.expected];
      if (accepted.some((a) => base.toLowerCase() === a.trim().toLowerCase())) {
        return { label: check.label, score: max, max, status: 'ok', detail: `Helyes fájlnév: „${filename}”.` };
      }
      if (accepted.some((a) => h.stripAccents(base) === h.stripAccents(a) || h.stripAccents(base).includes(h.stripAccents(a)))) {
        const partial = Math.max(1, Math.floor(max / 2));
        return { label: check.label, score: partial, max, status: 'partial', detail: `Apró eltérés vagy ékezethiba a fájlnévben („${filename}”). Elvárt: „${accepted[0]}.pptx”.` };
      }
      return { label: check.label, score: 0, max, status: 'fail', detail: `Eltérő fájlnév: „${filename}”. Elvárt: „${accepted[0]}.pptx”.` };
    }

    case 'pptx_slide_count': {
      const ok = doc.slideCount === check.expected;
      return {
        label: check.label,
        score: ok ? max : 0,
        max,
        status: ok ? 'ok' : 'fail',
        detail: ok
          ? `Pontos diaszám: ${doc.slideCount} dia.`
          : `Eltérő diaszám: ${doc.slideCount} dia (elvárt: pontosan ${check.expected} dia).`,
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
      const ok = accepted.some((a) => actual.includes(a));
      return {
        label: check.label,
        score: ok ? max : 0,
        max,
        status: ok ? 'ok' : 'fail',
        detail: ok
          ? `A(z) ${check.slideIndex + 1}. dia elrendezése megfelelő („${slide.layoutName}”).`
          : `A(z) ${check.slideIndex + 1}. dia elrendezése „${slide.layoutName || 'ismeretlen'}” (elvárt: ${accepted[0]}).`,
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

      let score = 0;
      const errs = [];
      for (const part of parts) {
        const pts = part.points || 1;
        if (part.kind === 'exactText') {
          const ok = normText(shape.text) === normText(part.value);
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
          const ok = Boolean(m && m[1].trim().length >= 2);
          if (ok) score += pts;
          else errs.push(`hiányzik a „${part.prefix} [saját név]” alcím (talált: „${t}”)`);
        } else if (part.kind === 'font') {
          const ok = shape.fonts.some((f) => f.toLowerCase() === part.value.toLowerCase());
          if (ok) score += pts;
          else errs.push(`betűtípus nem ${part.value} (talált: ${shape.fonts.join(', ') || 'alapértelmezett'})`);
        } else if (part.kind === 'sizePt') {
          const ok = shape.sizesPt.some((sz) => Math.abs(sz - part.value) <= (part.tolerancePt ?? 0));
          if (ok) score += pts;
          else errs.push(`betűméret nem ${part.value} pt (talált: ${shape.sizesPt.join(', ') || 'alapértelmezett'} pt)`);
        } else if (part.kind === 'textColor') {
          const ok = shape.textColors.some((c) => ph.matchPptColor(c, part.value));
          if (ok) score += pts;
          else errs.push(`betűszín nem ${part.colorName || part.value}`);
        } else if (part.kind === 'fillColor') {
          const ok = Boolean(shape.fillColor && ph.matchPptColor(shape.fillColor, part.value));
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
            ok = shape.x != null && shape.y != null && shape.x <= doc.slideWidthEmu * 0.25 && shape.y <= doc.slideHeightEmu * 0.22;
          } else if (part.value === 'centerX') {
            const cx = shape.x != null && shape.cx != null ? shape.x + shape.cx / 2 : null;
            ok = cx != null && Math.abs(cx - doc.slideWidthEmu / 2) <= doc.slideWidthEmu * 0.12;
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
        detail: status === 'ok' ? `${check.label}: rendben.` : errs.join('; ') + '.',
      };
    }

    case 'pptx_image': {
      const slide = doc.slides[check.slideIndex];
      const parts = check.parts || [];
      if (!slide) {
        return { label: check.label, score: 0, max, status: 'fail', detail: `A(z) ${check.slideIndex + 1}. dia nem található.` };
      }
      const pic = slide.pictures[check.imageIndex || 0];
      if (!pic) {
        return { label: check.label, score: 0, max, status: 'fail', detail: `A(z) ${check.slideIndex + 1}. dián nem található beszúrt kép.` };
      }

      let score = 0;
      const errs = [];
      for (const part of parts) {
        const pts = part.points || 1;
        if (part.kind === 'exists') {
          score += pts;
        } else if (part.kind === 'correctMedia') {
          const accepted = Array.isArray(part.sha1) ? part.sha1 : [part.sha1];
          const ok = accepted.some((sh) => pic.mediaHashes.includes(sh));
          if (ok) score += pts;
          else errs.push('nem az eredeti (elvárt) kép lett beszúrva');
        } else if (part.kind === 'coversSlide') {
          if (pic.coversSlide) score += pts;
          else errs.push('a kép nem fedi le teljesen a diát (fehér csík maradt)');
        } else if (part.kind === 'fillsHeight') {
          if (pic.fillsHeight) score += pts;
          else errs.push('a kép magassága nem éri el a dia magasságát');
        } else if (part.kind === 'side') {
          if (pic.side === part.value) score += pts;
          else errs.push(`a kép nem a dia ${part.value === 'left' ? 'bal' : 'jobb'} oldalán van`);
        } else if (part.kind === 'behindText') {
          const titleShape = slide.shapes.find((s) => s.text.length > 0 && normText(s.text).includes(normText(part.textContains || '')));
          const ok = Boolean(titleShape && pic.orderIndex < titleShape.orderIndex);
          if (ok) score += pts;
          else errs.push('a kép nincs hátraküldve a felirat mögé');
        } else if (part.kind === 'bgRemoved') {
          if (pic.hasBgRemoval) score += pts;
          else errs.push('a kép háttere nem lett eltávolítva');
        }
      }

      const status = score === max ? 'ok' : score > 0 ? 'partial' : 'fail';
      return {
        label: check.label,
        score,
        max,
        status,
        detail: status === 'ok' ? `${check.label}: rendben.` : errs.join('; ') + '.',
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
        ok = Boolean(slide.bgColor && refSlide && refSlide.bgSig && slide.bgSig === refSlide.bgSig);
      } else if (check.colorCategory) {
        ok = Boolean(slide.bgColor && ph.matchPptColor(slide.bgColor, check.colorCategory));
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
      const circles = slide.shapes.filter((s) => s.isCircle);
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
          if (circles.length === 4 && circles.every((c) => c.lnColor && ph.matchPptColor(c.lnColor, 'gray'))) score += pts;
          else errs.push('nem minden kör szürke körvonalú');
        } else if (part.kind === 'outlineWidth16') {
          if (circles.length === 4 && circles.every((c) => c.lnWidthPt != null && Math.abs(c.lnWidthPt - 16) <= 0.5)) score += pts;
          else errs.push('a körvonal vastagsága nem pontosan 16 pt minden körnél');
        } else if (part.kind === 'offsetOverlap') {
          if (circles.length === 4) {
            const sorted = [...circles].sort((a, b) => a.x - b.x);
            const overlaps = sorted.slice(0, 3).every((c, i) => {
              const next = sorted[i + 1];
              const dx = next.x - c.x;
              return dx > c.cx * 0.25 && dx < c.cx * 0.95;
            });
            if (overlaps) score += pts;
            else errs.push('a 4 kör nincs egymáshoz képest átfedően eltolva');
          } else {
            errs.push('a 4 kör eltolása nem ellenőrizhető');
          }
        } else if (part.kind === 'centered') {
          if (circles.length === 4) {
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
      const oct = slide.shapes.find((s) => s.prst === 'octagon');
      const post = slide.shapes.find((s) => s.prst === 'rect' && !s.text && s.cy > s.cx * 1.5);
      const parts = check.parts || [];
      let score = 0;
      const errs = [];

      for (const part of parts) {
        const pts = part.points || 1;
        if (part.kind === 'octagonExists') {
          if (oct) score += pts;
          else errs.push('hiányzik a nyolcszög alakzat');
        } else if (part.kind === 'octagonRedFill') {
          if (oct && oct.fillColor && ph.matchPptColor(oct.fillColor, 'red')) score += pts;
          else errs.push('a nyolcszög kitöltése nem piros');
        } else if (part.kind === 'octagonWhiteOutline16') {
          const whiteOk = Boolean(oct && oct.lnColor && ph.matchPptColor(oct.lnColor, 'white'));
          const widthOk = Boolean(oct && oct.lnWidthPt != null && Math.abs(oct.lnWidthPt - 16) <= 0.5);
          if (whiteOk && widthOk) score += pts;
          else errs.push('a nyolcszög körvonala nem fehér és 16 pt vastag');
        } else if (part.kind === 'postExistsGray') {
          if (post && post.fillColor && ph.matchPptColor(post.fillColor, 'darkgray')) score += pts;
          else errs.push('hiányzik az álló, sötétszürke oszlop téglalap');
        } else if (part.kind === 'postNoOutline') {
          if (post && post.lnNoFill) score += pts;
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
      const anims = slide.animations || [];
      const picAnim = anims.find((a) => a.targetKind === 'pic');
      const textAnims = anims.filter((a) => a.targetKind === 'shape' && a.targetText);
      const titleAnim = textAnims.find((a) => normText(a.targetText) === normText(check.titleText)) || textAnims[0];
      const subAnim = textAnims.find((a) => a !== titleAnim) || textAnims[1];

      const parts = check.parts || [];
      let score = 0;
      const errs = [];

      for (const part of parts) {
        const pts = part.points || 1;
        if (part.kind === 'picFade') {
          // presetID 10 = Elhalványulás (Fade)
          if (picAnim && picAnim.presetId === 10) score += pts;
          else errs.push('a képnek nincs Elhalványulás animációja');
        } else if (part.kind === 'picDur1s') {
          if (picAnim && picAnim.durMs === 1000) score += pts;
          else errs.push(`a kép animációjának időtartama nem 1 mp (${picAnim ? picAnim.durMs + ' ms' : 'nincs'})`);
        } else if (part.kind === 'textsFlyIn') {
          // presetID 2 = Beúszás (Fly In)
          const ok = Boolean(titleAnim && subAnim && titleAnim.presetId === 2 && subAnim.presetId === 2);
          if (ok) score += pts;
          else errs.push('nem mindkét felirat Beúszás animációjú');
        } else if (part.kind === 'textsDur1s') {
          const ok = Boolean(titleAnim && subAnim && titleAnim.durMs === 1000 && subAnim.durMs === 1000);
          if (ok) score += pts;
          else errs.push('a feliratok animációjának időtartama nem 1 mp');
        } else if (part.kind === 'textsDirection') {
          // presetSubtype: 2 = jobbról (ha a felirat jobb oldalon), 8 = balról (ha a felirat bal oldalon)
          const expectedSubtype = check.expectedTextSide === 'right' ? 2 : 8;
          const ok = Boolean(titleAnim && subAnim && titleAnim.presetSubtype === expectedSubtype && subAnim.presetSubtype === expectedSubtype);
          if (ok) score += pts;
          else errs.push(`a beúszás iránya nem egyezik a feliratok oldalával (${check.expectedTextSide === 'right' ? 'jobbról' : 'balról'})`);
        } else if (part.kind === 'orderPicTitleSub') {
          const iPic = picAnim ? anims.indexOf(picAnim) : -1;
          const iTitle = titleAnim ? anims.indexOf(titleAnim) : -1;
          const iSub = subAnim ? anims.indexOf(subAnim) : -1;
          if (iPic >= 0 && iTitle > iPic && iSub > iTitle) score += pts;
          else errs.push('az animációk sorrendje nem: kép → cím → alcím');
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
  const ctx = { doc, filename };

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
    items.push({
      id: item.id,
      title: item.title,
      ...(slideNumber ? { slideNumber } : {}),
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
  const previewResult = doc.slideCount > 0
    ? await renderPptxSlidePreviews(buffer, options)
    : { available: false, slides: [], notice: '' };

  return {
    rubricId: rubric.id,
    rubricVersion: rubric.rubricVersion || '2026.2',
    rubricTitle: rubric.title,
    studentName: studentName || filename.replace(/\.pptx$/i, ''),
    filename,
    sheetName: `PowerPoint bemutató (${doc.slideCount} dia)`,
    evaluatedAt: new Date().toISOString(),
    score: totalScore,
    maxScore: totalMax,
    percent,
    grade,
    thresholds: h.buildThresholds(totalMax),
    slidePreviews: previewResult.slides,
    slidePreviewNotice: previewResult.notice,
    items,
  };
}

module.exports = {
  evaluatePptxDocument,
};
