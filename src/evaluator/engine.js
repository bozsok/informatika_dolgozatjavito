const ExcelJS = require('exceljs');
const h = require('./helpers');

/**
 * Egyetlen szabályt (check objektumot) értékel ki egy munkalapon.
 * Visszaad: { label, score, max, status ('ok'|'partial'|'fail'), detail }
 */
function evaluateCheck(check, ctx) {
  const { ws, filename } = ctx;

  switch (check.type) {
    case 'filename_exact': {
      const base = filename.replace(/\.xlsx$/i, '').trim();
      const expected = check.expected.trim();
      if (base.toLowerCase() === expected.toLowerCase()) {
        return { label: check.label, score: check.points, max: check.points, status: 'ok', detail: `Helyes fájlnév: „${filename}”.` };
      }
      if (h.stripAccents(base) === h.stripAccents(expected) || h.stripAccents(base).includes(h.stripAccents(expected))) {
        const partial = Math.max(1, Math.floor(check.points / 2));
        return { label: check.label, score: partial, max: check.points, status: 'partial', detail: `A fájlnév („${filename}”) apró eltérést vagy ékezethibát tartalmaz. Elvárt: „${expected}.xlsx”.` };
      }
      return { label: check.label, score: 0, max: check.points, status: 'fail', detail: `Eltérő fájlnév: „${filename}”. Elvárt: „${expected}.xlsx”.` };
    }

    case 'filename_temazaro': {
      const base = filename.replace(/\.xlsx$/i, '').trim();
      const norm = h.stripAccents(base);
      let score = 0;
      const missing = [];
      // 1. Tanév (pl. 2026-27 vagy 2025-26 vagy 2023-24)
      if (/\b20\d{2}\s*[-–]\s*\d{2,4}\b/.test(base)) score += 1;
      else missing.push('tanév (pl. 2026-27)');
      // 2. "témazáró"
      if (norm.includes('temazaro')) score += 1;
      else missing.push('„témazáró” szó');
      // 3. "Excel"
      if (norm.includes('excel')) score += 1;
      else missing.push('„Excel” szó');
      // 4. Teljes név (maradék szavakban legalább 1-2 betűs szó a fix elemek eltávolítása után)
      const stripped = norm
        .replace(/20\d{2}\s*[-–]\s*\d{2,4}/g, '')
        .replace(/temazaro/g, '')
        .replace(/excel/g, '')
        .replace(/[^a-z\s]/g, ' ')
        .trim();
      if (stripped.length >= 3) score += 1;
      else missing.push('tanuló neve');

      const status = score === check.points ? 'ok' : score > 0 ? 'partial' : 'fail';
      const detail = status === 'ok'
        ? `Helyes fájlnév: „${filename}”.`
        : `A fájlnévből („${filename}”) hiányzik: ${missing.join(', ')}.`;
      return { label: check.label, score, max: check.points, status, detail };
    }

    case 'sheet_name': {
      const actual = (ws.name || '').trim();
      const expected = check.expected.trim();
      if (actual.toLowerCase() === expected.toLowerCase()) {
        return { label: check.label, score: check.points, max: check.points, status: 'ok', detail: `Helyes munkalapnév: „${actual}”.` };
      }
      if (h.stripAccents(actual) === h.stripAccents(expected)) {
        const partial = Math.max(1, Math.floor(check.points / 2));
        return { label: check.label, score: partial, max: check.points, status: 'partial', detail: `Ékezet- vagy kis-/nagybetű eltérés a munkalap nevében („${actual}”). Elvárt: „${expected}”.` };
      }
      return { label: check.label, score: 0, max: check.points, status: 'fail', detail: `Hibás munkalapnév: „${actual}”. Elvárt: „${expected}”.` };
    }

    case 'merge': {
      const res = h.checkMergeScore(ws, check.range);
      return { label: check.label, score: res.score, max: res.max, status: res.status, detail: res.detail };
    }

    case 'cell_text': {
      const cell = ws.getCell(check.cell);
      const val = h.getCellNumericOrTextValue(cell);
      const actual = h.normalizeStr(val);
      const expected = h.normalizeStr(check.expected);
      const ok = check.caseInsensitive
        ? actual.toLowerCase() === expected.toLowerCase()
        : actual === expected;
      return {
        label: check.label,
        score: ok ? check.points : 0,
        max: check.points,
        status: ok ? 'ok' : 'fail',
        detail: ok
          ? `Helyes tartalom a(z) ${check.cell} cellában („${actual}”).`
          : `Eltérő tartalom a(z) ${check.cell} cellában. Beírt: „${actual || '(üres)'}”, elvárt: „${expected}”.`,
      };
    }

    case 'cell_value': {
      const cell = ws.getCell(check.cell);
      const val = h.getCellNumericOrTextValue(cell);
      let ok = false;
      if (typeof check.expected === 'number') {
        const num = typeof val === 'number' ? val : parseFloat(String(val || '').replace(',', '.'));
        ok = !Number.isNaN(num) && h.approxEqual(num, check.expected, check.tolerance ?? 0.01);
      } else {
        ok = h.normalizeStr(val) === h.normalizeStr(check.expected);
      }
      return {
        label: check.label,
        score: ok ? check.points : 0,
        max: check.points,
        status: ok ? 'ok' : 'fail',
        detail: ok
          ? `Helyes adat a(z) ${check.cell} cellában (${val}).`
          : `Hibás adat a(z) ${check.cell} cellában. Beírt: „${val ?? '(üres)'}”, elvárt: „${check.expected}”.`,
      };
    }

    case 'row_contents': {
      // Több cella tartalmának ellenőrzése, cellánként 1 pont (vagy arányos)
      let score = 0;
      const errors = [];
      for (const item of check.cells) {
        const cell = ws.getCell(item.cell);
        const val = h.getCellNumericOrTextValue(cell);
        let ok = false;
        if (typeof item.expected === 'number') {
          const num = typeof val === 'number' ? val : parseFloat(String(val || '').replace(',', '.'));
          ok = !Number.isNaN(num) && h.approxEqual(num, item.expected, 0.01);
        } else {
          const actualStr = h.normalizeStr(val);
          const expStr = h.normalizeStr(item.expected);
          ok = actualStr === expStr || (item.alt && item.alt.some((a) => h.normalizeStr(a) === actualStr));
        }
        if (ok) score += 1;
        else errors.push(`${item.cell} („${val ?? 'üres'}” ≠ „${item.expected}”)`);
      }
      const max = check.cells.length;
      const status = score === max ? 'ok' : score > 0 ? 'partial' : 'fail';
      return {
        label: check.label,
        score,
        max,
        status,
        detail: status === 'ok'
          ? `Minden cella tartalma pontos (${max}/${max}).`
          : `Hibás vagy hiányzó cellák: ${errors.join(', ')}.`,
      };
    }

    case 'headers_text': {
      const errors = [];
      for (const item of check.cells) {
        const cell = ws.getCell(item.cell);
        const actual = h.normalizeStr(h.getCellNumericOrTextValue(cell));
        const exp = h.normalizeStr(item.expected);
        if (actual !== exp) {
          errors.push(`${item.cell} („${actual || 'üres'}” ≠ „${exp}”)`);
        }
      }
      const ok = errors.length === 0;
      return {
        label: check.label,
        score: ok ? check.points : 0,
        max: check.points,
        status: ok ? 'ok' : 'fail',
        detail: ok
          ? `Minden fejlécszöveg pontos.`
          : `Eltérő fejlécszövegek: ${errors.join(', ')}.`,
      };
    }

    case 'font_size': {
      const cells = h.expandRange(check.range);
      const bad = [];
      for (const addr of cells) {
        const c = ws.getCell(addr);
        const size = c.font && c.font.size ? c.font.size : 11;
        if (size !== check.size) bad.push(`${addr} (${size} pt)`);
      }
      const ok = bad.length === 0;
      return {
        label: check.label,
        score: ok ? check.points : 0,
        max: check.points,
        status: ok ? 'ok' : 'fail',
        detail: ok
          ? `Megfelelő (${check.size} pt) betűméret.`
          : `Eltérő betűméret (elvárt: ${check.size} pt): ${bad.slice(0, 5).join(', ')}.`,
      };
    }

    case 'font_bold': {
      const cells = check.cells || h.expandRange(check.range);
      const bad = [];
      for (const addr of cells) {
        const c = ws.getCell(addr);
        if (!(c.font && c.font.bold)) bad.push(addr);
      }
      const ok = bad.length === 0;
      return {
        label: check.label,
        score: ok ? check.points : 0,
        max: check.points,
        status: ok ? 'ok' : 'fail',
        detail: ok
          ? `Félkövér formázás rendben.`
          : `Hiányzik a félkövér formázás: ${bad.slice(0, 6).join(', ')}.`,
      };
    }

    case 'font_italic': {
      const cells = check.cells || h.expandRange(check.range);
      const bad = [];
      for (const addr of cells) {
        const c = ws.getCell(addr);
        if (!(c.font && c.font.italic)) bad.push(addr);
      }
      const ok = bad.length === 0;
      return {
        label: check.label,
        score: ok ? check.points : 0,
        max: check.points,
        status: ok ? 'ok' : 'fail',
        detail: ok
          ? `Dőlt formázás rendben.`
          : `Hiányzik a dőlt formázás: ${bad.slice(0, 6).join(', ')}.`,
      };
    }

    case 'font_color': {
      const cells = check.cells || h.expandRange(check.range);
      const bad = [];
      for (const addr of cells) {
        const c = ws.getCell(addr);
        const col = c.font && c.font.color ? c.font.color : null;
        if (!h.matchColor(col, check.color)) bad.push(addr);
      }
      const ok = bad.length === 0;
      return {
        label: check.label,
        score: ok ? check.points : 0,
        max: check.points,
        status: ok ? 'ok' : 'fail',
        detail: ok
          ? `Megfelelő (${check.colorName}) betűszín.`
          : `Nem ${check.colorName} betűszínű cellák: ${bad.slice(0, 6).join(', ')}.`,
      };
    }

    case 'fill_color': {
      const cells = check.cells || h.expandRange(check.range);
      const bad = [];
      for (const addr of cells) {
        const c = ws.getCell(addr);
        const col = h.getCellFillColor(c);
        if (!h.matchColor(col, check.color)) bad.push(addr);
      }
      const ok = bad.length === 0;
      return {
        label: check.label,
        score: ok ? check.points : 0,
        max: check.points,
        status: ok ? 'ok' : 'fail',
        detail: ok
          ? `Megfelelő (${check.colorName}) kitöltőszín.`
          : `Nem ${check.colorName} kitöltőszínű cellák: ${bad.slice(0, 6).join(', ')}.`,
      };
    }

    case 'alignment': {
      const cells = check.cells || h.expandRange(check.range);
      const bad = [];
      for (const addr of cells) {
        const c = ws.getCell(addr);
        const align = c.alignment && c.alignment.horizontal ? c.alignment.horizontal : '';
        if (align !== check.horizontal) bad.push(addr);
      }
      const ok = bad.length === 0;
      const alignHu = { center: 'középre', left: 'balra', right: 'jobbra' }[check.horizontal] || check.horizontal;
      return {
        label: check.label,
        score: ok ? check.points : 0,
        max: check.points,
        status: ok ? 'ok' : 'fail',
        detail: ok
          ? `Megfelelő (${alignHu}) igazítás.`
          : `Nem ${alignHu} igazított cellák: ${bad.slice(0, 8).join(', ')}${bad.length > 8 ? '…' : ''}.`,
      };
    }

    case 'custom_format_cells': {
      // Cellánként 1 pont; opcionálisan webes Excel komment elfogadása a fejléccellában
      const commentCell = check.webExcelCommentCell ? ws.getCell(check.webExcelCommentCell) : null;
      const commentText = commentCell ? h.stripAccents(h.getCellCommentText(commentCell)) : '';
      const hasWebExcelNote = Boolean(
        commentCell && (commentText.includes('nem tamogatott') || commentText.includes('funkcio'))
      );

      if (hasWebExcelNote) {
        return {
          label: check.label,
          score: check.cells.length,
          max: check.cells.length,
          status: 'ok',
          detail: `Webes Excel megjegyzés megtalálva a(z) ${check.webExcelCommentCell} cellában („Nem támogatott funkció.”) – teljes pontszám megadva.`,
        };
      }

      let score = 0;
      const bad = [];
      for (const item of check.cells) {
        const c = ws.getCell(item.cell);
        let ok = false;
        if (item.kind === 'ft') {
          ok = h.isCurrencyFt(c.numFmt, Boolean(item.noDecimals));
        } else if (item.kind === 'usd') {
          ok = h.isCurrencyUsd(c.numFmt, true);
        } else if (item.kind === 'percent') {
          ok = h.isPercentFormat(c.numFmt);
        } else {
          ok = h.hasCustomUnit(c.numFmt, item.units || [item.unit]);
        }
        if (ok) score += 1;
        else bad.push(`${item.cell} (${c.numFmt || 'Általános'})`);
      }
      const max = check.cells.length;
      const status = score === max ? 'ok' : score > 0 ? 'partial' : 'fail';
      return {
        label: check.label,
        score,
        max,
        status,
        detail: status === 'ok'
          ? `Minden számformátum megfelelő (${max}/${max}).`
          : `Hiányzó vagy hibás formátumkód: ${bad.slice(0, 6).join(', ')}${bad.length > 6 ? '…' : ''}.`,
      };
    }

    case 'diagonal_border_cells': {
      const cells = check.cells || h.expandRange(check.range);
      let score = 0;
      const bad = [];
      for (const addr of cells) {
        if (h.hasDiagonal(ws.getCell(addr))) score += 1;
        else bad.push(addr);
      }
      const max = check.points ?? cells.length;
      const finalScore = check.points && cells.length === 1
        ? (score === 1 ? check.points : 0)
        : score;
      const status = finalScore === max ? 'ok' : finalScore > 0 ? 'partial' : 'fail';
      return {
        label: check.label,
        score: finalScore,
        max,
        status,
        detail: status === 'ok'
          ? `Átlós szegély minden kijelölt cellában rendben.`
          : `Hiányzó átlós szegély: ${bad.join(', ')}.`,
      };
    }

    case 'outer_thick_border': {
      const { c1, r1, c2, r2 } = h.parseRange(check.range);
      const sides = { top: true, bottom: true, left: true, right: true };

      for (let c = c1; c <= c2; c++) {
        const topCell = ws.getCell(r1, c);
        if (!h.isThickStyle(topCell.border?.top?.style)) sides.top = false;
        const botCell = ws.getCell(r2, c);
        if (!h.isThickStyle(botCell.border?.bottom?.style)) sides.bottom = false;
      }
      for (let r = r1; r <= r2; r++) {
        const leftCell = ws.getCell(r, c1);
        if (!h.isThickStyle(leftCell.border?.left?.style)) sides.left = false;
        const rightCell = ws.getCell(r, c2);
        if (!h.isThickStyle(rightCell.border?.right?.style)) sides.right = false;
      }

      const okSides = Object.values(sides).filter(Boolean).length;
      const missingNames = [];
      if (!sides.top) missingNames.push('felső');
      if (!sides.bottom) missingNames.push('alsó');
      if (!sides.left) missingNames.push('bal');
      if (!sides.right) missingNames.push('jobb');

      let score = 0;
      if (check.perSide) {
        score = okSides;
      } else if (okSides === 4) {
        score = check.points;
      } else if (okSides >= 2 && check.points >= 2) {
        score = Math.floor(check.points / 2);
      }

      const status = score === check.points ? 'ok' : score > 0 ? 'partial' : 'fail';
      return {
        label: check.label,
        score,
        max: check.points,
        status,
        detail: status === 'ok'
          ? `A(z) ${check.range} táblázat külső vastag szegélye mind a 4 oldalon megvan.`
          : `Hiányzó vastag külső szegély a(z) ${check.range} táblázatnál: ${missingNames.join(', ')} oldal.`,
      };
    }

    case 'horizontal_border': {
      // Egy vagy több sor felső/alsó szegélyének 100%-os ellenőrzése (pl. vastag vagy pontvonal)
      const { c1, c2 } = h.parseRange(check.colsRange);
      const rows = Array.isArray(check.rows) ? check.rows : [check.row];
      const side = check.side; // 'top' | 'bottom'
      const validator = check.style === 'thick' ? h.isThickStyle : h.isDottedStyle;

      let okCount = 0;
      const total = rows.length * (c2 - c1 + 1);
      for (const row of rows) {
        const neighborRow = side === 'top' ? row - 1 : row + 1;
        const neighborSide = side === 'top' ? 'bottom' : 'top';
        for (let c = c1; c <= c2; c++) {
          const s1 = ws.getCell(row, c).border?.[side]?.style;
          const s2 = neighborRow >= 1 ? ws.getCell(neighborRow, c).border?.[neighborSide]?.style : null;
          if (validator(s1) || validator(s2)) okCount += 1;
        }
      }
      const ok = okCount === total;
      return {
        label: check.label,
        score: ok ? check.points : 0,
        max: check.points,
        status: ok ? 'ok' : 'fail',
        detail: ok
          ? `${check.label}: rendben.`
          : `${check.label}: hiányzó vagy nem megfelelő vonalstílus (${okCount}/${total} cellaszegély rendben).`,
      };
    }

    case 'vertical_border': {
      // Két oszlop közötti függőleges szegély 100%-os ellenőrzése (pl. hipermarketek között)
      const colLeft = h.colToNum(check.colLeft);
      const colRight = colLeft + 1;
      let okCount = 0;
      const total = check.rowEnd - check.rowStart + 1;
      for (let r = check.rowStart; r <= check.rowEnd; r++) {
        const s1 = ws.getCell(r, colLeft).border?.right?.style;
        const s2 = ws.getCell(r, colRight).border?.left?.style;
        if (h.isThickStyle(s1) || h.isThickStyle(s2)) okCount += 1;
      }
      const ok = okCount === total;
      return {
        label: check.label,
        score: ok ? check.points : 0,
        max: check.points,
        status: ok ? 'ok' : 'fail',
        detail: ok ? `${check.label}: rendben.` : `${check.label}: hiányzik a vastag függőleges elválasztó vonal (${okCount}/${total}).`,
      };
    }

    case 'inner_thin_borders': {
      const { c1, r1, c2, r2 } = h.parseRange(check.range);
      let checked = 0;
      let withBorder = 0;
      for (let r = r1; r <= r2; r++) {
        for (let c = c1; c <= c2; c++) {
          const b = ws.getCell(r, c).border || {};
          checked += 1;
          if (h.isThinStyle(b.top?.style) || h.isThinStyle(b.bottom?.style) || h.isThinStyle(b.left?.style) || h.isThinStyle(b.right?.style)) {
            withBorder += 1;
          }
        }
      }
      const ratio = checked > 0 ? withBorder / checked : 0;
      const ok = ratio >= 0.85;
      return {
        label: check.label,
        score: ok ? check.points : 0,
        max: check.points,
        status: ok ? 'ok' : 'fail',
        detail: ok
          ? `A belső vékony szegélyezés rendben.`
          : `A belső szegélyek hiányosak (${Math.round(ratio * 100)}%-ban szegélyezett).`,
      };
    }

    case 'func_range_rows': {
      // Soronkénti függvényellenőrzés (pl. E5:E9 SZUM, F5:F9 ÁTLAG, D12:I12 SZUM)
      let score = 0;
      let max = 0;
      const details = [];

      for (const rowSpec of check.items) {
        const cell = ws.getCell(rowSpec.cell);
        const formula = h.getCellFormula(cell);
        const norm = h.normalizeFormulaForMatch(formula);
        const expectedFunc = rowSpec.func.toUpperCase();
        const expectedRanges = Array.isArray(rowSpec.expectedRange)
          ? rowSpec.expectedRange
          : [rowSpec.expectedRange];

        const hasFunc = norm.includes(`${expectedFunc}(`);
        const hasRange = expectedRanges.some((er) => norm.includes(er.toUpperCase()));

        if (check.pointsPerItem === 1) {
          max += 1;
          if (hasFunc && hasRange) score += 1;
          else details.push(`${rowSpec.cell}: ${h.formulaToHungarian(formula)} (elvárt: =${h.formulaToHungarian(`${expectedFunc}(${expectedRanges[0]})`).slice(1)})`);
        } else {
          // 2 vagy 3 pont / elem: függvény (1p) + tartomány (1p) + opcionális formátum / stílus (1p)
          max += 2;
          let itemErr = [];
          if (hasFunc) score += 1;
          else itemErr.push(`hiányzó ${h.formulaToHungarian(`${expectedFunc}()`).slice(1, -2)} függvény`);
          if (hasFunc && hasRange) score += 1;
          else itemErr.push(`hibás tartomány`);

          if (rowSpec.unit) {
            max += 1;
            if (h.hasCustomUnit(cell.numFmt, rowSpec.units || [rowSpec.unit])) score += 1;
            else itemErr.push(`hiányzó „${rowSpec.unit}” formátumkód`);
          }
          if (rowSpec.checkBoldCenter) {
            max += 1;
            const isBold = Boolean(cell.font && cell.font.bold);
            const isCenter = cell.alignment && cell.alignment.horizontal === 'center';
            if (isBold && isCenter) score += 1;
            else itemErr.push(`hiányzó félkövér vagy középre igazítás`);
          }
          if (rowSpec.checkCenter) {
            max += 1;
            const isCenter = cell.alignment && cell.alignment.horizontal === 'center';
            if (isCenter) score += 1;
            else itemErr.push(`nem középre igazított`);
          }
          if (itemErr.length > 0) {
            details.push(`${rowSpec.cell} (${h.formulaToHungarian(formula)}): ${itemErr.join(', ')}`);
          }
        }
      }

      const status = score === max ? 'ok' : score > 0 ? 'partial' : 'fail';
      return {
        label: check.label,
        score,
        max,
        status,
        detail: status === 'ok'
          ? `Minden függvény és tartomány helyes (${max}/${max} pont).`
          : details.slice(0, 6).join(' | '),
      };
    }

    case 'if_formula_rows': {
      let score = 0;
      let max = 0;
      const details = [];

      for (const item of check.items) {
        const cell = ws.getCell(item.cell);
        const formula = h.getCellFormula(cell);
        const norm = h.normalizeFormulaForMatch(formula);
        const hasIf = norm.startsWith('IF(');
        const pCount = item.points || 3;
        max += pCount;

        if (!hasIf) {
          details.push(`${item.cell}: nincs HA függvény (${formula || 'üres'})`);
          continue;
        }

        let itemScore = 0;
        const errs = [];
        // 4 pontos verzió: HA (1p) + feltétel (1p) + igaz ág (1p) + hamis ág (1p)
        // 3 pontos verzió: feltétel (1p) + igaz ág (1p) + hamis ág (1p)
        if (pCount === 4) itemScore += 1;

        // IF(feltétel, igazÁg, hamisÁg) argumentumainak szétválasztása
        const inner = (formula || '').trim().replace(/^=/, '').replace(/^IF\(/i, '').replace(/\)$/, '');
        const args = [];
        let cur = '';
        let inQuotes = false;
        let depth = 0;
        for (let i = 0; i < inner.length; i++) {
          const ch = inner[i];
          if (ch === '"') inQuotes = !inQuotes;
          else if (!inQuotes && ch === '(') depth += 1;
          else if (!inQuotes && ch === ')') depth -= 1;
          else if (!inQuotes && depth === 0 && (ch === ',' || ch === ';')) {
            args.push(cur.trim());
            cur = '';
            continue;
          }
          cur += ch;
        }
        if (cur.trim()) args.push(cur.trim());

        const condStr = (args[0] || '').replace(/\s+/g, '').toUpperCase();
        const argTrue = (args[1] || '').toLowerCase();
        const argFalse = (args[2] || '').toLowerCase();

        const refPat = `\\$?${item.refCell.replace(/(\d+)/, '\\$?$1').toUpperCase()}`;
        const thrStr = String(item.threshold);
        const expectedOp = item.op || '>='; // '>=' (legalább) vagy '>' (meghaladja)

        let isDirectCond = false;
        let isInvertedCond = false;
        if (expectedOp === '>=') {
          // Pontosan ref >= thr vagy thr <= ref; logikailag ekvivalens inverz: ref < thr vagy thr > ref
          isDirectCond = new RegExp(`^(${refPat}>=${thrStr}|${thrStr}<=${refPat})$`).test(condStr);
          isInvertedCond = new RegExp(`^(${refPat}<${thrStr}|${thrStr}>${refPat})$`).test(condStr);
        } else if (expectedOp === '>') {
          // Pontosan ref > thr vagy thr < ref; logikailag ekvivalens inverz: ref <= thr vagy thr >= ref
          isDirectCond = new RegExp(`^(${refPat}>${thrStr}|${thrStr}<${refPat})$`).test(condStr);
          isInvertedCond = new RegExp(`^(${refPat}<=${thrStr}|${thrStr}>=${refPat})$`).test(condStr);
        } else {
          isDirectCond = new RegExp(`^(${refPat}>=?${thrStr}|${thrStr}<=?${refPat})$`).test(condStr);
          isInvertedCond = new RegExp(`^(${refPat}<=?${thrStr}|${thrStr}>=?${refPat})$`).test(condStr);
        }

        const hasCond = isDirectCond || isInvertedCond;
        if (hasCond) itemScore += 1;
        else errs.push(`hibás feltétel vagy relációs jel (elvárt: ${item.refCell}${expectedOp}${item.threshold})`);

        const trueExpected = item.trueText.trim().replace(/\s+/g, ' ').toLowerCase();
        const falseExpected = item.falseText.trim().replace(/\s+/g, ' ').toLowerCase();
        const trueAlt = trueExpected.replace(/\.$/, '');
        const falseAlt = falseExpected.replace(/\.$/, '');
        const extractQuotedLiteral = (arg) => {
          const m = String(arg || '').trim().match(/^"([\s\S]*)"$/);
          return m ? m[1].trim().replace(/\s+/g, ' ').toLowerCase() : null;
        };
        const matchBranch = (branch, exp, alt) => {
          const lit = extractQuotedLiteral(branch);
          return lit !== null && (lit === exp || lit === alt);
        };

        const expectedInTrue = isInvertedCond ? [falseExpected, falseAlt, item.falseText] : [trueExpected, trueAlt, item.trueText];
        const expectedInFalse = isInvertedCond ? [trueExpected, trueAlt, item.trueText] : [falseExpected, falseAlt, item.falseText];

        if (matchBranch(argTrue, expectedInTrue[0], expectedInTrue[1])) itemScore += 1;
        else errs.push(`hibás vagy hiányzó igaz ág („${expectedInTrue[2]}”)`);

        if (matchBranch(argFalse, expectedInFalse[0], expectedInFalse[1])) itemScore += 1;
        else errs.push(`hibás vagy hiányzó hamis ág („${expectedInFalse[2]}”)`);

        score += itemScore;
        if (errs.length > 0) {
          details.push(`${item.cell} (${h.formulaToHungarian(formula)}): ${errs.join(', ')}`);
        }
      }

      const status = score === max ? 'ok' : score > 0 ? 'partial' : 'fail';
      return {
        label: check.label,
        score,
        max,
        status,
        detail: status === 'ok'
          ? `A HA függvény feltétele és ágai minden cellában helyesek.`
          : details.slice(0, 5).join(' | '),
      };
    }

    case 'countif_cell': {
      const cell = ws.getCell(check.cell);
      const formula = h.getCellFormula(cell);
      const norm = h.normalizeFormulaForMatch(formula);
      const hasFunc = norm.includes('COUNTIF(');
      const hasRange = norm.includes(check.expectedRange.toUpperCase());
      const critStr = String(check.criterion).toUpperCase();
      const hasCrit = norm.includes(`,${critStr})`) || norm.includes(`,"${critStr}")`) || norm.includes(`,"=${critStr}")`);

      let score = 0;
      const errs = [];

      if (check.splitFuncAndRange) {
        // 4 pontos (Témazáró D19): függvény (1p) + tartomány (1p) + kritérium (1p) + középre (1p)
        if (hasFunc) score += 1; else errs.push('hiányzó DARABTELI függvény');
        if (hasFunc && hasRange) score += 1; else errs.push(`hibás tartomány (elvárt: ${check.expectedRange})`);
        if (hasFunc && hasCrit) score += 1; else errs.push(`hibás kritérium (elvárt: ${check.criterion})`);
        if (cell.alignment && cell.alignment.horizontal === 'center') score += 1; else errs.push('nem középre igazított');
      } else {
        // 3 pontos (02-es D17): DARABTELI+tartomány (1p) + kritérium (1p) + db formátum (1p)
        if (hasFunc && hasRange) score += 1; else errs.push(`hiányzó DARABTELI(${check.expectedRange};...)`);
        if (hasFunc && hasCrit) score += 1; else errs.push(`hibás kritérium (elvárt: ${check.criterion})`);
        if (h.hasCustomUnit(cell.numFmt, ['db'])) score += 1; else errs.push('hiányzó „db” formátumkód');
      }

      const status = score === check.points ? 'ok' : score > 0 ? 'partial' : 'fail';
      return {
        label: check.label,
        score,
        max: check.points,
        status,
        detail: status === 'ok'
          ? `Helyes DARABTELI képlet (${h.formulaToHungarian(formula)}).`
          : `${check.cell} (${h.formulaToHungarian(formula)}): ${errs.join(', ')}.`,
      };
    }

    case 'arithmetic_rows': {
      // Soronkénti képlet + opcionális abszolút hivatkozás + opcionális formátumkód
      const commentCell = check.webExcelCommentCell ? ws.getCell(check.webExcelCommentCell) : null;
      const commentText = commentCell ? h.stripAccents(h.getCellCommentText(commentCell)) : '';
      const hasWebExcelNote = Boolean(
        commentCell && (commentText.includes('nem tamogatott') || commentText.includes('funkcio'))
      );

      let score = 0;
      let max = 0;
      const details = [];

      for (let r = check.rowStart; r <= check.rowEnd; r++) {
        const addr = `${check.col}${r}`;
        const cell = ws.getCell(addr);
        const formula = h.getCellFormula(cell);
        const norm = h.normalizeFormulaForMatch(formula);
        const errs = [];

        if (check.op === 'sub_and_mul') {
          // Pl. I25 = G25 - G25*H25 vagy G25*(1-H25)
          max += 2;
          const a = `${check.colA}${r}`;
          const b = `${check.colB}${r}`;
          const hasA = h.hasAnyRef(formula, check.colA, r);
          const hasB = h.hasAnyRef(formula, check.colB, r);
          const hasMul = norm.includes('*');
          const hasSub = norm.includes('-');
          if (formula && hasA && hasB && hasMul) score += 1;
          else errs.push(`hiányzó szorzás (${a}, ${b})`);
          if (formula && hasA && hasSub) score += 1;
          else errs.push(`hiányzó kivonás`);
        } else {
          // Egyszerű művelet: -, *, +, /
          max += 1;
          const opChar = check.op; // '-', '*', '+', '/'
          const hasA = check.absA
            ? h.hasAnyRef(formula, check.absA.col, check.absA.row)
            : h.hasAnyRef(formula, check.colA, r);
          const hasB = check.absB
            ? h.hasAnyRef(formula, check.absB.col, check.absB.row)
            : h.hasAnyRef(formula, check.colB, r);
          const hasOp = norm.includes(opChar);

          if (formula && hasOp && hasA && hasB) {
            score += 1;
          } else {
            errs.push(`hibás vagy hiányzó képlet`);
          }

          if (check.requireAbs) {
            max += 1;
            const { col: ac, row: ar } = check.requireAbs;
            if (formula && h.hasAbsRef(formula, ac, ar)) {
              score += 1;
            } else {
              errs.push(`hiányzik az abszolút hivatkozás ($${ac}$${ar})`);
            }
          }
        }

        if (check.format === 'nap') {
          max += 1;
          if (hasWebExcelNote || h.hasCustomUnit(cell.numFmt, ['nap'])) score += 1;
          else errs.push('hiányzó „nap” formátumkód');
        } else if (check.format === 'ft_0dec') {
          max += 1;
          if (h.isCurrencyFt(cell.numFmt, true)) score += 1;
          else errs.push('hiányzó Ft (0 tizedesjegy) formátum');
        } else if (check.format === 'usd_2dec') {
          max += 2;
          if (h.isCurrencyUsd(cell.numFmt, false)) score += 1;
          else errs.push('hiányzó $ pénznem formátum');
          if (h.hasTwoDecimals(cell.numFmt)) score += 1;
          else errs.push('nem 2 tizedesjegyű');
        } else if (check.format === '2dec') {
          max += 1;
          if (h.hasTwoDecimals(cell.numFmt)) score += 1;
          else errs.push('nem 2 tizedesjegyű');
        }

        if (errs.length > 0) {
          details.push(`${addr} (${h.formulaToHungarian(formula)}): ${errs.join(', ')}`);
        }
      }

      const status = score === max ? 'ok' : score > 0 ? 'partial' : 'fail';
      return {
        label: check.label,
        score,
        max,
        status,
        detail: status === 'ok'
          ? `Minden sor képlete és formázása helyes (${max}/${max} pont).`
          : details.slice(0, 5).join(' | ') + (details.length > 5 ? ` … (+${details.length - 5} sor)` : ''),
      };
    }

    case 'discount_rows_hotel': {
      // 03-as dolgozat F6:F15: százalékformátum (1p) + helyes kedvezmény a diák saját E sorából (1p)
      let score = 0;
      let max = 0;
      const details = [];
      for (let r = check.rowStart; r <= check.rowEnd; r++) {
        max += 2;
        const fCell = ws.getCell(`F${r}`);
        const eVal = h.getCellNumericOrTextValue(ws.getCell(`E${r}`));
        const fVal = h.getCellNumericOrTextValue(fCell);
        const errs = [];

        if (h.isPercentFormat(fCell.numFmt)) score += 1;
        else errs.push('nem százalékformátumú');

        // Elvárt kedvezmény a diák saját E cellája alapján (100 000 Ft-onként 5%)
        let expectedPct = null;
        if (typeof eVal === 'number' && !Number.isNaN(eVal)) {
          expectedPct = Math.floor(eVal / 100000) * 0.05;
        }
        if (expectedPct !== null && typeof fVal === 'number' && h.approxEqual(fVal, expectedPct, 0.001)) {
          score += 1;
        } else {
          const expDisplay = expectedPct !== null ? `${Math.round(expectedPct * 100)}%` : '?';
          const actDisplay = typeof fVal === 'number' ? `${Math.round(fVal * 100)}%` : String(fVal ?? 'üres');
          errs.push(`hibás mérték (${actDisplay}, elvárt: ${expDisplay})`);
        }
        if (errs.length > 0) details.push(`F${r}: ${errs.join(', ')}`);
      }
      const status = score === max ? 'ok' : score > 0 ? 'partial' : 'fail';
      return {
        label: check.label,
        score,
        max,
        status,
        detail: status === 'ok'
          ? `Minden sor kedvezménye és százalékformátuma helyes (${max}/${max} pont).`
          : details.slice(0, 5).join(' | '),
      };
    }

    case 'discount_rows_warehouse': {
      // Témazáró H25:H31: 50+ nap -> 0%, 40-49 -> 5%, 30-39 -> 10% stb.
      let score = 0;
      let max = 0;
      const details = [];
      for (let r = check.rowStart; r <= check.rowEnd; r++) {
        max += 2;
        const hCell = ws.getCell(`H${r}`);
        const fVal = h.getCellNumericOrTextValue(ws.getCell(`F${r}`));
        const hVal = h.getCellNumericOrTextValue(hCell);
        const errs = [];

        if (h.isPercentFormat(hCell.numFmt)) score += 1;
        else errs.push('nem százalékformátumú');

        let expectedPct = check.expectedByRow[String(r)];
        if (typeof fVal === 'number' && !Number.isNaN(fVal)) {
          const brackets = Math.max(0, Math.floor((59 - Math.floor(fVal)) / 10));
          // 50+ -> 0%, 40-49 -> 5%, 30-39 -> 10%, 20-29 -> 15%...
          expectedPct = fVal >= 50 ? 0 : (5 - Math.floor(fVal / 10)) * 0.05;
        }
        if (typeof hVal === 'number' && h.approxEqual(hVal, expectedPct, 0.001)) {
          score += 1;
        } else {
          const expDisplay = `${Math.round(expectedPct * 100)}%`;
          const actDisplay = typeof hVal === 'number' ? `${Math.round(hVal * 100)}%` : String(hVal ?? 'üres');
          errs.push(`hibás mérték (${actDisplay}, elvárt: ${expDisplay})`);
        }
        if (errs.length > 0) details.push(`H${r}: ${errs.join(', ')}`);
      }
      const status = score === max ? 'ok' : score > 0 ? 'partial' : 'fail';
      return {
        label: check.label,
        score,
        max,
        status,
        detail: status === 'ok'
          ? `Minden sor kedvezménye és százalékformátuma helyes (${max}/${max} pont).`
          : details.slice(0, 5).join(' | '),
      };
    }

    default:
      return {
        label: check.label,
        score: 0,
        max: check.points || 0,
        status: 'fail',
        detail: `Ismeretlen ellenőrzési típus: ${check.type}`,
      };
  }
}

/**
 * Kiértékel egy Excel-fájlt (Buffer) a megadott dolgozat-szabályzat (rubric) alapján.
 */
async function evaluateWorkbook(buffer, filename, studentName, rubric) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);

  if (!wb.worksheets || wb.worksheets.length === 0) {
    throw new Error('A feltöltött Excel-fájl nem tartalmaz munkalapot.');
  }

  const ws = wb.worksheets[0];
  const ctx = { wb, ws, filename };

  const items = [];
  let totalScore = 0;
  let totalMax = 0;

  for (const item of rubric.items) {
    const subResults = [];
    let itemScore = 0;
    let itemMax = 0;

    for (const check of item.checks) {
      const res = evaluateCheck(check, ctx);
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
    rubricTitle: rubric.title,
    studentName: studentName || filename.replace(/\.xlsx$/i, ''),
    filename,
    sheetName: ws.name,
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
  evaluateWorkbook,
};
