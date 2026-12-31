const h = require('./helpers');
const wh = require('./wordHelpers');

function findParagraph(doc, selector) {
  if (!selector) return null;
  if (typeof selector.index === 'number') {
    return doc.paragraphs[selector.index] || null;
  }
  const allPs = selector.includeTables
    ? [...doc.paragraphs, ...(doc.tables || []).flatMap((t) => t.rows.flatMap((r) => r.cells.flatMap((c) => c.paragraphs)))]
    : doc.paragraphs;
  if (selector.exactText) {
    const target = selector.exactText.toLowerCase().replace(/\s+/g, '');
    return allPs.find((p) => p.text.toLowerCase().replace(/\s+/g, '') === target) || null;
  }
  if (selector.emptyBetweenContains && Array.isArray(selector.emptyBetweenContains) && selector.emptyBetweenContains.length === 2) {
    const [a, b] = selector.emptyBetweenContains.map((s) => s.toLowerCase().replace(/\s+/g, ''));
    const i1 = doc.paragraphs.findIndex((p) => p.text.toLowerCase().replace(/\s+/g, '').includes(a));
    const i2 = doc.paragraphs.findIndex((p) => p.text.toLowerCase().replace(/\s+/g, '').includes(b));
    if (i1 >= 0 && i2 > i1) {
      return doc.paragraphs.slice(i1 + 1, i2).find((p) => p.trimmedText.length === 0) || null;
    }
    return null;
  }
  if (selector.contains) {
    const target = selector.contains.toLowerCase().replace(/\s+/g, '');
    const exact = allPs.find((p) => p.text.toLowerCase().replace(/\s+/g, '').includes(target));
    if (exact) return exact;
    if (typeof selector.fallbackAfterIndex === 'number') {
      return doc.paragraphs.find((p, i) => i > selector.fallbackAfterIndex && p.trimmedText.length > 0 && p.symbols.length === 0) || null;
    }
    return null;
  }
  if (selector.startsWith) {
    const target = selector.startsWith.toLowerCase().replace(/\s+/g, '');
    return allPs.find((p) => p.text.toLowerCase().replace(/\s+/g, '').startsWith(target)) || null;
  }
  if (selector.hasSymbols) {
    return allPs.find((p) => p.symbols.length >= (selector.minSymbols || 1)) || null;
  }
  return null;
}

function getExpectedCheckMax(check) {
  if (check.perParagraph) {
    if (Array.isArray(check.paragraphRange) && check.paragraphRange.length === 2) {
      return (check.paragraphRange[1] - check.paragraphRange[0]) + 1;
    }
    if (Array.isArray(check.paragraphsContains)) {
      return check.paragraphsContains.length;
    }
  }
  if (typeof check.points === 'number') return check.points;
  return 1;
}

function getExpectedTargetCount(check, foundCount) {
  if (Array.isArray(check.paragraphRange) && check.paragraphRange.length === 2) {
    return (check.paragraphRange[1] - check.paragraphRange[0]) + 1;
  }
  if (Array.isArray(check.paragraphsContains)) {
    return check.paragraphsContains.length;
  }
  return foundCount;
}

function getTargetParagraphs(doc, check) {
  if (check.paragraphRange) {
    const [s, e] = check.paragraphRange;
    return doc.paragraphs.slice(s, e + 1);
  }
  if (check.paragraphsContains) {
    return check.paragraphsContains
      .map((c) => findParagraph(doc, { contains: c }))
      .filter(Boolean);
  }
  if (check.afterParagraphContains) {
    const target = check.afterParagraphContains.toLowerCase().replace(/\s+/g, '');
    const anchorIdx = doc.paragraphs.findIndex((p) => p.text.toLowerCase().replace(/\s+/g, '').includes(target));
    if (anchorIdx < 0) return [];
    return doc.paragraphs.slice(anchorIdx + 1);
  }
  if (check.allNonEmpty) {
    return doc.paragraphs.filter((p) => p.trimmedText.length > 0);
  }
  const single = findParagraph(doc, check.selector || check);
  return single ? [single] : [];
}

function evaluateWordCheck(check, ctx) {
  const { doc, filename } = ctx;

  switch (check.type) {
    case 'filename_exact': {
      const base = filename.replace(/\.docx$/i, '').trim();
      const accepted = Array.isArray(check.accepted) ? check.accepted : [check.expected];
      if (accepted.some((a) => base.toLowerCase() === a.trim().toLowerCase())) {
        return { label: check.label, score: check.points, max: check.points, status: 'ok', detail: `Helyes fájlnév: „${filename}”.` };
      }
      if (accepted.some((a) => h.stripAccents(base) === h.stripAccents(a) || h.stripAccents(base).includes(h.stripAccents(a)))) {
        const partial = Math.max(1, Math.floor(check.points / 2));
        return { label: check.label, score: partial, max: check.points, status: 'partial', detail: `Apró eltérés vagy ékezethiba a fájlnévben („${filename}”). Elvárt: „${accepted[0]}.docx”.` };
      }
      return { label: check.label, score: 0, max: check.points, status: 'fail', detail: `Eltérő fájlnév: „${filename}”. Elvárt: „${accepted[0]}.docx”.` };
    }

    case 'word_orientation': {
      const ok = doc.orientation === check.expected;
      const hu = { landscape: 'fekvő', portrait: 'álló' };
      return {
        label: check.label,
        score: ok ? check.points : 0,
        max: check.points,
        status: ok ? 'ok' : 'fail',
        detail: ok
          ? `Megfelelő (${hu[check.expected]}) tájolás.`
          : `Hibás tájolás (${hu[doc.orientation]}). Elvárt: ${hu[check.expected]}.`,
      };
    }

    case 'word_paragraph_exists': {
      const accepted = Array.isArray(check.acceptedTexts) ? check.acceptedTexts : [check.expectedText];
      let found = false;
      if (check.strictExact) {
        const normStrict = (s) => String(s || '').trim().replace(/\s+/g, ' ');
        const strictAccepted = accepted.map(normStrict);
        found = doc.paragraphs.some((p) => strictAccepted.includes(normStrict(p.text)));
      } else {
        const normAccepted = accepted.map((t) => h.normalizeStr(t).toLowerCase());
        found = doc.paragraphs.some((p) => {
          const normP = h.normalizeStr(p.text).toLowerCase();
          return normAccepted.some((a) => normP.includes(a) || normP.replace(/\s+/g, '') === a.replace(/\s+/g, ''));
        });
      }
      return {
        label: check.label,
        score: found ? check.points : 0,
        max: check.points,
        status: found ? 'ok' : 'fail',
        detail: found
          ? `A szöveg pontosan megtalálható a dokumentumban.`
          : `Nem található meg pontosan az elvárt szöveg: „${accepted[0]}”${check.strictExact ? ' (kis-/nagybetűre és írásjelekre szigorúan érzékeny)' : ''}.`,
      };
    }

    case 'word_font_family': {
      const ps = getTargetParagraphs(doc, check);
      if (ps.length === 0) {
        return { label: check.label, score: 0, max: check.points, status: 'fail', detail: 'A vizsgálandó bekezdés nem található.' };
      }
      const expected = check.font.toLowerCase();
      let okCount = 0;
      let totalRuns = 0;
      for (const p of ps) {
        for (const r of p.runs) {
          if (!r.text.trim()) continue;
          totalRuns += 1;
          if ((r.font || '').toLowerCase() === expected) okCount += 1;
        }
      }
      const ratio = totalRuns > 0 ? okCount / totalRuns : 0;
      const ok = ratio >= (check.minRatio ?? 0.85);
      return {
        label: check.label,
        score: ok ? check.points : 0,
        max: check.points,
        status: ok ? 'ok' : 'fail',
        detail: ok
          ? `Megfelelő (${check.font}) betűtípus.`
          : `Nem mindenhol ${check.font} a betűtípus (${Math.round(ratio * 100)}% egyezés).`,
      };
    }

    case 'word_single_enter_paragraph': {
      // 1p: pontosan 1 Enter (közvetlenül az előző bekezdés után, nincs üres sor közte)
      // 1p: pontos mondat (strictCase esetén kis-/nagybetűre és írásjelekre is érzékeny)
      const norm = (s) => String(s || '').trim().replace(/\s+/g, ' ');
      const expectedRaw = norm(check.expectedText);
      const matchText = (pText) => check.strictCase
        ? norm(pText) === expectedRaw
        : h.normalizeStr(pText).toLowerCase() === h.normalizeStr(expectedRaw).toLowerCase();

      let enterOk = false;
      let textOk = false;
      const errs = [];

      if (typeof check.afterIndex === 'number') {
        const directNext = doc.paragraphs[check.afterIndex + 1];
        enterOk = Boolean(directNext && directNext.trimmedText.length > 0 && directNext.symbols.length === 0);
        if (!enterOk) {
          errs.push('nem pontosan 1 Enterrel kezdődik az új bekezdés a 7. bekezdés után (üres sor vagy hiányzó sortörés)');
        }
        const afterPs = doc.paragraphs.slice(check.afterIndex + 1);
        textOk = afterPs.some((p) => matchText(p.text));
        if (!textOk) {
          errs.push(`hiányzó vagy elírt mondat (elvárt pontosan: „${expectedRaw}”)`);
        }
      } else {
        const idx = doc.paragraphs.findIndex((p) => matchText(p.text));
        textOk = idx >= 0;
        if (textOk && idx > 0) {
          const prev = doc.paragraphs[idx - 1];
          enterOk = prev && prev.trimmedText.length > 0;
        }
        if (!enterOk) errs.push('nem pontosan 1 Enterrel választotta el az előző bekezdéstől');
        if (!textOk) errs.push(`hiányzó vagy elírt mondat („${expectedRaw}”)`);
      }

      const score = (enterOk ? 1 : 0) + (textOk ? 1 : 0);
      const status = score === 2 ? 'ok' : score > 0 ? 'partial' : 'fail';
      const detail = status === 'ok'
        ? 'Pontos 1 Enter és helyes mondat.'
        : errs.join('; ') + '.';
      return { label: check.label, score, max: 2, status, detail };
    }

    case 'word_font_size': {
      const ps = getTargetParagraphs(doc, check);
      const expectedMax = getExpectedCheckMax(check);
      if (ps.length === 0) {
        return { label: check.label, score: 0, max: expectedMax, status: 'fail', detail: 'A vizsgálandó bekezdés nem található.' };
      }
      if (check.perParagraph) {
        let okP = 0;
        for (const p of ps) {
          const nonEmptyRuns = p.runs.filter((r) => r.text.trim().length > 0);
          if (nonEmptyRuns.length > 0 && nonEmptyRuns.every((r) => Math.abs((r.sizePt || 0) - check.sizePt) <= 0.5)) {
            okP += 1;
          }
        }
        const max = expectedMax;
        const score = Math.min(max, okP);
        const status = score === max ? 'ok' : score > 0 ? 'partial' : 'fail';
        return {
          label: check.label,
          score,
          max,
          status,
          detail: status === 'ok' ? `Minden bekezdés ${check.sizePt} pt.` : `${score}/${max} bekezdés felel meg a(z) ${check.sizePt} pt méretnek.`,
        };
      }
      let okCount = 0;
      let totalRuns = 0;
      for (const p of ps) {
        for (const r of p.runs) {
          if (!r.text.trim()) continue;
          totalRuns += 1;
          if (Math.abs((r.sizePt || 0) - check.sizePt) <= 0.5) okCount += 1;
        }
      }
      const ratio = totalRuns > 0 ? okCount / totalRuns : 0;
      const ok = ratio >= (check.minRatio ?? 0.85);
      return {
        label: check.label,
        score: ok ? check.points : 0,
        max: check.points,
        status: ok ? 'ok' : 'fail',
        detail: ok
          ? `Megfelelő (${check.sizePt} pt) betűméret.`
          : `Eltérő betűméret (elvárt: ${check.sizePt} pt, egyezés: ${Math.round(ratio * 100)}%).`,
      };
    }

    case 'word_alignment': {
      const ps = getTargetParagraphs(doc, check);
      if (ps.length === 0) {
        return { label: check.label, score: 0, max: check.points, status: 'fail', detail: 'A vizsgálandó bekezdés nem található.' };
      }
      const targetTotal = Math.max(ps.length, getExpectedTargetCount(check, ps.length));
      const okCount = ps.filter((p) => p.jc === check.jc).length;
      const ok = okCount >= Math.ceil(targetTotal * (check.minRatio ?? 0.85));
      const jcHu = { both: 'sorkizárt', center: 'középre zárt', right: 'jobbra zárt', left: 'balra zárt' };
      return {
        label: check.label,
        score: ok ? check.points : 0,
        max: check.points,
        status: ok ? 'ok' : 'fail',
        detail: ok
          ? `Megfelelő (${jcHu[check.jc] || check.jc}) igazítás.`
          : `Nem minden érintett bekezdés ${jcHu[check.jc] || check.jc} (${okCount}/${targetTotal}).`,
      };
    }

    case 'word_spacing': {
      const ps = check.anyParagraph ? doc.paragraphs : getTargetParagraphs(doc, check);
      const expectedMax = check.twoStep ? 2 : getExpectedCheckMax(check);
      if (ps.length === 0) {
        return { label: check.label, score: 0, max: expectedMax, status: 'fail', detail: 'A vizsgálandó bekezdés nem található.' };
      }
      const tol = check.tolerancePt ?? 1.5;
      if (check.twoStep && (check.beforePt != null || check.afterPt != null)) {
        const isBefore = check.beforePt != null;
        const targetVal = isBefore ? check.beforePt : check.afterPt;
        const sideHu = isBefore ? 'előtte' : 'utána';
        const hasAny = ps.some((p) => (isBefore ? (p.spaceBeforePt ?? 0) : (p.spaceAfterPt ?? 0)) > 0);
        const hasExact = ps.some((p) => Math.abs((isBefore ? (p.spaceBeforePt ?? 0) : (p.spaceAfterPt ?? 0)) - targetVal) <= tol);
        const score = (hasAny ? 1 : 0) + (hasExact ? 1 : 0);
        const status = score === 2 ? 'ok' : score > 0 ? 'partial' : 'fail';
        return {
          label: check.label,
          score,
          max: 2,
          status,
          detail: status === 'ok'
            ? `Térköz ${sideHu} (${targetVal} pt) rendben.`
            : hasAny
              ? `Állított be ${sideHu} térközt (+1 p), de az érték nem ${targetVal} pt.`
              : `Hiányzik a térköz ${sideHu} beállítása (elvárt: ${targetVal} pt).`,
        };
      }
      let okCount = 0;
      for (const p of ps) {
        const beforeVal = p.spaceBeforePt ?? 0;
        const afterVal = p.spaceAfterPt ?? doc.defaults.spaceAfterPt ?? 0;
        let match = true;
        if (check.beforePt != null && Math.abs(beforeVal - check.beforePt) > tol) match = false;
        if (check.afterPt != null && Math.abs(afterVal - check.afterPt) > tol) match = false;
        if (check.eitherPt != null) {
          match = Math.abs(beforeVal - check.eitherPt) <= tol || Math.abs(afterVal - check.eitherPt) <= tol;
        }
        if (match) okCount += 1;
      }
      const targetTotal = Math.max(ps.length, getExpectedTargetCount(check, ps.length));
      const max = expectedMax;
      const score = check.perParagraph ? Math.min(max, okCount) : (okCount >= Math.ceil(targetTotal * 0.8) ? max : 0);
      const status = score === max ? 'ok' : score > 0 ? 'partial' : 'fail';
      return {
        label: check.label,
        score,
        max,
        status,
        detail: status === 'ok'
          ? `Térközök rendben (${okCount}/${max} bekezdés).`
          : `Eltérő térköz (${okCount}/${max} bekezdés felel meg).`,
      };
    }

    case 'word_indent': {
      const ps = getTargetParagraphs(doc, check);
      const expectedMax = check.twoStep ? 2 : getExpectedCheckMax(check);
      if (ps.length === 0) {
        return { label: check.label, score: 0, max: expectedMax, status: 'fail', detail: 'A vizsgálandó bekezdés nem található.' };
      }
      const tol = check.toleranceCm ?? 0.25;
      if (check.twoStep && (check.rightCm != null || check.leftCm != null)) {
        const isRight = check.rightCm != null;
        const targetVal = isRight ? check.rightCm : check.leftCm;
        const sideHu = isRight ? 'jobb' : 'bal';
        const p = ps[0];
        const actual = isRight ? (p.rightCm || 0) : (p.leftCm || 0);
        const hasAny = actual > 0.2;
        const hasExact = Math.abs(actual - targetVal) <= tol;
        const score = (hasAny ? 1 : 0) + (hasExact ? 1 : 0);
        const status = score === 2 ? 'ok' : score > 0 ? 'partial' : 'fail';
        return {
          label: check.label,
          score,
          max: 2,
          status,
          detail: status === 'ok'
            ? `${sideHu.charAt(0).toUpperCase() + sideHu.slice(1)} behúzás (${actual} cm) rendben.`
            : hasAny
              ? `Állított be ${sideHu} behúzást (${actual} cm, +1 p), de nem a pontos ${targetVal} cm.`
              : `Hiányzik a ${sideHu} behúzás beállítása (elvárt: ${targetVal} cm).`,
        };
      }
      let okCount = 0;
      for (const p of ps) {
        let match = true;
        if (check.firstLineCm != null && Math.abs((p.firstLineCm || 0) - check.firstLineCm) > tol) match = false;
        if (check.leftCm != null && Math.abs((p.leftCm || 0) - check.leftCm) > tol) match = false;
        if (check.rightCm != null && Math.abs((p.rightCm || 0) - check.rightCm) > tol) match = false;
        if (match) okCount += 1;
      }
      const targetTotal = Math.max(ps.length, getExpectedTargetCount(check, ps.length));
      const max = expectedMax;
      const score = check.perParagraph ? Math.min(max, okCount) : (okCount === targetTotal ? max : 0);
      const status = score === max ? 'ok' : score > 0 ? 'partial' : 'fail';
      return {
        label: check.label,
        score,
        max,
        status,
        detail: status === 'ok'
          ? `Behúzások rendben (${okCount}/${max} bekezdés).`
          : `Eltérő behúzás (${okCount}/${max} bekezdés felel meg).`,
      };
    }

    case 'word_run_style': {
      // Bekezdésen belüli vagy egész bekezdés karakterformázása (bold, italic, underline, smallCaps, color, shd)
      const ps = getTargetParagraphs(doc, check);
      const expectedMax = getExpectedCheckMax(check);
      if (ps.length === 0) {
        return { label: check.label, score: 0, max: expectedMax, status: 'fail', detail: 'A vizsgálandó bekezdés nem található.' };
      }
      let okCount = 0;
      for (const p of ps) {
        const runs = check.substring
          ? wh.getRunsCoveringSubstring(p, check.substring)
          : p.runs.filter((r) => r.text.trim().length > 0);
        if (runs.length === 0 && !check.shdColor) continue;
        let match = true;
        if (check.bold && !runs.every((r) => r.bold)) match = false;
        if (check.italic && !runs.every((r) => r.italic)) match = false;
        if (check.underline && !runs.every((r) => r.underline)) match = false;
        if (check.smallCaps && !runs.every((r) => r.smallCaps)) match = false;
        if (check.color && !runs.every((r) => wh.matchHexColor(r.color, check.color))) match = false;
        if (check.shdColor && !wh.matchHexColor(p.shdFill, check.shdColor)) match = false;
        if (match) okCount += 1;
      }
      const targetTotal = Math.max(ps.length, getExpectedTargetCount(check, ps.length));
      const max = expectedMax;
      const score = check.perParagraph ? Math.min(max, okCount) : (okCount >= Math.ceil(targetTotal * 0.8) ? max : 0);
      const status = score === max ? 'ok' : score > 0 ? 'partial' : 'fail';
      return {
        label: check.label,
        score,
        max,
        status,
        detail: status === 'ok'
          ? `${check.label}: rendben.`
          : `${check.label}: hiányzó vagy eltérő formázás (${okCount}/${max}).`,
      };
    }

    case 'word_substrings_style': {
      // Több részszöveg (pl. 2. mondatok, filmcímek, lila szavak) ellenőrzése
      let score = 0;
      let max = 0;
      const missing = [];

      for (const item of check.items) {
        const p = findParagraph(doc, item.selector);
        const ptsPerProp = item.pointsPerProp || 1;
        const props = check.props || [];
        max += props.length * ptsPerProp;

        const subCandidates = Array.isArray(item.acceptedSubstrings) ? item.acceptedSubstrings : [item.substring];
        const displaySub = subCandidates[0] || '';

        if (!p) {
          missing.push(`„${displaySub.slice(0, 22)}…” (bekezdés nem található)`);
          continue;
        }
        let runs = [];
        for (const cand of subCandidates) {
          const r = wh.getRunsCoveringSubstring(p, cand);
          if (r.length > 0) {
            runs = r;
            break;
          }
        }
        if (runs.length === 0) {
          missing.push(`„${displaySub.slice(0, 22)}…” (szöveg nem található)`);
          continue;
        }

        const notRuns = item.mustNotMatch ? wh.getRunsCoveringSubstring(p, item.mustNotMatch) : [];
        const errs = [];
        for (const prop of props) {
          let ok = false;
          let overFormatted = false;
          if (prop === 'bold') {
            ok = runs.every((r) => r.bold);
            overFormatted = notRuns.length > 0 && notRuns.every((r) => r.bold);
          } else if (prop === 'italic') {
            ok = runs.every((r) => r.italic);
            overFormatted = notRuns.length > 0 && notRuns.every((r) => r.italic);
          } else if (prop === 'underline') {
            ok = runs.every((r) => r.underline);
            overFormatted = notRuns.length > 0 && notRuns.every((r) => r.underline);
          } else if (prop.startsWith('color:')) {
            const cat = prop.split(':')[1];
            ok = runs.every((r) => wh.matchHexColor(r.color, cat));
            overFormatted = notRuns.length > 0 && notRuns.every((r) => wh.matchHexColor(r.color, cat));
          }
          if (ok && !overFormatted) score += ptsPerProp;
          else errs.push(overFormatted ? `${prop} (túlformázva)` : prop);
        }
        if (errs.length > 0) missing.push(`„${displaySub.slice(0, 24)}”${errs.some((e) => e.includes('túlformázva')) ? ' (egész bekezdés formázva)' : ''}`);
      }

      if (check.allMustMatch && typeof check.points === 'number') {
        const allOk = score === max && max > 0;
        return {
          label: check.label,
          score: allOk ? check.points : 0,
          max: check.points,
          status: allOk ? 'ok' : 'fail',
          detail: allOk
            ? `Minden érintett rész formázása helyes.`
            : `Hiányzó formázás: ${missing.slice(0, 5).join(', ')}.`,
        };
      }

      const status = score === max ? 'ok' : score > 0 ? 'partial' : 'fail';
      return {
        label: check.label,
        score,
        max,
        status,
        detail: status === 'ok'
          ? `Minden kijelölt részlet formázása helyes (${max}/${max} pont).`
          : `Hiányzó formázás: ${missing.slice(0, 5).join(', ')}.`,
      };
    }

    case 'word_symbols_row': {
      // 6/02: 4 konkrét szimbólum (túl soknál levonás), 72pt (1p), 4 eltérő szín (4p; fekete is számíthat külön színnek, de 1 szín = 0p)
      const p = doc.paragraphs.find((par) => par.symbols.length >= 1 && par.index >= (check.minIndex || 0))
        || doc.paragraphs[doc.paragraphs.length - 1];
      const syms = p ? p.symbols : [];
      const expectedCount = check.expectedCount || 4;

      let symScore = 0;
      const missingNames = [];
      let excessCount = 0;

      if (Array.isArray(check.expectedSymbols) && check.expectedSymbols.length > 0) {
        let matchedUnique = 0;
        for (const exp of check.expectedSymbols) {
          const expFont = (exp.font || '').toLowerCase();
          const expChar = (exp.char || '').toUpperCase();
          const found = syms.some(
            (s) => (!expFont || (s.font || '').toLowerCase() === expFont) && (s.char || '').toUpperCase() === expChar
          );
          if (found) matchedUnique += 1;
          else missingNames.push(exp.name || exp.char);
        }
        excessCount = Math.max(0, syms.length - expectedCount);
        symScore = Math.max(0, matchedUnique - excessCount);
      } else {
        symScore = Math.min(expectedCount, syms.length);
      }

      const allSized = syms.length > 0 && syms.every((s) => Math.abs((s.sizePt || 0) - check.sizePt) <= 1.5);
      let distinctColors;
      if (check.allowBlackAsColor) {
        distinctColors = new Set(
          syms.map((s) => {
            const c = (s.color || '').toUpperCase();
            return !c || c === 'AUTO' ? '000000' : c;
          })
        );
      } else {
        distinctColors = new Set(
          syms.map((s) => (s.color || '').toUpperCase()).filter((c) => c && c !== 'AUTO' && c !== '000000')
        );
      }
      // Ha csak 1 szín (pl. mind fekete maradt), nincs eltérő szín -> 0p
      const colorScore = distinctColors.size <= 1 ? 0 : Math.min(expectedCount, distinctColors.size);

      const max = expectedCount + 1 + expectedCount;
      const score = symScore + (allSized ? 1 : 0) + colorScore;
      const status = score === max ? 'ok' : score > 0 ? 'partial' : 'fail';
      const detailParts = [];
      if (status === 'ok') {
        detailParts.push(`Mind a(z) ${expectedCount} elvárt szimbólum megvan, ${check.sizePt} pt-os és különböző színű.`);
      } else {
        detailParts.push(`Helyes szimbólumok: ${symScore}/${expectedCount} p${missingNames.length ? ` (hiányzik: ${missingNames.join(', ')})` : ''}${excessCount > 0 ? ` (túl sok szimbólum: ${syms.length} db, −${excessCount} p levonás)` : ''}`);
        detailParts.push(`${check.sizePt} pt: ${allSized ? 'igen' : 'nem'}`);
        detailParts.push(`eltérő színek: ${colorScore}/${expectedCount}`);
      }
      return {
        label: check.label,
        score,
        max,
        status,
        detail: detailParts.join('; ') + (status === 'ok' ? '' : '.'),
      };
    }

    case 'word_symbol_in_paragraph': {
      const p = findParagraph(doc, check.selector);
      if (!p) {
        return { label: check.label, score: 0, max: check.points, status: 'fail', detail: 'A vizsgálandó bekezdés nem található.' };
      }
      if (check.symbolKind === 'envelope' || check.symbolKind === 'phone') {
        const CATALOG = {
          envelope: {
            name: 'levél/boríték',
            fontChars: {
              webdings: ['F09B', 'F0B8', 'F0B9', 'F0BC', 'F0BD', 'F0BE', 'F0BF'],
              wingdings: ['F02A', 'F02B', 'F02C', 'F02D', 'F02E', 'F02F'],
              'wingdings 2': ['F029'],
            },
            unicodeRe: /[\u2709\u{1F4E7}\u{1F4E8}\u{1F4E9}\u{1F48C}\u{1F4EC}\u{1F4ED}\u{1F4EE}]/u,
          },
          phone: {
            name: 'telefon',
            fontChars: {
              webdings: ['F0C8', 'F0C9', 'F0CA'],
              wingdings: ['F028', 'F029'],
              'wingdings 2': ['F027', 'F028'],
            },
            unicodeRe: /[\u260E\u260F\u2706\u{1F4DE}\u{1F4F1}]/u,
          },
        };
        const spec = CATALOG[check.symbolKind];
        const symMatch = p.symbols.some((s) => {
          const f = (s.font || '').toLowerCase();
          const c = (s.char || '').toUpperCase();
          return Array.isArray(spec.fontChars[f]) && spec.fontChars[f].includes(c);
        });
        const unicodeMatch = spec.unicodeRe.test(p.text);
        const ok = symMatch || unicodeMatch;
        return {
          label: check.label,
          score: ok ? check.points : 0,
          max: check.points,
          status: ok ? 'ok' : 'fail',
          detail: ok
            ? `Helyes ${spec.name} ikon megtalálva.`
            : p.symbols.length > 0
              ? `Nem ${spec.name} ikon lett beszúrva a bekezdésbe.`
              : `Hiányzik a ${spec.name} ikon a bekezdésből.`,
        };
      }
      const hasSym = Boolean(p.symbols.length > 0 || /[\u2600-\u27BF\uF000-\uF0FF]/.test(p.text));
      return {
        label: check.label,
        score: hasSym ? check.points : 0,
        max: check.points,
        status: hasSym ? 'ok' : 'fail',
        detail: hasSym ? 'Szimbólum/ikon megtalálva.' : 'Hiányzik a szimbólum/ikon a bekezdésből.',
      };
    }

    case 'word_image': {
      const img = doc.allDrawings[check.imageIndex || 0];
      const parts = check.parts || [];
      const max = check.points ?? parts.reduce((s, p) => s + (p.points || 0), 0);

      const hasEmptyParagraph = (part) => {
        if (part.betweenContains && Array.isArray(part.betweenContains) && part.betweenContains.length === 2) {
          const [firstNeedle, secondNeedle] = part.betweenContains.map((s) => s.toLowerCase().replace(/\s+/g, ''));
          const i1 = doc.paragraphs.findIndex((p) => p.text.toLowerCase().replace(/\s+/g, '').includes(firstNeedle));
          const i2 = doc.paragraphs.findIndex((p) => p.text.toLowerCase().replace(/\s+/g, '').includes(secondNeedle));
          if (i1 >= 0 && i2 > i1) {
            return doc.paragraphs.slice(i1 + 1, i2).some((p) => p.trimmedText.length === 0);
          }
          return false;
        }
        return doc.paragraphs.some((p) => p.trimmedText.length === 0);
      };

      if (!img) {
        let score = 0;
        const errs = ['a kért kép nem található a dokumentumban'];
        for (const part of parts) {
          if (part.kind === 'emptyParagraphExists') {
            if (hasEmptyParagraph(part)) score += part.points;
            else errs.unshift('hiányzik az üres bekezdés (Enter)');
          }
        }
        const status = score === max ? 'ok' : score > 0 ? 'partial' : 'fail';
        return { label: check.label, score, max, status, detail: errs.join('; ') + '.' };
      }

      let score = 0;
      const errs = [];

      for (const part of parts) {
        if (part.kind === 'exists') {
          score += part.points;
        } else if (part.kind === 'emptyParagraphExists') {
          if (hasEmptyParagraph(part)) score += part.points;
          else errs.push('hiányzik az üres bekezdés (Enter) a 2. és 3. szövegbekezdés között');
        } else if (part.kind === 'correctMedia') {
          // W-03: Kizárólag az adott ábra r:embed kapcsolatához tartozó médiafájl SHA-1 lenyomatát vizsgáljuk
          const acceptedHashes = Array.isArray(part.sha1) ? part.sha1 : [part.sha1];
          if (img.mediaHash && acceptedHashes.includes(img.mediaHash)) score += part.points;
          else errs.push('nem a megfelelő (elvárt) kép lett erre a helyre beszúrva');
        } else if (part.kind === 'wrapAny') {
          if (img.wrap && img.wrap !== 'inline') score += part.points;
          else errs.push('nincs körbefuttatás beállítva');
        } else if (part.kind === 'cropTop') {
          const cropped = (img.cropTop || 0) > 0;
          const heightOk = (part.minHeightCm == null || (img.heightCm != null && img.heightCm >= part.minHeightCm))
            && (part.maxHeightCm == null || (img.heightCm != null && img.heightCm <= part.maxHeightCm));
          if (cropped && heightOk) score += part.points;
          else if (!cropped) errs.push('nincs levágás a kép tetejéből');
          else errs.push(`felső levágás után a magasság ${img.heightCm ?? '?'} cm (elvárt: ${part.minHeightCm}–${part.maxHeightCm} cm)`);
        } else if (part.kind === 'cropBottom') {
          const cropped = (img.cropBottom || 0) > 0;
          const heightOk = (part.minHeightCm == null || (img.heightCm != null && img.heightCm >= part.minHeightCm))
            && (part.maxHeightCm == null || (img.heightCm != null && img.heightCm <= part.maxHeightCm));
          if (cropped && heightOk) score += part.points;
          else if (!cropped) errs.push('nincs levágás a kép aljából');
          else errs.push(`alsó levágás után a magasság ${img.heightCm ?? '?'} cm (elvárt: ${part.minHeightCm}–${part.maxHeightCm} cm)`);
        } else if (part.kind === 'heightCm') {
          const tol = part.tolerance ?? 0.6;
          if (img.heightCm != null && Math.abs(img.heightCm - part.value) <= tol) score += part.points;
          else errs.push(`magasság ${img.heightCm ?? '?'} cm (elvárt: ~${part.value} cm)`);
        } else if (part.kind === 'widthCm') {
          const tol = part.tolerance ?? 0.6;
          if (img.widthCm != null && Math.abs(img.widthCm - part.value) <= tol) score += part.points;
          else errs.push(`szélesség ${img.widthCm ?? '?'} cm (elvárt: ~${part.value} cm)`);
        } else if (part.kind === 'wrap') {
          const accepted = Array.isArray(part.value) ? part.value : [part.value];
          if (accepted.includes(img.wrap)) score += part.points;
          else errs.push(`körbefuttatás: ${img.wrap}`);
        } else if (part.kind === 'flipV') {
          if (img.flipV) score += part.points;
          else errs.push('nincs függőlegesen tükrözve');
        } else if (part.kind === 'alignRightMargin') {
          const ok = img.alignH === 'right' || (img.offsetHCm != null && img.offsetHCm >= 8);
          if (ok) score += part.points;
          else errs.push('nincs jobb margóhoz igazítva');
        } else if (part.kind === 'alignTopMargin') {
          const ok = img.alignV === 'top' || (img.offsetVCm != null && img.offsetVCm <= 2.5);
          if (ok) score += part.points;
          else errs.push('nincs felső margóhoz igazítva');
        } else if (part.kind === 'paragraphCenter') {
          if (img.paragraphJc === 'center') score += part.points;
          else errs.push('nincs középre igazítva');
        } else if (part.kind === 'paragraphNoIndent') {
          if ((img.paragraphFirstLineCm || 0) <= 0.2 && (img.paragraphLeftCm || 0) <= 0.2) score += part.points;
          else errs.push('a kép bekezdésének behúzása nem 0 cm');
        }
      }

      const status = score === max ? 'ok' : score > 0 ? 'partial' : 'fail';
      return {
        label: check.label,
        score,
        max,
        status,
        detail: status === 'ok'
          ? `A kép minden tulajdonsága rendben (${img.widthCm}×${img.heightCm} cm).`
          : `Kép eltérések: ${errs.join(', ')}.`,
      };
    }

    case 'word_bullet_list': {
      const bulletPs = doc.paragraphs.filter((p) => p.numId != null);
      if (bulletPs.length === 0) {
        return { label: check.label, score: 0, max: check.points, status: 'fail', detail: 'Nem található felsorolás a dokumentumban.' };
      }
      const numDef = doc.numberingMap[bulletPs[0].numId] || {};
      let score = 0;
      const errs = [];
      // 1p: felsorolás létezik (négyzet vagy szimbólum jel)
      if (numDef.numFmt === 'bullet' || bulletPs.length >= 3) score += 1;
      else errs.push('hiányzó felsorolásjel');
      // 1p: zöld színű jel (ha van szín megadva a numbering.xml-ben vagy a bekezdésben)
      if (check.color) {
        const colorOk = wh.matchHexColor(numDef.color, check.color);
        if (colorOk) score += 1;
        else errs.push(`a felsorolásjel színe nem ${check.colorName || check.color}`);
      }
      const status = score === check.points ? 'ok' : score > 0 ? 'partial' : 'fail';
      return {
        label: check.label,
        score,
        max: check.points,
        status,
        detail: status === 'ok'
          ? `Felsorolás (${bulletPs.length} elem) rendben.`
          : errs.join(', ') + '.',
      };
    }

    case 'word_single_line_spacing': {
      const ps = getTargetParagraphs(doc, check);
      const okCount = ps.filter((p) => p.lineSpacing == null || p.lineSpacing <= 260).length;
      const ok = ps.length > 0 && okCount >= Math.ceil(ps.length * 0.85);
      return {
        label: check.label,
        score: ok ? check.points : 0,
        max: check.points,
        status: ok ? 'ok' : 'fail',
        detail: ok ? 'Szimpla sorköz rendben.' : 'Nem szimpla a sorköz minden bekezdésben.',
      };
    }

    case 'word_line_spacing': {
      // Pl. 1,15 sorköz = 276 twip (tolerancia +-20)
      const ps = getTargetParagraphs(doc, check);
      const targetTwip = Math.round((check.multiple || 1.15) * 240);
      const okCount = ps.filter((p) => p.lineSpacing == null || Math.abs(p.lineSpacing - targetTwip) <= 25).length;
      const ok = ps.length > 0 && okCount >= Math.ceil(ps.length * 0.8);
      return {
        label: check.label,
        score: ok ? check.points : 0,
        max: check.points,
        status: ok ? 'ok' : 'fail',
        detail: ok ? `Sorköz (${check.multiple}) rendben.` : `Eltérő sorköz (elvárt: ${check.multiple}).`,
      };
    }

    case 'word_first_letters_color': {
      const p = findParagraph(doc, check.selector);
      if (!p) return { label: check.label, score: 0, max: check.points, status: 'fail', detail: 'A bekezdés nem található.' };
      const nonEmptyRuns = p.runs.filter((r) => r.text.trim().length > 0);
      const coloredRuns = nonEmptyRuns.filter((r) => wh.matchHexColor(r.color, check.color));
      const hasLongColored = coloredRuns.some((r) => r.text.trim().length > 1);
      const singleLetterColored = coloredRuns.filter((r) => r.text.trim().length === 1);
      const ok = !hasLongColored && singleLetterColored.length >= (check.minCount || 2);
      return {
        label: check.label,
        score: ok ? check.points : 0,
        max: check.points,
        status: ok ? 'ok' : 'fail',
        detail: ok
          ? 'A kezdőbetűk színe megfelelő.'
          : hasLongColored
            ? `Nem csak a kezdőbetűk ${check.colorName || check.color} színűek (túlformázás).`
            : `Hiányzik a kezdőbetűk (${check.colorName || check.color}) színezése.`,
      };
    }

    case 'word_paragraph_border': {
      const ps = getTargetParagraphs(doc, check);
      if (ps.length === 0) return { label: check.label, score: 0, max: check.points, status: 'fail', detail: 'A vizsgált bekezdések nem találhatók.' };
      const targetSpace = check.spacePt || 12;
      const strict = Boolean(check.strictAll);
      const hasBdr = strict
        ? ps.every((p) => p.borderInfo && p.borderInfo.sidesCount >= 4)
        : ps.some((p) => p.borderInfo && p.borderInfo.sidesCount >= 2);
      const hasDist = strict
        ? ps.every((p) => p.borderInfo && p.borderInfo.spaces.length >= 4 && p.borderInfo.spaces.every((s) => s === targetSpace))
        : ps.some((p) => p.borderInfo && p.borderInfo.spaces.some((s) => Math.abs(s - targetSpace) <= 2));
      const hasShd = strict
        ? ps.every((p) => wh.matchHexColor(p.shdFill, check.shdColor || 'lightgray'))
        : ps.some((p) => wh.matchHexColor(p.shdFill, check.shdColor || 'gray'));
      let score = 0;
      const errs = [];
      if (hasBdr) score += 1; else errs.push('hiányzó szegély');
      if (hasDist) score += 1; else errs.push(`távolság nem pontosan ${targetSpace} pt mind a 4 oldalon`);
      if (hasShd) score += 1; else errs.push('hiányzó vagy nem megfelelő halványszürke árnyékolás');
      const status = score === 3 ? 'ok' : score > 0 ? 'partial' : 'fail';
      return {
        label: check.label,
        score,
        max: 3,
        status,
        detail: status === 'ok' ? `Szegély, pontos ${targetSpace} pt távolság és halványszürke árnyékolás rendben.` : errs.join(', ') + '.',
      };
    }

    case 'word_not_bold_and_commas': {
      const headingIdx = doc.paragraphs.findIndex((p) => p.text.toLowerCase().includes('területe'));
      const searchSpace = headingIdx >= 0 ? doc.paragraphs.slice(headingIdx + 1) : doc.paragraphs;
      const ps = searchSpace.filter((p) => /hunyad|fehér|aranyos|torda|kolozs|doboka|küküllő|maros|udvarhely|fogaras|csík|háromszék|kraszna|beszterce|szolnok/i.test(p.text));
      if (ps.length === 0) return { label: check.label, score: 0, max: 2, status: 'fail', detail: 'A területek felsorolása nem található.' };
      const notBold = ps.every((p) => p.runs.filter((r) => r.text.trim()).every((r) => !r.bold));
      const hasCommas = ps.some((p) => p.text.includes(','));
      let score = (notBold ? 1 : 0) + (hasCommas ? 1 : 0);
      const status = score === 2 ? 'ok' : score > 0 ? 'partial' : 'fail';
      return {
        label: check.label,
        score,
        max: 2,
        status,
        detail: status === 'ok' ? 'Nem félkövér és vesszőkkel tagolt.' : `${notBold ? '' : 'félkövér maradt; '}${hasCommas ? '' : 'hiányoznak a vesszők'}`.trim(),
      };
    }

    case 'word_table_dimensions': {
      const tbl = doc.tables[check.tableIndex || 0];
      if (!tbl) return { label: check.label, score: 0, max: check.points, status: 'fail', detail: 'Nem található táblázat a dokumentumban.' };
      let score = 0;
      const errs = [];
      if (tbl.rowCount === check.rows || (check.minRows && tbl.rowCount >= check.minRows)) score += 1;
      else errs.push(`sorok száma: ${tbl.rowCount} (elvárt: ${check.rows})`);
      if (tbl.colCount === check.cols) score += 1;
      else errs.push(`oszlopok száma: ${tbl.colCount} (elvárt: ${check.cols})`);
      const status = score === 2 ? 'ok' : score > 0 ? 'partial' : 'fail';
      return {
        label: check.label,
        score,
        max: 2,
        status,
        detail: status === 'ok' ? `Táblázat mérete megfelelő (${tbl.rowCount} sor × ${tbl.colCount} oszlop).` : errs.join(', ') + '.',
      };
    }

    case 'word_table_row_check': {
      const tbl = doc.tables[check.tableIndex || 0];
      if (!tbl || !tbl.rows[check.rowIndex]) {
        return { label: check.label, score: 0, max: check.points, status: 'fail', detail: `A táblázat ${check.rowIndex + 1}. sora nem található.` };
      }
      const row = tbl.rows[check.rowIndex];
      const cells = check.cellIndices ? check.cellIndices.map((i) => row.cells[i]).filter(Boolean) : row.cells;
      const allPs = cells.flatMap((c) => c.paragraphs).filter((p) => p.trimmedText.length > 0);
      const allRuns = allPs.flatMap((p) => p.runs).filter((r) => r.text.trim().length > 0);

      let score = 0;
      let max = 0;
      const errs = [];

      if (check.expectGridSpan) {
        max += 1;
        if (cells.some((c) => c.gridSpan >= check.expectGridSpan)) score += 1;
        else errs.push(`hiányzó cellaegyesítés (${check.expectGridSpan} oszlop)`);
      }
      if (check.expectCenter) {
        max += 1;
        if (allPs.length > 0 && allPs.every((p) => p.jc === 'center')) score += 1;
        else errs.push('nem középre igazított');
      }
      if (check.expectBold) {
        max += 1;
        if (allRuns.length > 0 && allRuns.every((r) => r.bold)) score += 1;
        else errs.push('nem félkövér');
      }
      if (check.expectItalic) {
        max += 1;
        if (allRuns.length > 0 && allRuns.every((r) => r.italic)) score += 1;
        else errs.push('nem dőlt');
      }
      if (check.expectSizePt) {
        max += 1;
        const sizeTol = check.sizeTolerancePt ?? 0;
        if (allRuns.length > 0 && allRuns.every((r) => Math.abs((r.sizePt || 0) - check.expectSizePt) <= sizeTol)) score += 1;
        else errs.push(`nem pontosan ${check.expectSizePt} pt`);
      }
      if (check.expectAfterPt != null) {
        const spTol = check.spacingTolerancePt ?? 0;
        if (check.twoStepAfterPt) {
          max += 2;
          const hasAny = allPs.some((p) => (p.spaceAfterPt ?? 0) > 0);
          const hasExact = allPs.some((p) => Math.abs((p.spaceAfterPt ?? 0) - check.expectAfterPt) <= spTol);
          score += (hasAny ? 1 : 0) + (hasExact ? 1 : 0);
          if (!hasAny) errs.push(`hiányzik a térköz utána (elvárt: ${check.expectAfterPt} pt)`);
          else if (!hasExact) errs.push(`állított be utána térközt (+1 p), de nem pontosan ${check.expectAfterPt} pt`);
        } else {
          max += 1;
          if (allPs.some((p) => Math.abs((p.spaceAfterPt ?? 0) - check.expectAfterPt) <= spTol)) score += 1;
          else errs.push(`térköz utána nem pontosan ${check.expectAfterPt} pt`);
        }
      }
      if (check.expectNoOuterBorder) {
        max += check.points || 2;
        const isCellHidden = (c) =>
          c.borders.top === 'nil' || c.borders.top === 'none' ||
          c.borders.left === 'nil' || c.borders.left === 'none' ||
          c.borders.right === 'nil' || c.borders.right === 'none' ||
          c.borders.bottom === 'nil' || c.borders.bottom === 'none';
        if (check.strictNoBorder) {
          const okAll = cells.length > 0 && cells.every(isCellHidden);
          if (okAll) score += (check.points || 2);
          else errs.push('nem minden érintett üres cella szegélye lett elrejtve');
        } else {
          const hiddenCount = cells.filter(isCellHidden).length;
          if (hiddenCount > 0) score += (check.points || 2);
          else errs.push('szegély nincs elrejtve');
        }
      }

      const finalMax = max || check.points || 1;
      const status = score === finalMax ? 'ok' : score > 0 ? 'partial' : 'fail';
      return {
        label: check.label,
        score,
        max: finalMax,
        status,
        detail: status === 'ok' ? `${check.label}: rendben.` : `${check.label}: ${errs.join(', ')}.`,
      };
    }

    case 'word_table_col_check': {
      const tbl = doc.tables[check.tableIndex || 0];
      if (!tbl) return { label: check.label, score: 0, max: check.points, status: 'fail', detail: 'Nem található táblázat.' };
      const rows = tbl.rows.slice(check.rowStart, check.rowEnd + 1);
      const cells = rows.map((r) => r.cells[check.colIndex]).filter(Boolean);
      const allPs = cells.flatMap((c) => c.paragraphs).filter((p) => p.trimmedText.length > 0);
      const allRuns = allPs.flatMap((p) => p.runs).filter((r) => r.text.trim().length > 0);

      let score = 0;
      let max = 0;
      const errs = [];

      if (check.expectVMerge) {
        max += 1;
        if (check.strictVMerge) {
          const okMerge = cells.length >= 2 && cells[0].vMerge === 'restart' && cells.slice(1).every((c) => c.vMerge === 'continue');
          if (okMerge) score += 1;
          else errs.push('nem az összes érintett sor lett függőlegesen egyesítve');
        } else if (cells.some((c) => c.vMerge === 'restart')) {
          score += 1;
        } else {
          errs.push('hiányzó függőleges egyesítés');
        }
      }
      if (check.expectVerticalText) {
        max += 1;
        if (cells.some((c) => c.textDirection && c.textDirection.toLowerCase().includes('lr'))) score += 1;
        else errs.push('hiányzó függőleges szövegirány');
      }
      if (check.expectBold) {
        max += 1;
        if (allRuns.length > 0 && allRuns.every((r) => r.bold)) score += 1;
        else errs.push('nem félkövér');
      }
      if (check.expectItalic) {
        max += 1;
        if (allRuns.length > 0 && allRuns.every((r) => r.italic)) score += 1;
        else errs.push('nem dőlt');
      }
      if (check.expectCenter) {
        max += 1;
        if (allPs.length > 0 && allPs.every((p) => p.jc === 'center')) score += 1;
        else errs.push('nem középre zárt');
      }

      const finalMax = max || check.points || 1;
      const status = score === finalMax ? 'ok' : score > 0 ? 'partial' : 'fail';
      return {
        label: check.label,
        score,
        max: finalMax,
        status,
        detail: status === 'ok' ? `${check.label}: rendben.` : `${check.label}: ${errs.join(', ')}.`,
      };
    }

    case 'word_table_colors': {
      const tbl = doc.tables[check.tableIndex || 0];
      if (!tbl) return { label: check.label, score: 0, max: check.points, status: 'fail', detail: 'Nem található táblázat.' };

      if (check.alternatingOrange) {
        let score = 0;
        const errs = [];
        const rowFills = tbl.rows.map((r) => r.cells.map((c) => c.shdFill).filter(Boolean));
        const allOrange = rowFills.length >= 2 && rowFills.every((fills) => fills.length > 0 && fills.every((hx) => wh.matchHexColor(hx, 'table_orange')));
        if (allOrange) score += 1;
        else errs.push('nem minden sor Narancs, 2. jelölőszín árnyalatú');
        const oddColor = (rowFills[0]?.[0] || '').toUpperCase();
        const evenColor = (rowFills[1]?.[0] || '').toUpperCase();
        const alternates = Boolean(oddColor && evenColor && oddColor !== evenColor)
          && rowFills.every((fills, idx) => fills.every((hx) => hx.toUpperCase() === (idx % 2 === 0 ? oddColor : evenColor)));
        if (allOrange && alternates) score += 1;
        else if (allOrange) errs.push('a páratlan és páros sorok színe nem váltakozik');
        const max = check.points || 2;
        const status = score === max ? 'ok' : score > 0 ? 'partial' : 'fail';
        return {
          label: check.label,
          score,
          max,
          status,
          detail: status === 'ok' ? 'Váltakozó narancs sorok rendben.' : errs.join('; ') + '.',
        };
      }

      if (Array.isArray(check.blocks) && check.blocks.length > 0) {
        let score = 0;
        const missing = [];
        for (const blk of check.blocks) {
          const targetCells = [];
          for (const rc of blk.cells || []) {
            const row = tbl.rows[rc.r];
            if (row && row.cells[rc.c]) targetCells.push(row.cells[rc.c]);
          }
          const ok = targetCells.length > 0 && targetCells.every((c) => wh.matchHexColor(c.shdFill, blk.color));
          if (ok) score += 1;
          else missing.push(blk.name || blk.color);
        }
        const max = check.blocks.length;
        const status = score === max ? 'ok' : score > 0 ? 'partial' : 'fail';
        return {
          label: check.label,
          score,
          max,
          status,
          detail: status === 'ok'
            ? 'A táblázat összes háttérszín-blokkja rendben.'
            : `Hiányzó vagy hibás háttérszín: ${missing.join(', ')}.`,
        };
      }

      const allFills = tbl.rows.flatMap((r) => r.cells.map((c) => c.shdFill)).filter(Boolean);
      let score = 0;
      const missing = [];
      for (const cat of check.colors || []) {
        if (allFills.some((hex) => wh.matchHexColor(hex, cat))) score += 1;
        else missing.push(cat);
      }
      const max = (check.colors || []).length;
      const status = score === max ? 'ok' : score > 0 ? 'partial' : 'fail';
      return {
        label: check.label,
        score,
        max,
        status,
        detail: status === 'ok' ? 'A táblázat háttérszínei rendben.' : `Hiányzó háttérszín(ek): ${missing.join(', ')}.`,
      };
    }

    case 'word_table_font_and_spacing': {
      const tbl = doc.tables[check.tableIndex || 0];
      if (!tbl) return { label: check.label, score: 0, max: check.points, status: 'fail', detail: 'Nem található táblázat.' };
      const allPs = tbl.rows.flatMap((r) => r.cells.flatMap((c) => c.paragraphs));
      const excludeNeedle = check.excludeContains ? check.excludeContains.toLowerCase().replace(/\s+/g, '') : null;
      const filteredPs = excludeNeedle
        ? allPs.filter((p) => !p.text.toLowerCase().replace(/\s+/g, '').includes(excludeNeedle))
        : allPs;
      const allRuns = filteredPs.flatMap((p) => p.runs).filter((r) => r.text.trim().length > 0);

      if (check.mode === 'font') {
        const okCount = allRuns.filter((r) => (r.font || '').toLowerCase() === check.font.toLowerCase()).length;
        const ok = allRuns.length > 0 && okCount / allRuns.length >= (check.minRatio ?? 0.8);
        return { label: check.label, score: ok ? check.points : 0, max: check.points, status: ok ? 'ok' : 'fail', detail: ok ? `${check.font} betűtípus rendben.` : `Nem mindenhol ${check.font} a betűtípus (${Math.round((okCount / Math.max(1, allRuns.length)) * 100)}%).` };
      }
      if (check.mode === 'size') {
        const tol = check.tolerancePt ?? 0;
        const okCount = allRuns.filter((r) => Math.abs((r.sizePt || 0) - check.sizePt) <= tol).length;
        const ok = allRuns.length > 0 && okCount / allRuns.length >= (check.minRatio ?? 0.8);
        return { label: check.label, score: ok ? check.points : 0, max: check.points, status: ok ? 'ok' : 'fail', detail: ok ? `${check.sizePt} pt betűméret rendben.` : `Nem mindenhol pontosan ${check.sizePt} pt a betűméret (${Math.round((okCount / Math.max(1, allRuns.length)) * 100)}%).` };
      }
      if (check.mode === 'spacing') {
        const tol = check.tolerancePt ?? 0;
        // Törzsbekezdések: kizárjuk a címet és a teljesen üres (szöveg és tabulátor nélküli) fejléc/vMerge cellákat
        const bodyPs = filteredPs.filter((p) => p.trimmedText.length > 0 || p.hasTabChar);
        // Az utolsó pontsor (aláírás fölött) utána 0 pt lehet, azt az afterPt ellenőrzésből kivesszük
        const afterTargetPs = bodyPs.filter((p) => !(p.trimmedText.length === 0 && p.hasTabChar && p.tabs.some((t) => t.leader === 'dot')));
        if (check.twoStep) {
          const isBefore = check.beforePt != null;
          const targetVal = isBefore ? check.beforePt : check.afterPt;
          const sideHu = isBefore ? 'előtte' : 'utána';
          const targetList = isBefore ? bodyPs : afterTargetPs;
          const hasAny = targetList.some((p) => (isBefore ? (p.spaceBeforePt ?? 0) : (p.spaceAfterPt ?? 0)) > 0);
          const allExact = targetList.length > 0 && targetList.every((p) => Math.abs((isBefore ? (p.spaceBeforePt ?? 0) : (p.spaceAfterPt ?? 0)) - targetVal) <= tol);
          const score = (hasAny ? 1 : 0) + (allExact ? 1 : 0);
          const status = score === 2 ? 'ok' : score > 0 ? 'partial' : 'fail';
          return {
            label: check.label,
            score,
            max: 2,
            status,
            detail: status === 'ok'
              ? `Minden törzscella ${sideHu} térköze pontosan ${targetVal} pt.`
              : hasAny
                ? `Állított be ${sideHu} térközt (+1 p), de nem minden törzscellán pontosan ${targetVal} pt.`
                : `Hiányzik a cellák ${sideHu} térköze (elvárt: ${targetVal} pt).`,
          };
        }
        const okBefore = bodyPs.some((p) => Math.abs((p.spaceBeforePt ?? 0) - check.beforePt) <= tol);
        const okAfter = afterTargetPs.some((p) => Math.abs((p.spaceAfterPt ?? 0) - check.afterPt) <= tol);
        const score = (okBefore ? 1 : 0) + (okAfter ? 1 : 0);
        const status = score === 2 ? 'ok' : score > 0 ? 'partial' : 'fail';
        return { label: check.label, score, max: 2, status, detail: status === 'ok' ? `Térközök (${check.beforePt}/${check.afterPt} pt) rendben.` : 'Hiányzó cellatérközök.' };
      }
      if (check.mode === 'lastDotLineAfterZero') {
        const signCell = tbl.rows.flatMap((r) => r.cells).find((c) => c.text.toLowerCase().includes('kiállító aláírása'));
        if (!signCell) return { label: check.label, score: 0, max: check.points || 1, status: 'fail', detail: 'A kiállító aláírása cella nem található.' };
        const dotLine = signCell.paragraphs.find((p) => p.trimmedText.length === 0 && p.hasTabChar && p.tabs.some((t) => t.leader === 'dot'));
        if (!dotLine) return { label: check.label, score: 0, max: check.points || 1, status: 'fail', detail: 'Az aláírás fölötti pontsor nem található.' };
        const ok = (dotLine.spaceAfterPt ?? 0) === 0;
        return {
          label: check.label,
          score: ok ? (check.points || 1) : 0,
          max: check.points || 1,
          status: ok ? 'ok' : 'fail',
          detail: ok ? 'Az utolsó pontsor (aláírás fölött) térköze utána pontosan 0 pt.' : `Az utolsó pontsor térköze utána ${dotLine.spaceAfterPt} pt (elvárt: 0 pt).`,
        };
      }
      return { label: check.label, score: 0, max: check.points || 1, status: 'fail', detail: 'Ismeretlen táblázat-ellenőrzési mód.' };
    }

    case 'word_table_texts': {
      // W-06: Ha { row, col, text } objektum van megadva, kizárólag a megadott cellában fogadja el a szöveget
      const tbl = doc.tables[check.tableIndex || 0];
      if (!tbl) return { label: check.label, score: 0, max: (check.expectedTexts || []).length, status: 'fail', detail: 'Nem található táblázat.' };
      const fullText = tbl.rows.flatMap((r) => r.cells.map((c) => c.text)).join(' ').toLowerCase();
      let score = 0;
      const missing = [];
      for (const spec of check.expectedTexts || []) {
        if (spec && typeof spec === 'object') {
          const cell = tbl.rows[spec.row]?.cells?.[spec.col];
          const ok = Boolean(cell && cell.text.toLowerCase().includes(String(spec.text || '').toLowerCase()));
          if (ok) score += 1;
          else missing.push(`${spec.text} (${spec.row + 1}. sor ${spec.col + 1}. cella)`);
        } else {
          if (fullText.includes(String(spec || '').toLowerCase())) score += 1;
          else missing.push(String(spec || ''));
        }
      }
      const max = (check.expectedTexts || []).length;
      const status = score === max ? 'ok' : score > 0 ? 'partial' : 'fail';
      return {
        label: check.label,
        score,
        max,
        status,
        detail: status === 'ok' ? `Minden szöveg a megfelelő cellában szerepel (${max}/${max}).` : `Hiányzó vagy rossz cellában lévő szövegek: ${missing.slice(0, 4).join(', ')}.`,
      };
    }

    case 'word_table_dotted_tabs': {
      // W-06: Pontvonalas tabulátorok a megfelelő cellában és érvényes, növekvő pozícióban (cellánkénti felső korláttal)
      const tbl = doc.tables[check.tableIndex || 0];
      if (!tbl) return { label: check.label, score: 0, max: check.points, status: 'fail', detail: 'Nem található táblázat.' };

      const expectedSegs = check.expectedSegments || 1;
      const ptsPerSeg = check.pointsPerSegment || 2;
      const max = check.points ?? (expectedSegs * ptsPerSeg);

      const countValidDotTabsInCell = (cell) => {
        if (!cell) return 0;
        let segs = 0;
        for (const p of cell.paragraphs || []) {
          if (!p.hasTabChar) continue;
          const validDotPositions = [];
          for (const t of p.tabs || []) {
            if (t.leader !== 'dot') continue;
            if (typeof t.posCm !== 'number' || t.posCm <= 0.3 || t.posCm > 16) continue;
            // Ütköző/duplikált pozíciók kiszűrése (min. 0,2 cm eltérés)
            if (!validDotPositions.some((prev) => Math.abs(prev - t.posCm) < 0.2)) {
              validDotPositions.push(t.posCm);
            }
          }
          const tabCount = p.tabCharCount || 1;
          segs += Math.min(validDotPositions.length, tabCount);
        }
        return segs;
      };

      let foundSegments = 0;
      if (Array.isArray(check.cellContains) && check.cellContains.length > 0) {
        const allCells = tbl.rows.flatMap((r) => r.cells);
        const perCellCap = Math.ceil(expectedSegs / check.cellContains.length);
        for (const kw of check.cellContains) {
          const found = allCells.find((c) => c.text.toLowerCase().includes(kw.toLowerCase()));
          if (found) {
            foundSegments += Math.min(perCellCap, countValidDotTabsInCell(found));
          }
        }
      } else {
        const targetRows = (check.rowIndices || []).map((i) => tbl.rows[i]).filter(Boolean);
        for (const c of targetRows.flatMap((r) => r.cells)) {
          foundSegments += countValidDotTabsInCell(c);
        }
      }

      const matchedSegs = Math.min(expectedSegs, foundSegments);
      const score = Math.min(max, matchedSegs * ptsPerSeg);
      const status = score === max ? 'ok' : score > 0 ? 'partial' : 'fail';
      return {
        label: check.label,
        score,
        max,
        status,
        detail: status === 'ok'
          ? `Minden pontvonalas tabulátorszakasz (Ctrl+Tab) a megfelelő cellában és pozícióban van (${matchedSegs}/${expectedSegs} szakasz).`
          : `Talált érvényes pontvonalas tabulátorszakaszok: ${foundSegments}/${expectedSegs} (megfelelő cellában, pozitív pozícióval, Ctrl+Tab + pontvonalas kitöltéssel).`,
      };
    }

    case 'word_hyphenation': {
      const ok = Boolean(doc.autoHyphenation);
      return {
        label: check.label,
        score: ok ? check.points : 0,
        max: check.points,
        status: ok ? 'ok' : 'fail',
        detail: ok ? 'Automatikus elválasztás bekapcsolva.' : 'Az automatikus elválasztás nincs bekapcsolva.',
      };
    }

    case 'word_heading_style': {
      // Címsor 1 / Címsor 2 stílus definíciójának ellenőrzése (0 tűrés, opcionális 1+1p térköz)
      const st = Object.values(doc.stylesById || {}).find(
        (s) => s.id.toLowerCase() === check.styleId.toLowerCase() || s.name.toLowerCase() === check.styleName.toLowerCase()
      );
      if (!st) {
        return { label: check.label, score: 0, max: check.points, status: 'fail', detail: `A(z) ${check.styleName} stílus nem található.` };
      }
      const tol = check.tolerancePt ?? 0;
      let score = 0;
      const errs = [];
      if (check.font) {
        if ((st.font || '').toLowerCase() === check.font.toLowerCase()) score += 1;
        else errs.push(`betűtípus: ${st.font || '?'}`);
      }
      if (check.sizePt) {
        if (st.sizePt === check.sizePt) score += 1;
        else errs.push(`méret: ${st.sizePt || '?'} pt`);
      }
      if (check.bold) {
        if (st.bold) score += 1; else errs.push('nem félkövér');
      }
      if (check.smallCaps) {
        if (st.smallCaps) score += 1; else errs.push('nem kiskapitális');
      }
      if (check.color) {
        if (wh.matchHexColor(st.color, check.color)) score += 1; else errs.push('nem a megadott narancs színű');
      }
      if (check.pageBreakBefore) {
        if (st.pageBreakBefore) score += 1; else errs.push('nincs „Új lapon kezdődik”');
      }
      if (check.beforePt != null) {
        const val = st.spaceBeforePt ?? 0;
        if (check.twoStepSpacing && check.beforePt > 0) {
          if (val > 0) score += 1;
          if (Math.abs(val - check.beforePt) <= tol) score += 1;
          else errs.push(val > 0 ? `térköz előtte ${val} pt (elvárt: pontosan ${check.beforePt} pt)` : `hiányzik az előtte ${check.beforePt} pt térköz`);
        } else if (Math.abs(val - check.beforePt) <= tol) {
          score += 1;
        } else {
          errs.push(`térköz előtte ${val} pt (elvárt: ${check.beforePt} pt)`);
        }
      }
      if (check.afterPt != null) {
        const val = st.spaceAfterPt ?? 0;
        if (check.twoStepSpacing && check.afterPt > 0) {
          if (val > 0) score += 1;
          if (Math.abs(val - check.afterPt) <= tol) score += 1;
          else errs.push(val > 0 ? `térköz utána ${val} pt (elvárt: pontosan ${check.afterPt} pt)` : `hiányzik az utána ${check.afterPt} pt térköz`);
        } else if (Math.abs(val - check.afterPt) <= tol) {
          score += 1;
        } else {
          errs.push(`térköz utána ${val} pt (elvárt: ${check.afterPt} pt)`);
        }
      }
      const status = score === check.points ? 'ok' : score > 0 ? 'partial' : 'fail';
      return {
        label: check.label,
        score,
        max: check.points,
        status,
        detail: status === 'ok' ? `${check.styleName} stílus minden beállítása rendben.` : errs.join(', ') + '.',
      };
    }

    case 'word_heading_applied': {
      let score = 0;
      const missing = [];
      const needle = (check.styleMatch || '').toLowerCase().replace(/\s+/g, '');
      for (const txt of check.expectedHeadings || []) {
        const p = findParagraph(doc, { exactText: txt }) || findParagraph(doc, { contains: txt });
        const stObj = p && p.styleId ? doc.stylesById?.[p.styleId] : null;
        const idNorm = (p?.styleId || '').toLowerCase().replace(/\s+/g, '');
        const nameNorm = (stObj?.name || '').toLowerCase().replace(/\s+/g, '');
        const ok = Boolean(p && p.styleId && (idNorm.includes(needle) || nameNorm.includes(needle)));
        if (ok) score += 1;
        else missing.push(txt);
      }
      const max = (check.expectedHeadings || []).length;
      const status = score === max ? 'ok' : score > 0 ? 'partial' : 'fail';
      return {
        label: check.label,
        score,
        max,
        status,
        detail: status === 'ok' ? `Minden címsor megfelelő stílussal van ellátva (${max}/${max}).` : `Hiányzó stílus: ${missing.slice(0, 4).join(', ')}.`,
      };
    }

    case 'word_header_footer': {
      // W-07: Valódi oldalszám-mező (PAGE instrText/fldSimple), mindkét (páros+páratlan) lábléc és üres 1. oldal
      let score = 0;
      const errs = [];
      const hdrText = (doc.headers || []).map((x) => x.text).join(' ').toLowerCase();
      const hdrRuns = (doc.headers || []).flatMap((x) => x.paragraphs.flatMap((p) => p.runs)).filter((r) => r.text.trim());
      if (hdrText.includes((check.headerText || '').toLowerCase())) score += 1; else errs.push('hiányzó fejlécszöveg');
      if (hdrRuns.some((r) => (r.font || '').toLowerCase() === (check.font || '').toLowerCase())) score += 1; else errs.push(`fejléc nem ${check.font}`);
      if (hdrRuns.some((r) => r.sizePt === check.sizePt)) score += 1; else errs.push(`fejléc nem ${check.sizePt} pt`);

      const fm = doc.footerMeta || {};
      const hm = doc.headerMeta || {};
      const hasPageNum = Boolean((fm.default && fm.default.hasPage) || (fm.even && fm.even.hasPage));
      if (hasPageNum) score += 1; else errs.push('hiányzó valódi oldalszám-mező (PAGE) a láblécben');

      const evenRight = Boolean(fm.even && fm.even.hasPage && fm.even.jc === 'right');
      const oddLeft = Boolean(fm.default && fm.default.hasPage && fm.default.jc === 'left');
      if (doc.evenAndOddHeaders && evenRight && oddLeft) score += 1;
      else errs.push(!doc.evenAndOddHeaders ? 'nincs beállítva az eltérő páros/páratlan oldal' : 'hiányzó vagy hibás igazítású páratlan (bal) / páros (jobb) oldalszám');

      const firstHeaderEmpty = !hm.first || !hm.first.text.trim();
      const firstFooterEmpty = !fm.first || (!fm.first.hasPage && !fm.first.text.trim());
      if (doc.titlePg && firstHeaderEmpty && firstFooterEmpty) score += 1;
      else errs.push(!doc.titlePg ? 'első oldal nincs kizárva (eltérő első oldal)' : 'az első oldal fejléce vagy lábléce nem üres');

      const status = score === 6 ? 'ok' : score > 0 ? 'partial' : 'fail';
      return {
        label: check.label,
        score,
        max: 6,
        status,
        detail: status === 'ok' ? 'Fejléc, lábléc, oldalszámozás (páratlan bal / páros jobb) és üres első oldal beállítása rendben.' : errs.join(', ') + '.',
      };
    }

    case 'word_caption': {
      // W-07: Képaláírás pontos szövegegyezéssel és közvetlenül a megadott képhez (imageIndex) kötve
      const accepted = Array.isArray(check.acceptedTexts) ? check.acceptedTexts : [check.expectedText];
      const norm = (s) => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();
      const stripCaptionPrefix = (s) => norm(s).replace(/^\d+\.\s*(?:ábra|kép)\s*[:.-]?\s*/i, '').trim();

      const hasImageIndex = typeof check.imageIndex === 'number';
      const linkedImg = hasImageIndex ? (doc.allDrawings || [])[check.imageIndex] : null;
      const hasLinkedImage = hasImageIndex ? Boolean(linkedImg) : true;

      const tbCandidates = (doc.textboxes || [])
        .filter((tb) => !hasImageIndex || tb.nearestImageIndex === check.imageIndex)
        .map((tb) => ({ text: tb.text, jc: tb.jc }));

      const captionStyledPs = doc.paragraphs.filter((p) => {
        if (hasImageIndex && linkedImg && Math.abs(p.index - linkedImg.paragraphIndex) > 1) return false;
        const stName = (doc.stylesById?.[p.styleId]?.name || '').toLowerCase();
        const stId = (p.styleId || '').toLowerCase();
        if (stName.includes('heading') || stId.includes('heading') || stId.includes('cmsor')) return false;
        return stName.includes('caption') || stName.includes('felirat') || /^\d+\.\s*(?:ábra|kép)\b/i.test(p.trimmedText) || p.trimmedText.length <= 80;
      });

      const candidates = [
        ...tbCandidates,
        ...captionStyledPs.map((p) => ({ text: p.trimmedText, jc: p.jc })),
      ];

      const matched = hasLinkedImage
        ? candidates.find((c) => {
            const clean = stripCaptionPrefix(c.text);
            return accepted.some((a) => clean === norm(a) || norm(c.text) === norm(a));
          })
        : null;

      const textOk = Boolean(matched);
      const centerOk = Boolean(matched && matched.jc === 'center');
      const score = (textOk ? 1 : 0) + (centerOk ? 1 : 0);
      const status = score === 2 ? 'ok' : score > 0 ? 'partial' : 'fail';
      return {
        label: check.label,
        score,
        max: 2,
        status,
        detail: status === 'ok'
          ? 'Képfelirat a megfelelő képnél, pontos szöveggel és középre igazítva rendben.'
          : !hasLinkedImage
            ? 'A képfelirathoz tartozó kép nem található a dokumentumban.'
            : textOk
              ? 'A képfelirat megvan a megfelelő képnél (+1 p), de nincs középre igazítva.'
              : `Hiányzó, elírt vagy nem a megfelelő képnél lévő képfelirat (elvárt: „${accepted[0]}”).`,
      };
    }

    case 'word_toc': {
      let score = 0;
      const errs = [];
      const hasTitle = Boolean(findParagraph(doc, { contains: 'Tartalomjegyzék' }));
      if (hasTitle) score += 1; else errs.push('hiányzik a „Tartalomjegyzék” felirat');
      if (doc.hasToc) score += 2; else errs.push('hiányzik a programmal generált tartalomjegyzék');
      const status = score === 3 ? 'ok' : score > 0 ? 'partial' : 'fail';
      return {
        label: check.label,
        score,
        max: 3,
        status,
        detail: status === 'ok' ? 'Tartalomjegyzék rendben.' : errs.join(', ') + '.',
      };
    }

    case 'word_toc_title_color': {
      const xml = doc.rawDocXml || '';
      const m = xml.match(/<w:rPr>([\s\S]{0,250})<\/w:rPr>\s*<w:t[^>]*>\s*Tartalom\s*<\/w:t>/i);
      let ok = false;
      if (m) {
        const rPr = m[1];
        const hexM = rPr.match(/w:color[^>]*w:val="([0-9A-Fa-f]{6})"/);
        ok = /w:themeColor="accent2"/i.test(rPr) || Boolean(hexM && wh.matchHexColor(hexM[1], 'table_orange'));
      }
      return {
        label: check.label,
        score: ok ? (check.points || 1) : 0,
        max: check.points || 1,
        status: ok ? 'ok' : 'fail',
        detail: ok ? 'A „Tartalom” szó megfelelő narancs színű.' : 'A „Tartalom” szó nem Narancs (2. jelölőszín oszlop / alapszín) színű.',
      };
    }

    case 'word_shape_sun': {
      // W-07: Mindhárom tulajdonság (kitöltés, körvonal, effektus) kizárólag magához a Nap (<wps:wsp> prst="sun") alakzathoz kötve
      const sunShapes = (doc.shapes || []).filter((s) => s.prst === 'sun');
      if (sunShapes.length === 0) {
        return {
          label: check.label,
          score: 0,
          max: 4,
          status: 'fail',
          detail: 'Hiányzik a Nap alakzat.',
        };
      }

      let best = { score: -1, errs: [] };
      for (const sun of sunShapes) {
        let score = 1; // maga a Nap alakzat létezik
        const errs = [];
        const fillXml = sun.fillXml || '';
        const fillHex = (fillXml.match(/srgbClr[^>]*val="([0-9A-Fa-f]{6})"/i) || [])[1];
        const fillOk = /schemeClr[^>]*val="accent2"/i.test(fillXml) || Boolean(fillHex && wh.matchHexColor(fillHex, 'table_orange'));
        if (fillOk) score += 1;
        else errs.push('hiányzó narancs kitöltés (Narancs 2. jelölőszín oszlop vagy alapszín)');

        if (/<a:noFill\b/i.test(sun.lnXml || '')) score += 1;
        else errs.push('a körvonal nincs eltávolítva');

        if (/<a:(?:outerShdw|innerShdw|prstShdw|glow|reflection|softEdge)\b/i.test(sun.effXml || '')) score += 1;
        else errs.push('hiányzó effektus');

        if (score > best.score) best = { score, errs };
      }

      const status = best.score === 4 ? 'ok' : best.score > 0 ? 'partial' : 'fail';
      return {
        label: check.label,
        score: best.score,
        max: 4,
        status,
        detail: status === 'ok' ? 'Nap alakzat (narancs kitöltés, körvonal nélkül, effektussal) rendben.' : best.errs.join(', ') + '.',
      };
    }

    default:
      return {
        label: check.label,
        score: 0,
        max: check.points || 0,
        status: 'fail',
        detail: `Ismeretlen Word ellenőrzési típus: ${check.type}`,
      };
  }
}

async function evaluateWordDocument(buffer, filename, studentName, rubric) {
  const doc = await wh.parseDocx(buffer);
  const ctx = { doc, filename };

  const items = [];
  let totalScore = 0;
  let totalMax = 0;

  for (const item of rubric.items) {
    const subResults = [];
    let itemScore = 0;
    let itemMax = 0;

    for (const check of item.checks) {
      const res = evaluateWordCheck(check, ctx);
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
    studentName: studentName || filename.replace(/\.docx$/i, ''),
    filename,
    sheetName: 'Word dokumentum (.docx)',
    evaluatedAt: new Date().toISOString(),
    score: totalScore,
    maxScore: totalMax,
    percent,
    grade,
    thresholds: h.buildThresholds(totalMax),
    items,
  };
}

module.exports = {
  evaluateWordDocument,
};
