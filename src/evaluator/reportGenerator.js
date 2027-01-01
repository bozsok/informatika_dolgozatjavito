/**
 * Önálló, internetkapcsolat nélkül megnyitható, magyarázó .html riport generálása a diákok számára.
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

function gradeLabel(grade) {
  const map = {
    5: 'Jeles (5)',
    4: 'Jó (4)',
    3: 'Közepes (3)',
    2: 'Elégséges (2)',
    1: 'Elégtelen (1)',
  };
  return map[grade] || String(grade);
}

function gradeClass(grade) {
  if (grade >= 5) return 'grade-5';
  if (grade === 4) return 'grade-4';
  if (grade === 3) return 'grade-3';
  if (grade === 2) return 'grade-2';
  return 'grade-1';
}

function generateStudentHtml(evaluation) {
  const dateStr = new Date(evaluation.evaluatedAt || Date.now()).toLocaleString('hu-HU', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const fnLower = String(evaluation.filename || '').toLowerCase();
  const sourceKindLabel = fnLower.endsWith('.pptx')
    ? 'Bemutató'
    : fnLower.endsWith('.zip')
      ? 'Leadás'
      : (fnLower.endsWith('.docx') || fnLower.endsWith('.txt'))
        ? 'Dokumentum'
        : 'Munkalap';
  const okCount = evaluation.items.filter((i) => i.score >= i.max).length;
  const partialCount = evaluation.items.filter((i) => i.score > 0 && i.score < i.max).length;
  const failCount = evaluation.items.filter((i) => i.score <= 0).length;

  const thresholdRows = (evaluation.thresholds || [])
    .map((t) => {
      const pctText = typeof t.minPct === 'number' ? ` (${t.minPct}–${t.maxPct}%)` : '';
      return `<tr class="${t.grade === evaluation.grade ? 'active-grade' : ''}">
        <td><strong>${t.grade}</strong> – ${escapeHtml(gradeLabel(t.grade).split(' ')[0])}${pctText}</td>
        <td>${t.min} – ${t.max} pont</td>
      </tr>`;
    })
    .join('');

  const itemsHtml = evaluation.items
    .map((item) => {
      const isPendingReview = Boolean(item.needsReview && item.reviewStatus === 'pending');
      const baseStatus = item.score >= item.max ? 'ok' : item.score > 0 ? 'partial' : 'fail';
      const status = isPendingReview ? 'partial' : baseStatus;
      const statusText = isPendingReview
        ? 'Ellenőrzésre vár (előzetes)'
        : baseStatus === 'ok'
          ? 'Helyes'
          : baseStatus === 'partial'
            ? 'Részben helyes'
            : 'Hibás / Hiányzik';
      const isOverridden = typeof item.autoScore === 'number' && item.score !== item.autoScore;

      const checksHtml = (item.checks || [])
        .map((ch) => {
          const chBase = ch.score >= ch.max ? 'ok' : ch.score > 0 ? 'partial' : 'fail';
          const chStatus = isPendingReview ? 'partial' : chBase;
          const icon = isPendingReview ? '?' : chBase === 'ok' ? '✓' : chBase === 'partial' ? '!' : '✕';
          const previewTextHtml = ch.previewText
            ? `<pre class="check-preview-text">${escapeHtml(ch.previewText)}</pre>`
            : '';
          const isSafeImg = typeof ch.previewImageDataUrl === 'string' &&
            /^data:image\/(png|jpeg|bmp);base64,[A-Za-z0-9+/=]+$/.test(ch.previewImageDataUrl);
          const previewImgHtml = isSafeImg
            ? `<img class="check-preview-img" src="${ch.previewImageDataUrl}" alt="${escapeHtml(ch.label)} előnézet" />`
            : '';
          return `<li class="check-row check-${chStatus}">
            <span class="check-icon">${icon}</span>
            <div class="check-body">
              <div class="check-header">
                <span class="check-label">${escapeHtml(ch.label)}</span>
                <span class="check-pts">${ch.score} / ${ch.max} p</span>
              </div>
              <div class="check-detail">${escapeHtml(ch.detail)}</div>
              ${previewTextHtml}
              ${previewImgHtml}
            </div>
          </li>`;
        })
        .join('');

      const overrideHtml = isOverridden || item.overrideNote
        ? `<div class="teacher-note">
            <strong>Tanári módosítás / megjegyzés:</strong>
            ${isOverridden ? `Pontszám módosítva (${item.autoScore} p → ${item.score} p). ` : ''}
            ${item.overrideNote ? escapeHtml(item.overrideNote) : ''}
          </div>`
        : '';

      const slideNum =
        Number.isInteger(item.slideNumber)
          ? item.slideNumber
          : (() => {
              const m = String(item.title || '').match(/^(\d+)\.\s*dia\b/i);
              return m ? parseInt(m[1], 10) : null;
            })();
      const hasSlidePrev =
        slideNum &&
        Array.isArray(evaluation.slidePreviews) &&
        evaluation.slidePreviews.some((sl) => Number(sl.slideNumber) === slideNum);
      const slideJumpBtnHtml = hasSlidePrev
        ? `<button type="button" class="btn-slide-jump" data-slide-num="${slideNum}" data-slide-caption="${escapeHtml(`${slideNum}. dia – ${item.id}. ${item.title}`)}" title="${slideNum}. dia megtekintése nagyban">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><polyline points="21 15 16 10 5 21"></polyline></svg>
            <span>${slideNum}. dia</span>
          </button>`
        : '';

      return `<article class="item-card item-${status}" data-status="${status}">
        <div class="item-head">
          <div class="item-title-wrap">
            <span class="item-num">${item.id}.</span>
            <h3 class="item-title">${escapeHtml(item.title)}</h3>
          </div>
          <div class="item-badges">
            ${slideJumpBtnHtml}
            <span class="badge badge-${status}">${statusText}</span>
            <span class="score-pill">${item.score} / ${item.max} pont</span>
          </div>
        </div>
        <ul class="check-list">${checksHtml}</ul>
        ${overrideHtml}
      </article>`;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="hu">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Értékelés – ${escapeHtml(evaluation.studentName)} – ${escapeHtml(evaluation.rubricTitle)}</title>
  <style>
    :root {
      --bg: #f4f6f9;
      --card: #ffffff;
      --text: #1e293b;
      --muted: #64748b;
      --border: #e2e8f0;
      --ok: #15803d;
      --ok-bg: #f0fdf4;
      --ok-border: #bbf7d0;
      --partial: #b45309;
      --partial-bg: #fffbeb;
      --partial-border: #fde68a;
      --fail: #b91c1c;
      --fail-bg: #fef2f2;
      --fail-border: #fecaca;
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
      max-width: 920px;
      margin: 0 auto;
    }
    .hero {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 24px 28px;
      box-shadow: 0 2px 10px rgba(15, 23, 42, 0.05);
      margin-bottom: 20px;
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
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--accent);
      background: #eff6ff;
      padding: 4px 10px;
      border-radius: 999px;
      margin-bottom: 8px;
    }
    h1 {
      margin: 0 0 6px;
      font-size: 24px;
      line-height: 1.25;
    }
    .meta {
      color: var(--muted);
      font-size: 14px;
      display: flex;
      flex-wrap: wrap;
      gap: 14px;
    }
    .grade-box {
      text-align: center;
      padding: 14px 22px;
      border-radius: 12px;
      min-width: 160px;
      border: 2px solid transparent;
    }
    .grade-box .grade-num {
      font-size: 32px;
      font-weight: 800;
      line-height: 1.1;
    }
    .grade-box .grade-sub {
      font-size: 13px;
      font-weight: 600;
      margin-top: 4px;
    }
    .grade-5 { background: #dcfce7; color: #166534; border-color: #86efac; }
    .grade-4 { background: #e0f2fe; color: #075985; border-color: #7dd3fc; }
    .grade-3 { background: #fef9c3; color: #854d0e; border-color: #fde047; }
    .grade-2 { background: #ffedd5; color: #9a3412; border-color: #fdba74; }
    .grade-1 { background: #fee2e2; color: #991b1b; border-color: #fca5a5; }
    .progress-wrap {
      margin-top: 18px;
    }
    .progress-stats {
      display: flex;
      justify-content: space-between;
      font-size: 14px;
      font-weight: 600;
      margin-bottom: 6px;
    }
    .progress-bar {
      height: 12px;
      background: #e2e8f0;
      border-radius: 999px;
      overflow: hidden;
    }
    .progress-fill {
      height: 100%;
      background: linear-gradient(90deg, #2563eb, #16a34a);
      border-radius: 999px;
    }
    .summary-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
      gap: 12px;
      margin-top: 18px;
    }
    .stat-box {
      padding: 12px 14px;
      border-radius: 10px;
      border: 1px solid var(--border);
      background: #f8fafc;
      font-size: 14px;
    }
    .stat-box strong {
      display: block;
      font-size: 20px;
      margin-top: 2px;
    }
    .stat-ok strong { color: var(--ok); }
    .stat-partial strong { color: var(--partial); }
    .stat-fail strong { color: var(--fail); }
    .toolbar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 10px;
      margin: 22px 0 14px;
    }
    .filter-btns {
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
    }
    .filter-btn {
      border: 1px solid var(--border);
      background: var(--card);
      color: var(--text);
      padding: 7px 14px;
      border-radius: 8px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }
    .filter-btn.active {
      background: var(--accent);
      color: #fff;
      border-color: var(--accent);
    }
    .item-card {
      background: var(--card);
      border: 1px solid var(--border);
      border-left: 5px solid var(--border);
      border-radius: 10px;
      padding: 14px 18px;
      margin-bottom: 12px;
    }
    .item-ok { border-left-color: var(--ok); }
    .item-partial { border-left-color: var(--partial); }
    .item-fail { border-left-color: var(--fail); }
    .item-card.hidden { display: none; }
    .item-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      flex-wrap: wrap;
      margin-bottom: 10px;
    }
    .item-title-wrap {
      display: flex;
      align-items: baseline;
      gap: 8px;
    }
    .item-num {
      font-weight: 700;
      color: var(--muted);
    }
    .item-title {
      margin: 0;
      font-size: 16px;
    }
    .item-badges {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .badge {
      font-size: 12px;
      font-weight: 700;
      padding: 3px 9px;
      border-radius: 999px;
    }
    .badge-ok { background: var(--ok-bg); color: var(--ok); border: 1px solid var(--ok-border); }
    .badge-partial { background: var(--partial-bg); color: var(--partial); border: 1px solid var(--partial-border); }
    .badge-fail { background: var(--fail-bg); color: var(--fail); border: 1px solid var(--fail-border); }
    .score-pill {
      font-size: 13px;
      font-weight: 700;
      color: var(--text);
      background: #f1f5f9;
      padding: 3px 10px;
      border-radius: 999px;
    }
    .check-list {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .check-row {
      display: flex;
      gap: 10px;
      align-items: flex-start;
      padding: 8px 10px;
      border-radius: 8px;
      font-size: 13.5px;
    }
    .check-ok { background: var(--ok-bg); }
    .check-partial { background: var(--partial-bg); }
    .check-fail { background: var(--fail-bg); }
    .check-icon {
      font-weight: 800;
      width: 20px;
      text-align: center;
      flex-shrink: 0;
    }
    .check-ok .check-icon { color: var(--ok); }
    .check-partial .check-icon { color: var(--partial); }
    .check-fail .check-icon { color: var(--fail); }
    .check-body { flex: 1; }
    .check-header {
      display: flex;
      justify-content: space-between;
      gap: 10px;
      font-weight: 600;
    }
    .check-pts {
      flex-shrink: 0;
      white-space: nowrap;
    }
    .check-detail {
      color: #334155;
      margin-top: 2px;
      font-size: 13px;
    }
    .check-preview-text {
      margin: 6px 0 0;
      padding: 8px 10px;
      background: #f8fafc;
      border: 1px solid var(--border);
      border-radius: 6px;
      font-family: Consolas, "Courier New", monospace;
      font-size: 12.5px;
      line-height: 1.45;
      color: #1e293b;
      white-space: pre-wrap;
      word-break: break-word;
    }
    .check-preview-img {
      display: block;
      margin-top: 8px;
      max-width: 360px;
      max-height: 260px;
      border: 1px solid var(--border);
      border-radius: 6px;
      background: #ffffff;
      object-fit: contain;
      cursor: zoom-in;
      transition: transform 0.15s ease, box-shadow 0.15s ease;
    }
    .check-preview-img:hover {
      transform: scale(1.02);
      box-shadow: 0 4px 12px rgba(15, 23, 42, 0.16);
    }
    .teacher-note {
      margin-top: 10px;
      padding: 10px 12px;
      background: #eff6ff;
      border: 1px solid #bfdbfe;
      border-radius: 8px;
      font-size: 13px;
      color: #1e40af;
    }
    .thresholds-card {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 16px 20px;
      margin-top: 24px;
    }
    .thresholds-card h2 {
      margin: 0 0 10px;
      font-size: 16px;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 14px;
    }
    td {
      padding: 6px 10px;
      border-bottom: 1px solid var(--border);
    }
    tr.active-grade {
      background: #eff6ff;
      font-weight: 700;
    }
    .eval-warnings-box {
      background: #fffbeb;
      border: 1px solid #fcd34d;
      color: #92400e;
      border-radius: 12px;
      padding: 14px 18px;
      margin-top: 16px;
      font-size: 13.5px;
    }
    .eval-warnings-title {
      font-weight: 700;
      margin-bottom: 6px;
    }
    .eval-warnings-list {
      margin: 0;
      padding-left: 18px;
    }
    .slide-previews-card {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 16px 20px;
      margin-bottom: 18px;
    }
    .slide-preview-notice {
      background: #eff6ff;
      border: 1px solid #93c5fd;
      color: #1e40af;
      border-radius: 10px;
      padding: 12px 16px;
      margin-bottom: 18px;
      font-size: 13.5px;
    }
    .slide-previews-card h2 {
      margin: 0 0 12px;
      font-size: 16px;
    }
    .slide-previews-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
      gap: 12px;
    }
    .slide-preview-fig {
      margin: 0;
      background: #f8fafc;
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 6px;
      text-align: center;
      break-inside: avoid;
    }
    .slide-preview-fig img {
      display: block;
      width: 100%;
      height: auto;
      border-radius: 4px;
      background: #ffffff;
      cursor: zoom-in;
      transition: transform 0.15s ease, box-shadow 0.15s ease;
    }
    .slide-preview-fig img:hover {
      transform: scale(1.02);
      box-shadow: 0 4px 12px rgba(15, 23, 42, 0.18);
    }
    .slide-preview-fig figcaption {
      margin-top: 6px;
      font-size: 12.5px;
      font-weight: 600;
      color: var(--muted);
    }
    .img-lightbox {
      position: fixed;
      inset: 0;
      z-index: 1200;
      background: rgba(15, 23, 42, 0.85);
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 24px;
      gap: 12px;
    }
    .img-lightbox-head {
      width: min(960px, 94vw);
      display: flex;
      align-items: center;
      justify-content: space-between;
      color: #f8fafc;
      font-weight: 600;
      font-size: 15px;
    }
    .img-lightbox-close {
      background: rgba(255, 255, 255, 0.16);
      color: #ffffff;
      border: 1px solid rgba(255, 255, 255, 0.35);
      border-radius: 8px;
      padding: 6px 12px;
      cursor: pointer;
      font-weight: 600;
    }
    .img-lightbox-close:hover {
      background: rgba(255, 255, 255, 0.28);
    }
    .img-lightbox-img {
      max-width: 92vw;
      max-height: 82vh;
      background: #ffffff;
      border-radius: 8px;
      box-shadow: 0 12px 36px rgba(0, 0, 0, 0.45);
      object-fit: contain;
    }
    .btn-slide-jump {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 3px 8px;
      border-radius: 999px;
      border: 1px solid #bfdbfe;
      background: #eff6ff;
      color: #1d4ed8;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      white-space: nowrap;
    }
    .btn-slide-jump:hover {
      background: #dbeafe;
      border-color: #93c5fd;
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
      body { background: #fff; padding: 0; }
      .toolbar, .img-lightbox, .btn-slide-jump { display: none; }
      .item-card { break-inside: avoid; }
    }
  </style>
</head>
<body>
  <div class="container">
    <section class="hero">
      <div class="hero-top">
        <div>
          <span class="rubric-tag">${escapeHtml(evaluation.rubricTitle)}</span>
          <h1>${escapeHtml(evaluation.studentName)}</h1>
          <div class="meta">
            <span>Fájl: <strong>${escapeHtml(evaluation.filename)}</strong></span>
            <span>${sourceKindLabel}: <strong>${escapeHtml(evaluation.sheetName)}</strong></span>
            <span>Értékelve: ${escapeHtml(dateStr)}</span>
          </div>
        </div>
        <div class="grade-box ${gradeClass(evaluation.grade)}">
          <div class="grade-num">${evaluation.grade}</div>
          <div class="grade-sub">${escapeHtml(gradeLabel(evaluation.grade))}${evaluation.isProvisional ? ' (előzetes)' : ''}</div>
        </div>
      </div>

      <div class="progress-wrap">
        <div class="progress-stats">
          <span>Elért pontszám: ${evaluation.score} / ${evaluation.maxScore} pont</span>
          <span>${evaluation.percent}%</span>
        </div>
        <div class="progress-bar">
          <div class="progress-fill" style="width: ${Math.min(100, Math.max(0, evaluation.percent))}%"></div>
        </div>
      </div>

      <div class="summary-grid">
        <div class="stat-box stat-ok">Teljesen helyes feladatok<strong>${okCount} db</strong></div>
        <div class="stat-box stat-partial">Részben helyes feladatok<strong>${partialCount} db</strong></div>
        <div class="stat-box stat-fail">Hibás / hiányzó feladatok<strong>${failCount} db</strong></div>
      </div>
    </section>

    ${Array.isArray(evaluation.warnings) && evaluation.warnings.length > 0 ? `
    <section class="eval-warnings-box">
      <div class="eval-warnings-title">Tájékoztató figyelmeztetések (a pontszámot nem módosítják):</div>
      <ul class="eval-warnings-list">
        ${evaluation.warnings.map((w) => `<li>${escapeHtml(w)}</li>`).join('')}
      </ul>
    </section>` : ''}

    ${evaluation.slidePreviewNotice ? `
    <section class="slide-preview-notice">${escapeHtml(evaluation.slidePreviewNotice)}</section>` : ''}

    ${Array.isArray(evaluation.slidePreviews) && evaluation.slidePreviews.length > 0 ? `
    <section class="slide-previews-card">
      <h2>Beküldött diák előnézete <span style="font-weight: 400; font-size: 13px; color: var(--muted);">(kattints egy diára a nagyításhoz)</span></h2>
      <div class="slide-previews-grid">
        ${evaluation.slidePreviews
          .filter((sl) => typeof sl.dataUrl === 'string' && /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(sl.dataUrl))
          .map(
            (sl) => `<figure class="slide-preview-fig">
              <img src="${sl.dataUrl}" data-slide-num="${sl.slideNumber}" alt="${sl.slideNumber}. dia előnézete" title="Kattints a nagyításhoz" />
              <figcaption>${sl.slideNumber}. dia</figcaption>
            </figure>`
          )
          .join('')}
      </div>
    </section>` : ''}

    <div class="toolbar">
      <h2 style="margin: 0; font-size: 18px;">Részletes kiértékelés</h2>
      <div class="filter-btns">
        <button class="filter-btn active" onclick="filterItems('all', this)">Összes (${evaluation.items.length})</button>
        <button class="filter-btn" onclick="filterItems('issues', this)">Csak hibák és részpontok (${partialCount + failCount})</button>
      </div>
    </div>

    <section id="items-list">
      ${itemsHtml}
    </section>

    <section class="thresholds-card">
      <h2>Ponthatárok</h2>
      <table>
        <tbody>${thresholdRows}</tbody>
      </table>
    </section>
  </div>

  <script>
    function filterItems(mode, btn) {
      document.querySelectorAll('.filter-btn').forEach(function(b) { b.classList.remove('active'); });
      btn.classList.add('active');
      document.querySelectorAll('.item-card').forEach(function(card) {
        var st = card.getAttribute('data-status');
        if (mode === 'all' || st !== 'ok') {
          card.classList.remove('hidden');
        } else {
          card.classList.add('hidden');
        }
      });
    }

    function openLightbox(src, caption) {
      var overlay = document.createElement('div');
      overlay.className = 'img-lightbox';
      var head = document.createElement('div');
      head.className = 'img-lightbox-head';
      var title = document.createElement('span');
      title.textContent = caption || 'Előnézet';
      var closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'img-lightbox-close';
      closeBtn.textContent = 'Bezárás (Esc)';
      head.appendChild(title);
      head.appendChild(closeBtn);
      var bigImg = document.createElement('img');
      bigImg.className = 'img-lightbox-img';
      bigImg.src = src;
      bigImg.alt = caption || 'Előnézet';
      overlay.appendChild(head);
      overlay.appendChild(bigImg);
      function close() {
        document.removeEventListener('keydown', onKey);
        overlay.remove();
      }
      function onKey(e) {
        if (e.key === 'Escape') close();
      }
      overlay.addEventListener('click', function(e) {
        if (e.target === overlay || e.target === closeBtn) close();
      });
      document.addEventListener('keydown', onKey);
      document.body.appendChild(overlay);
    }

    document.querySelectorAll('.slide-preview-fig img, .check-preview-img').forEach(function(img) {
      img.addEventListener('click', function() {
        openLightbox(img.src, img.alt || 'Előnézet');
      });
    });

    document.querySelectorAll('.btn-slide-jump').forEach(function(btn) {
      btn.addEventListener('click', function() {
        var num = btn.getAttribute('data-slide-num');
        var img = document.querySelector('.slide-preview-fig img[data-slide-num="' + num + '"]');
        if (img) {
          openLightbox(img.src, btn.getAttribute('data-slide-caption') || (num + '. dia'));
        }
      });
    });
  </script>
</body>
</html>`;
}

module.exports = {
  generateStudentHtml,
};
