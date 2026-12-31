const h = require('./helpers');

/**
 * Egyszerű szöveges (.txt) dokumentumok (pl. Jegyzettömb) kiértékelő motorja.
 */

function decodeTxtBuffer(buffer) {
  if (!Buffer.isBuffer(buffer)) {
    return String(buffer || '');
  }
  // UTF-16 LE BOM
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return buffer.slice(2).toString('utf16le');
  }
  // UTF-16 BE BOM
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    const swapped = Buffer.alloc(buffer.length - 2);
    for (let i = 2; i + 1 < buffer.length; i += 2) {
      swapped[i - 2] = buffer[i + 1];
      swapped[i - 1] = buffer[i];
    }
    return swapped.toString('utf16le');
  }
  // UTF-8 BOM
  if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    return buffer.slice(3).toString('utf8');
  }
  // Szigorú UTF-8 dekódolás; érvénytelen bájtsorozatnál Windows-1250 (magyar ANSI) fallback
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    try {
      return new TextDecoder('windows-1250').decode(buffer);
    } catch {
      return buffer.toString('latin1');
    }
  }
}

function normalizeLineStrict(line) {
  // Szigorú: kis-/nagybetű, írásjelek és belső szóközök megőrzése; csak sor eleji/végi whitespace és tipográfiai aposztróf
  return String(line || '').trim().replace(/\u2019/g, "'");
}

function splitIntoStanzas(rawText) {
  const trimmed = rawText.replace(/^\s*\r?\n/, '').trim();
  if (!trimmed) return [];
  const rawLines = trimmed.split(/\r?\n/);
  const stanzas = [];
  let current = [];
  for (const l of rawLines) {
    const norm = normalizeLineStrict(l);
    if (norm === '') {
      if (current.length > 0) {
        stanzas.push(current);
        current = [];
      }
    } else {
      current.push(norm);
    }
  }
  if (current.length > 0) stanzas.push(current);
  return stanzas;
}

function getLogicalStanzas(rawText, splitMarkerLine) {
  const stanzas = splitIntoStanzas(rawText);
  if (stanzas.length >= 2) {
    return { stanzas, hadBlankSeparator: true };
  }
  // Ha nincs üres elválasztó sor (1 blokkba írta az egészet), a zárósor mentén bontjuk ketté,
  // hogy a sorok tartalma/sorrendje kettős büntetés nélkül értékelhető legyen.
  if (stanzas.length === 1 && splitMarkerLine) {
    const only = stanzas[0];
    const markerNorm = normalizeLineStrict(splitMarkerLine);
    const firstIdx = only.indexOf(markerNorm);
    if (firstIdx >= 0 && firstIdx < only.length - 1) {
      return {
        stanzas: [only.slice(0, firstIdx + 1), only.slice(firstIdx + 1)],
        hadBlankSeparator: false,
      };
    }
  }
  return { stanzas, hadBlankSeparator: false };
}

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function countWholeWordStrict(text, word) {
  const re = new RegExp(
    `(?<![A-Za-zÁÉÍÓÖŐÚÜŰáéíóöőúüű])${escapeRegex(word)}(?![A-Za-zÁÉÍÓÖŐÚÜŰáéíóöőúüű])`,
    'g'
  );
  return (text.match(re) || []).length;
}

function evaluateTxtCheck(check, ctx) {
  const { filename, rawText, lines } = ctx;

  switch (check.type) {
    case 'filename_exact': {
      const base = filename.replace(/\.txt$/i, '').trim();
      const expected = check.expected.trim();
      if (base.toLowerCase() === expected.toLowerCase()) {
        return { label: check.label, score: check.points, max: check.points, status: 'ok', detail: `Helyes fájlnév: „${filename}”.` };
      }
      if (h.stripAccents(base) === h.stripAccents(expected) || h.stripAccents(base).includes(h.stripAccents(expected))) {
        const partial = Math.max(1, Math.floor(check.points / 2));
        return { label: check.label, score: partial, max: check.points, status: 'partial', detail: `Apró eltérés vagy ékezethiba a fájlnévben („${filename}”). Elvárt: „${expected}.txt”.` };
      }
      return { label: check.label, score: 0, max: check.points, status: 'fail', detail: `Eltérő fájlnév: „${filename}”. Elvárt: „${expected}.txt”.` };
    }

    case 'txt_line_occurrences': {
      // Szigorú sor- és sorrend-ellenőrzés (kis-/nagybetű és írásjel-érzékeny, túl sok beillesztésnél levonás)
      const patterns = Array.isArray(check.acceptedLines) ? check.acceptedLines : [check.expectedLine];
      const strictPatterns = patterns.map((p) => normalizeLineStrict(p));
      const targetCount = check.exactCount || check.minCount || 1;
      const cap = check.points;

      let targetLines;
      if (typeof check.stanzaIndex === 'number') {
        const { stanzas } = getLogicalStanzas(rawText, check.splitMarkerLine);
        targetLines = stanzas[check.stanzaIndex] || [];
      } else {
        targetLines = lines.map((l) => normalizeLineStrict(l)).filter(Boolean);
      }

      const matchIndices = [];
      targetLines.forEach((l, idx) => {
        if (strictPatterns.includes(l)) {
          matchIndices.push(idx);
        }
      });
      const matches = matchIndices.length;

      let score = 0;
      const notes = [];

      if (matches === targetCount) {
        score = cap;
      } else if (matches < targetCount) {
        score = matches > 0 ? Math.min(cap, Math.round((matches / targetCount) * cap)) : 0;
        notes.push(`Talált pontos előfordulások: ${matches} db (elvárt: pontosan ${targetCount} db; kis-/nagybetű és írásjelek szigorúan ellenőrizve).`);
      } else {
        const excess = matches - targetCount;
        score = Math.max(0, cap - excess);
        notes.push(`Túl sok beillesztés: ${matches} db (elvárt: pontosan ${targetCount} db, −${excess} p levonás).`);
      }

      // Pozíció / sorrend ellenőrzése a versszakon belül (kettős büntetés nélkül)
      if (matches > 0 && check.position === 'leading' && check.splitMarkerLine) {
        const markerNorm = normalizeLineStrict(check.splitMarkerLine);
        const markerIdx = targetLines.indexOf(markerNorm);
        if (markerIdx >= 0 && matchIndices.some((idx) => idx > markerIdx)) {
          score = Math.max(0, score - 1);
          notes.push('A sorok sorrendje hibás a versszakon belül (a zárósor után is szerepel ismétlődő sor, −1 p levonás).');
        }
      } else if (matches > 0 && check.position === 'last') {
        const lastIdx = targetLines.length - 1;
        if (matchIndices[matchIndices.length - 1] !== lastIdx) {
          score = Math.max(0, score - 1);
          notes.push('A sornak a versszak legutolsó sorában kell szerepelnie (−1 p levonás).');
        }
      }

      const status = score === cap ? 'ok' : score > 0 ? 'partial' : 'fail';
      return {
        label: check.label,
        score,
        max: cap,
        status,
        detail: status === 'ok'
          ? `A sor pontosan és jó sorrendben szerepel (${matches} alkalommal).`
          : notes.join(' '),
      };
    }

    case 'txt_blank_line_between': {
      // T-01: Ellenőrzi, hogy PONTOSAN 1 üres sor (2 Enter) van-e, ÉS az pontosan a két versszak határán
      // (a check.afterLine sor után) található, nem a versszak közepén
      const trimmedLines = rawText.trim().split(/\r?\n/);
      const blankRuns = [];
      let currentBlank = 0;
      let firstBlankIdx = -1;
      for (let i = 0; i < trimmedLines.length; i++) {
        if (trimmedLines[i].trim() === '') {
          if (currentBlank === 0) firstBlankIdx = i;
          currentBlank += 1;
        } else {
          if (currentBlank > 0) blankRuns.push({ idx: firstBlankIdx, len: currentBlank });
          currentBlank = 0;
        }
      }
      if (currentBlank > 0) blankRuns.push({ idx: firstBlankIdx, len: currentBlank });

      const exactlyOneBlank = blankRuns.length === 1 && blankRuns[0].len === 1;
      let atStanzaBoundary = exactlyOneBlank;
      if (exactlyOneBlank && (check.afterLine || typeof check.expectedAfterLineNumber === 'number')) {
        const blankIdx = blankRuns[0].idx;
        const prevLine = blankIdx > 0 ? normalizeLineStrict(trimmedLines[blankIdx - 1]) : '';
        const expectedPrev = check.afterLine ? normalizeLineStrict(check.afterLine) : null;
        const lineMatches = !expectedPrev || prevLine === expectedPrev;
        const posMatches = typeof check.expectedAfterLineNumber !== 'number' || blankIdx === check.expectedAfterLineNumber;
        const hasLinesAfter = blankIdx < trimmedLines.length - 1;
        atStanzaBoundary = lineMatches && posMatches && hasLinesAfter;
      }

      const ok = exactlyOneBlank && atStanzaBoundary;
      let detail;
      if (ok) {
        detail = 'Pontosan 1 üres sor (2 Enter) választja el a két versszakot a 4. sor után.';
      } else if (blankRuns.length === 0) {
        detail = 'Hiányzik az üres elválasztó sor (csak 1 Enter van a két versszak között).';
      } else if (blankRuns.length === 1 && blankRuns[0].len > 1) {
        detail = `Túl sok üres sor van a két versszak között: ${blankRuns[0].len} üres sor (${blankRuns[0].len + 1} Enter); elvárt: pontosan 1 üres sor (2 Enter).`;
      } else if (exactlyOneBlank && !atStanzaBoundary) {
        const posNote = typeof check.expectedAfterLineNumber === 'number' ? ` a(z) ${check.expectedAfterLineNumber}. sor után` : '';
        detail = `Az üres sor nem a pontos versszakhatáron${posNote} („${check.afterLine || ''}” után) található.`;
      } else {
        detail = `A versszakokon belül is található üres sor (üres sor-csoportok: ${blankRuns.map((b) => b.len).join(', ')} db); csak a két versszak között lehet pontosan 1 üres sor.`;
      }
      return {
        label: check.label,
        score: ok ? check.points : 0,
        max: check.points,
        status: ok ? 'ok' : 'fail',
        detail,
      };
    }

    case 'txt_word_replaced': {
      // T-02: Szigorú, szóhatáros, kis-/nagybetűre és ékezetekre érzékeny csereellenőrzés;
      // stanzaIndex megadása esetén kizárólag a célversszakban lévő előfordulások érnek pontot,
      // a rossz helyen lévő, hibás ékezetű vagy megmaradt régi szavak levonással járnak
      const oldStrictCount = countWholeWordStrict(rawText, check.oldWord);
      const oldLooseCount = countWholeWordStrict(h.stripAccents(rawText), h.stripAccents(check.oldWord));
      const oldCount = Math.max(oldStrictCount, oldLooseCount);

      let targetScopeText = rawText;
      if (typeof check.stanzaIndex === 'number') {
        const { stanzas } = getLogicalStanzas(rawText, check.splitMarkerLine || 'Minden áldott reggel!');
        targetScopeText = (stanzas[check.stanzaIndex] || []).join('\n');
      }

      const newCountInScope = countWholeWordStrict(targetScopeText, check.newWord);
      const totalNewCount = countWholeWordStrict(rawText, check.newWord);
      const outsideNewCount = Math.max(0, totalNewCount - newCountInScope);
      const newLooseCount = countWholeWordStrict(h.stripAccents(rawText), h.stripAccents(check.newWord));
      const accentErrorNewCount = Math.max(0, newLooseCount - totalNewCount);
      const expected = check.expectedCount || 3;
      const cap = check.points;

      let score = 0;
      if (oldCount === 0 && newCountInScope === expected && outsideNewCount === 0 && accentErrorNewCount === 0) {
        score = cap;
      } else if (newCountInScope >= expected) {
        const excess = newCountInScope - expected;
        score = Math.max(0, cap - excess - outsideNewCount - oldCount - accentErrorNewCount);
      } else if (newCountInScope > 0) {
        score = Math.round((newCountInScope / expected) * cap);
        if (oldCount > 0 || outsideNewCount > 0 || accentErrorNewCount > 0) {
          score = Math.max(0, score - oldCount - outsideNewCount - accentErrorNewCount);
        }
        score = Math.max(0, Math.min(cap - 1, score));
      }

      const status = score === cap ? 'ok' : score > 0 ? 'partial' : 'fail';
      let detail;
      if (status === 'ok') {
        detail = `A csere („${check.oldWord}” → „${check.newWord}”) pontos helyesírással és jó helyen mind a(z) ${newCountInScope} alkalommal sikerült.`;
      } else if (newCountInScope > expected || outsideNewCount > 0) {
        detail = `Helyes versszakban „${check.newWord}”: ${newCountInScope} db, rossz helyen: ${outsideNewCount} db (elvárt: pontosan ${expected} db a célversszakban), hibás alak: ${accentErrorNewCount} db, megmaradt „${check.oldWord}”: ${oldCount} db.`;
      } else {
        const extra = accentErrorNewCount > 0 ? ` (${accentErrorNewCount} db ékezethibás/kis-nagybetűhibás alak levonással jár)` : '';
        detail = `Helyes versszakban „${check.newWord}”: ${newCountInScope} db${extra} (elvárt: pontosan ${expected} db), megmaradt/elírt „${check.oldWord}”: ${oldCount} db.`;
      }

      return {
        label: check.label,
        score,
        max: cap,
        status,
        detail,
      };
    }

    default:
      return {
        label: check.label,
        score: 0,
        max: check.points || 0,
        status: 'fail',
        detail: `Ismeretlen TXT ellenőrzési típus: ${check.type}`,
      };
  }
}

async function evaluateTxtDocument(buffer, filename, studentName, rubric) {
  const rawText = decodeTxtBuffer(buffer);
  const lines = rawText.split(/\r?\n/);
  const ctx = { filename, rawText, lines };

  const items = [];
  let totalScore = 0;
  let totalMax = 0;

  for (const item of rubric.items) {
    const subResults = [];
    let itemScore = 0;
    let itemMax = 0;

    for (const check of item.checks) {
      const res = evaluateTxtCheck(check, ctx);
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
    studentName: studentName || filename.replace(/\.txt$/i, ''),
    filename,
    sheetName: 'Szöveges dokumentum (.txt)',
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
  evaluateTxtDocument,
};
