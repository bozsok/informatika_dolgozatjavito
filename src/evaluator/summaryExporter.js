/**
 * Önálló, nyomtatható / PDF-be menthető tanári összesítő .html riport generálása
 * (osztálystatisztika, jegyeloszlás, ABC-sorrendű tanulói lista, feladatonkénti hibaösszesítés).
 */

function escapeHtml(str) {
  if (str == null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function generateSummaryHtml(evaluations, options = {}) {
  const evals = Array.isArray(evaluations) ? evaluations : [];
  const className = options.className || '';
  const rubricTitle = options.rubricTitle || (evals[0] && evals[0].rubricTitle) || 'Excel-dolgozat';
  const hasRoster = Array.isArray(options.rosterStudents) && options.rosterStudents.length > 0;
  const roster = hasRoster
    ? options.rosterStudents
    : evals.map((e, i) => ({ id: e.studentId || `s_${i}`, name: e.studentName }));

  // U-03: A névsoros összesítő kizárólag stabil tanulóazonosító (studentId) alapján párosít,
  // így két azonos nevű tanuló eredménye soha nem keveredhet vagy duplázódhat.
  const byId = new Map();
  evals.forEach((ev, i) => {
    const key = ev.studentId || (!hasRoster ? `s_${i}` : null);
    if (key) byId.set(key, ev);
  });

  const rows = roster.map((stu, idx) => {
    const ev = stu.id ? (byId.get(stu.id) || null) : null;
    return { idx: idx + 1, name: stu.name, ev };
  });

  const doneEvals = rows.map((r) => r.ev).filter(Boolean);
  const doneCount = doneEvals.length;
  const provisionalCount = doneEvals.filter((e) => e.isProvisional).length;
  const totalCount = rows.length;

  const avgGrade = doneCount
    ? (doneEvals.reduce((s, e) => s + e.grade, 0) / doneCount).toFixed(2)
    : '–';
  const avgPct = doneCount
    ? (doneEvals.reduce((s, e) => s + e.percent, 0) / doneCount).toFixed(1) + '%'
    : '–';
  const maxAchieved = doneCount ? Math.max(...doneEvals.map((e) => e.score)) : null;
  const minAchieved = doneCount ? Math.min(...doneEvals.map((e) => e.score)) : null;
  const maxPossible = doneCount ? doneEvals[0].maxScore : null;

  // Jegyeloszlás (5 → 1)
  const gradeCounts = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
  for (const ev of doneEvals) {
    if (gradeCounts[ev.grade] !== undefined) gradeCounts[ev.grade] += 1;
  }
  const gradeNames = { 5: 'Jeles (5)', 4: 'Jó (4)', 3: 'Közepes (3)', 2: 'Elégséges (2)', 1: 'Elégtelen (1)' };

  const gradeBarsHtml = [5, 4, 3, 2, 1]
    .map((g) => {
      const cnt = gradeCounts[g];
      const pct = doneCount ? Math.round((cnt / doneCount) * 100) : 0;
      return `<div class="dist-row">
        <div class="dist-label"><span class="grade-pill grade-${g}">${g}</span> ${gradeNames[g]}</div>
        <div class="dist-bar-wrap"><div class="dist-bar grade-bar-${g}" style="width: ${pct}%"></div></div>
        <div class="dist-val"><strong>${cnt} fő</strong> (${pct}%)</div>
      </div>`;
    })
    .join('');

  // Tanulói sorok ABC-sorrendben
  const studentRowsHtml = rows
    .map((r) => {
      if (!r.ev) {
        return `<tr class="row-missing">
          <td class="c-center">${r.idx}.</td>
          <td>${escapeHtml(r.name)}</td>
          <td class="c-center"><span class="badge badge-missing">Nincs javítva</span></td>
          <td class="c-center">–</td>
          <td class="c-center">–</td>
          <td class="c-center">–</td>
          <td class="c-center">–</td>
        </tr>`;
      }
      const issues = (r.ev.items || []).filter((it) => it.score < it.max).length;
      const isProv = Boolean(r.ev.isProvisional);
      const badgeHtml = isProv
        ? `<span class="badge badge-provisional">Előzetes (${r.ev.pendingReviewCount || 0} vár)</span>`
        : '<span class="badge badge-ok">Kiértékelve</span>';
      return `<tr>
        <td class="c-center">${r.idx}.</td>
        <td><strong>${escapeHtml(r.name)}</strong></td>
        <td class="c-center">${badgeHtml}</td>
        <td class="c-center"><strong>${r.ev.score}</strong> / ${r.ev.maxScore} p</td>
        <td class="c-center">${r.ev.percent}%</td>
        <td class="c-center"><span class="grade-pill grade-${r.ev.grade}">${r.ev.grade}</span>${isProv ? '<div style="font-size:10.5px;color:#92400e;">előzetes</div>' : ''}</td>
        <td class="c-center">${issues} db</td>
      </tr>`;
    })
    .join('');

  // Feladatonkénti osztály-elemzés (U-03: kizárólag item.id alapú párosítás + eltérő rubricVersion jelzése)
  let itemsAnalysisHtml = '';
  if (doneCount > 0 && doneEvals.some((ev) => Array.isArray(ev.items) && ev.items.length > 0)) {
    const rubricVersions = Array.from(new Set(doneEvals.map((ev) => ev.rubricVersion || 'legacy')));
    const hasMixedVersions = rubricVersions.length > 1;

    const evalItemMaps = doneEvals.map((ev) => {
      const m = new Map();
      for (const it of ev.items || []) {
        m.set(String(it.id), it);
      }
      return m;
    });

    const catalogById = new Map();
    for (const ev of doneEvals) {
      for (const it of ev.items || []) {
        const key = String(it.id);
        if (!catalogById.has(key)) {
          catalogById.set(key, { id: it.id, title: it.title, max: it.max });
        }
      }
    }

    const sortedCatalog = Array.from(catalogById.values()).sort((a, b) => {
      const na = Number(a.id);
      const nb = Number(b.id);
      if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
      return String(a.id).localeCompare(String(b.id), 'hu');
    });

    const itemStats = sortedCatalog.map((baseItem) => {
      const key = String(baseItem.id);
      let sumScore = 0;
      let sumMax = 0;
      let failOrPartial = 0;
      let matchedCount = 0;
      for (const itemMap of evalItemMaps) {
        const it = itemMap.get(key);
        if (!it) continue;
        matchedCount += 1;
        sumScore += it.score;
        sumMax += it.max;
        if (it.score < it.max) failOrPartial += 1;
      }
      const avgPercent = sumMax > 0 ? Math.round((sumScore / sumMax) * 100) : 0;
      return {
        id: baseItem.id,
        title: baseItem.title,
        max: baseItem.max,
        avgPercent,
        failOrPartial,
        matchedCount,
      };
    });

    const versionWarningHtml = hasMixedVersions
      ? `<div class="version-warning"><strong>Figyelem (eltérő rubrikaverziók):</strong> Az osztály értékelései különböző rubrikaverziókkal készültek (${escapeHtml(rubricVersions.join(', '))}), ezért az egyes tételek csak azonos tételazonosító mentén, korlátozottan összehasonlíthatók.</div>`
      : '';

    itemsAnalysisHtml = `
      <section class="card page-break-before">
        <h2>Feladatonkénti osztály-elemzés</h2>
        <p class="section-sub">A táblázat megmutatja, hogy az egyes feladatok hány százalékban sikerültek a kiértékelt tanulóknál (pirossal kiemelve a 60% alattiak).</p>
        ${versionWarningHtml}
        <table>
          <thead>
            <tr>
              <th class="c-center" style="width: 48px;">#</th>
              <th>Feladat / értékelési tétel</th>
              <th class="c-center" style="width: 90px;">Max pont</th>
              <th class="c-center" style="width: 130px;">Hibázók száma</th>
              <th class="c-center" style="width: 120px;">Átlag (%)</th>
            </tr>
          </thead>
          <tbody>
            ${itemStats
              .map((st) => {
                const cls = st.avgPercent < 60 ? 'item-hard' : st.avgPercent < 85 ? 'item-mid' : 'item-good';
                return `<tr class="${cls}">
                  <td class="c-center">${st.id}.</td>
                  <td>${escapeHtml(st.title)}</td>
                  <td class="c-center">${st.max} p</td>
                  <td class="c-center">${st.failOrPartial} / ${st.matchedCount} fő</td>
                  <td class="c-center"><strong>${st.avgPercent}%</strong></td>
                </tr>`;
              })
              .join('')}
          </tbody>
        </table>
      </section>
    `;
  }

  const dateStr = new Date().toLocaleString('hu-HU', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const headingTitle = className ? `${className} osztály – Tanári összesítő` : 'Tanári összesítő';

  return `<!DOCTYPE html>
<html lang="hu">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(headingTitle)} – ${escapeHtml(rubricTitle)}</title>
  <style>
    :root {
      --bg: #f4f6f9;
      --card: #ffffff;
      --text: #0f172a;
      --muted: #64748b;
      --border: #e2e8f0;
      --accent: #2563eb;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 28px 16px 48px;
      font-family: "Segoe UI", system-ui, -apple-system, sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.5;
    }
    .container {
      max-width: 980px;
      margin: 0 auto;
      display: flex;
      flex-direction: column;
      gap: 20px;
    }
    .card {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 22px 26px;
      box-shadow: 0 2px 10px rgba(15, 23, 42, 0.04);
    }
    .hero-top {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
      flex-wrap: wrap;
    }
    .rubric-tag {
      display: inline-block;
      font-size: 12px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--accent);
      background: #eff6ff;
      padding: 4px 10px;
      border-radius: 999px;
      margin-bottom: 8px;
    }
    h1 {
      margin: 0 0 4px;
      font-size: 24px;
    }
    h2 {
      margin: 0 0 10px;
      font-size: 18px;
    }
    .meta, .section-sub {
      color: var(--muted);
      font-size: 13.5px;
      margin: 0 0 14px;
    }
    .btn-print {
      background: var(--accent);
      color: #ffffff;
      border: none;
      border-radius: 8px;
      padding: 10px 16px;
      font-size: 14px;
      font-weight: 600;
      cursor: pointer;
    }
    .btn-print:hover {
      background: #1d4ed8;
    }
    .stats-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
      gap: 12px;
      margin-top: 16px;
    }
    .stat-box {
      background: #f8fafc;
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 12px 16px;
    }
    .stat-label {
      font-size: 12.5px;
      color: var(--muted);
    }
    .stat-val {
      font-size: 22px;
      font-weight: 800;
      margin-top: 2px;
    }
    .dist-list {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .dist-row {
      display: grid;
      grid-template-columns: 160px 1fr 110px;
      align-items: center;
      gap: 12px;
      font-size: 14px;
    }
    .dist-label {
      display: flex;
      align-items: center;
      gap: 8px;
      font-weight: 600;
    }
    .dist-bar-wrap {
      height: 14px;
      background: #e2e8f0;
      border-radius: 999px;
      overflow: hidden;
    }
    .dist-bar {
      height: 100%;
      border-radius: 999px;
    }
    .grade-bar-5 { background: #16a34a; }
    .grade-bar-4 { background: #0284c7; }
    .grade-bar-3 { background: #ca8a04; }
    .grade-bar-2 { background: #ea580c; }
    .grade-bar-1 { background: #dc2626; }
    .dist-val {
      text-align: right;
      font-size: 13.5px;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 14px;
    }
    th, td {
      padding: 9px 10px;
      border-bottom: 1px solid var(--border);
      text-align: left;
    }
    th {
      background: #f8fafc;
      font-size: 12px;
      text-transform: uppercase;
      letter-spacing: 0.03em;
      color: var(--muted);
    }
    .c-center { text-align: center; }
    .row-missing td { color: var(--muted); }
    .badge {
      display: inline-block;
      padding: 2px 9px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 700;
    }
    .badge-ok { background: #f0fdf4; color: #15803d; border: 1px solid #bbf7d0; }
    .badge-missing { background: #f1f5f9; color: #64748b; border: 1px solid #cbd5e1; }
    .grade-pill {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 28px;
      height: 28px;
      border-radius: 7px;
      font-weight: 800;
      font-size: 14px;
    }
    .grade-5 { background: #dcfce7; color: #166534; }
    .grade-4 { background: #e0f2fe; color: #075985; }
    .grade-3 { background: #fef9c3; color: #854d0e; }
    .grade-2 { background: #ffedd5; color: #9a3412; }
    .grade-1 { background: #fee2e2; color: #991b1b; }
    .item-hard td { background: #fef2f2; }
    .item-mid td { background: #fffbeb; }
    .version-warning {
      background: #fffbeb;
      border: 1px solid #fcd34d;
      color: #92400e;
      border-radius: 8px;
      padding: 10px 14px;
      font-size: 13px;
      margin-bottom: 14px;
    }
    .badge-provisional {
      background: #fef3c7;
      color: #92400e;
      border: 1px solid #fcd34d;
    }
    @page {
      size: auto;
      margin: 12mm 14mm;
      @top-left { content: ""; }
      @top-center { content: ""; }
      @top-right { content: ""; }
      @bottom-left { content: ""; }
      @bottom-center { content: ""; }
      @bottom-right { content: ""; }
    }
    @media print {
      body { background: #ffffff; padding: 0; }
      .btn-print { display: none; }
      .card { box-shadow: none; border-color: #cbd5e1; }
      .card tr { break-inside: avoid; }
      .page-break-before { break-before: page; }
    }
  </style>
</head>
<body>
  <div class="container">
    <section class="card">
      <div class="hero-top">
        <div>
          <span class="rubric-tag">${escapeHtml(rubricTitle)}</span>
          <h1>${escapeHtml(headingTitle)}</h1>
          <p class="meta">Készült: ${escapeHtml(dateStr)}</p>
        </div>
        <button type="button" class="btn-print" onclick="window.print()">Nyomtatás / Mentés PDF-ként</button>
      </div>

      ${provisionalCount > 0 ? `<div class="version-warning" style="margin-top: 14px; margin-bottom: 0;"><strong>Előzetes összesítő:</strong> ${provisionalCount} tanuló dolgozatában még vannak tanári jóváhagyásra váró tartalmi tételek.</div>` : ''}

      <div class="stats-grid">
        <div class="stat-box"><div class="stat-label">Kiértékelt tanulók</div><div class="stat-val">${doneCount} / ${totalCount} fő</div></div>
        <div class="stat-box"><div class="stat-label">Osztályátlag</div><div class="stat-val">${avgGrade}</div></div>
        <div class="stat-box"><div class="stat-label">Átlagos eredmény</div><div class="stat-val">${avgPct}</div></div>
        <div class="stat-box"><div class="stat-label">Pontszám-tartomány</div><div class="stat-val">${doneCount ? `${minAchieved} – ${maxAchieved} / ${maxPossible}` : '–'}</div></div>
      </div>
    </section>

    <section class="card">
      <h2>Jegyeloszlás</h2>
      <div class="dist-list">${gradeBarsHtml}</div>
    </section>

    <section class="card">
      <h2>Tanulói eredmények (ABC-sorrendben)</h2>
      <table>
        <thead>
          <tr>
            <th class="c-center" style="width: 44px;">#</th>
            <th>Tanuló neve</th>
            <th class="c-center" style="width: 118px;">Állapot</th>
            <th class="c-center" style="width: 115px;">Pontszám</th>
            <th class="c-center" style="width: 90px;">Százalék</th>
            <th class="c-center" style="width: 68px;">Jegy</th>
            <th class="c-center" style="width: 120px;">Hibás tételek</th>
          </tr>
        </thead>
        <tbody>${studentRowsHtml}</tbody>
      </table>
    </section>

    ${itemsAnalysisHtml}
  </div>
</body>
</html>`;
}

module.exports = {
  generateSummaryHtml,
};
