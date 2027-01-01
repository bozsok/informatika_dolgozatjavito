const state = {
  selectedGradeLevel: 5,
  selectedSchoolYear: '',
  schoolYears: [],
  rubrics: [],
  selectedRubricId: null,
  classes: [],
  selectedClassId: null,
  sessionRecords: {}, // studentId -> { evaluated, locked, evaluation }
  pendingStudent: null, // { id, name, forceOverwrite }
  activeStudentId: null,
  lastSavedSnapshot: null,
  modalSaveState: 'idle', // 'idle' | 'saving' | 'saved' | 'error' | 'conflict'
  modalSaveMessage: '',
  modalConflictData: null,
  modalFilter: 'all',
  activeEtalon: null,
  etalonTab: 'assignment',
};

const els = {
  gradeTabs: document.querySelectorAll('.grade-tab'),
  btnOpenEtalon: document.getElementById('btn-open-etalon'),
  rubricGrid: document.getElementById('rubric-grid'),
  classSelector: document.getElementById('class-selector'),
  statusBar: document.getElementById('status-bar'),
  rosterSection: document.getElementById('roster-section'),
  rosterHeading: document.getElementById('roster-heading'),
  classStats: document.getElementById('class-stats'),
  rosterTbody: document.getElementById('roster-tbody'),
  studentFileInput: document.getElementById('student-file-input'),
  btnExportZip: document.getElementById('btn-export-zip'),
  btnExportSummary: document.getElementById('btn-export-summary'),
  // Detail modal
  modal: document.getElementById('detail-modal'),
  modalStudentName: document.getElementById('modal-student-name'),
  modalSubtitle: document.getElementById('modal-subtitle'),
  modalScoreSummary: document.getElementById('modal-score-summary'),
  modalClose: document.getElementById('modal-close'),
  modalSaveBar: document.getElementById('modal-save-bar'),
  modalBody: document.getElementById('modal-body'),
  modalDownloadHtml: document.getElementById('modal-download-html'),
  // Classes modal
  btnManageClassesInline: document.getElementById('btn-manage-classes-inline'),
  classesModal: document.getElementById('classes-modal'),
  classesModalClose: document.getElementById('classes-modal-close'),
  // Help modal & school year
  schoolYearSelect: document.getElementById('school-year-select'),
  btnHelp: document.getElementById('btn-help'),
  helpModal: document.getElementById('help-modal'),
  helpModalClose: document.getElementById('help-modal-close'),
  // Etalon modal
  etalonModal: document.getElementById('etalon-modal'),
  etalonModalTitle: document.getElementById('etalon-modal-title'),
  etalonModalSub: document.getElementById('etalon-modal-sub'),
  etalonModalClose: document.getElementById('etalon-modal-close'),
  etalonModalBody: document.getElementById('etalon-modal-body'),
  btnEtalonCopy: document.getElementById('btn-etalon-copy'),
  kretaGradeFilter: document.getElementById('kreta-grade-filter'),
  btnKretaUpload: document.getElementById('btn-kreta-upload'),
  kretaFileInput: document.getElementById('kreta-file-input'),
  classFormTitle: document.getElementById('class-form-title'),
  editClassId: document.getElementById('edit-class-id'),
  editClassName: document.getElementById('edit-class-name'),
  editClassStudents: document.getElementById('edit-class-students'),
  btnSaveClass: document.getElementById('btn-save-class'),
  btnResetClassForm: document.getElementById('btn-reset-class-form'),
  manageClassesList: document.getElementById('manage-classes-list'),
  // Custom dialog modal
  dialogModal: document.getElementById('dialog-modal'),
  dialogIcon: document.getElementById('dialog-icon'),
  dialogTitle: document.getElementById('dialog-title'),
  dialogMessage: document.getElementById('dialog-message'),
  dialogCancel: document.getElementById('dialog-cancel'),
  dialogConfirm: document.getElementById('dialog-confirm'),
  // Sheet select modal (X-07)
  sheetSelectModal: document.getElementById('sheet-select-modal'),
  sheetSelectMessage: document.getElementById('sheet-select-message'),
  sheetSelectList: document.getElementById('sheet-select-list'),
  sheetSelectCancel: document.getElementById('sheet-select-cancel'),
  sheetSelectConfirm: document.getElementById('sheet-select-confirm'),
};

function openDialog({ title, message, confirmText = 'Rendben', cancelText = 'Mégse', showCancel = false, tone = 'info' }) {
  return new Promise((resolve) => {
    els.dialogTitle.textContent = title || 'Értesítés';
    els.dialogMessage.textContent = message || '';
    els.dialogConfirm.textContent = confirmText;
    els.dialogCancel.textContent = cancelText;
    els.dialogCancel.classList.toggle('hidden', !showCancel);

    els.dialogIcon.className = `dialog-icon tone-${tone}`;
    els.dialogIcon.textContent = tone === 'danger' ? '✕' : tone === 'warning' ? '!' : 'i';

    els.dialogConfirm.className = 'btn ' + (tone === 'danger' ? 'btn-danger' : tone === 'warning' ? 'btn-primary' : 'btn-primary');

    const cleanup = (result) => {
      els.dialogModal.classList.add('hidden');
      els.dialogConfirm.removeEventListener('click', onConfirm);
      els.dialogCancel.removeEventListener('click', onCancel);
      els.dialogModal.removeEventListener('click', onBackdrop);
      document.removeEventListener('keydown', onKey);
      resolve(result);
    };

    const onConfirm = () => cleanup(true);
    const onCancel = () => cleanup(false);
    const onBackdrop = (e) => {
      if (e.target === els.dialogModal) cleanup(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') cleanup(false);
    };

    els.dialogConfirm.addEventListener('click', onConfirm);
    els.dialogCancel.addEventListener('click', onCancel);
    els.dialogModal.addEventListener('click', onBackdrop);
    document.addEventListener('keydown', onKey);

    els.dialogModal.classList.remove('hidden');
    els.dialogConfirm.focus();
  });
}

function showAlertModal(message, title = 'Figyelmeztetés', tone = 'warning') {
  return openDialog({ title, message, confirmText: 'Rendben', showCancel: false, tone });
}

function showConfirmModal({ title = 'Megerősítés', message, confirmText = 'Igen', cancelText = 'Mégse', tone = 'warning' }) {
  return openDialog({ title, message, confirmText, cancelText, showCancel: true, tone });
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function setStatus(message, isError = false) {
  if (!message) {
    els.statusBar.classList.add('hidden');
    return;
  }
  els.statusBar.textContent = message;
  els.statusBar.classList.toggle('error', isError);
  els.statusBar.classList.remove('hidden');
}

function calcGrade(score, maxScore) {
  if (!Number.isFinite(score) || !Number.isFinite(maxScore) || maxScore <= 0) return { percent: 0, grade: 1 };
  const pct = (score / maxScore) * 100;
  const eps = 1e-9;
  let grade = 1;
  if (pct + eps >= 90) grade = 5;
  else if (pct + eps >= 75) grade = 4;
  else if (pct + eps >= 55) grade = 3;
  else if (pct + eps >= 30) grade = 2;
  return { percent: Math.round(pct * 10) / 10, grade };
}

function recalcEvaluation(ev) {
  let total = 0;
  let max = 0;
  let pendingReviewCount = 0;
  for (const item of ev.items) {
    total += Number(item.score) || 0;
    max += Number(item.max) || 0;
    item.status = item.score >= item.max ? 'ok' : item.score > 0 ? 'partial' : 'fail';
    if (item.needsReview && item.reviewStatus === 'pending') pendingReviewCount += 1;
  }
  const { percent, grade } = calcGrade(total, max);
  ev.score = total;
  ev.maxScore = max;
  ev.percent = percent;
  ev.grade = grade;
  ev.pendingReviewCount = pendingReviewCount;
  ev.isProvisional = pendingReviewCount > 0;
}

function getSelectedClass() {
  return state.classes.find((c) => c.id === state.selectedClassId) || null;
}

function getSelectedRubric() {
  return state.rubrics.find((r) => r.id === state.selectedRubricId) || null;
}

function getVisibleRubrics() {
  return state.rubrics.filter((r) => Number(r.gradeLevel || 8) === Number(state.selectedGradeLevel));
}

function getVisibleClasses() {
  const prefix = `${state.selectedGradeLevel}.`;
  return state.classes.filter((c) => {
    const n = String(c.name || '').trim();
    if (/^\d+\./.test(n)) return n.startsWith(prefix);
    return true;
  });
}

function syncSelectionsForGrade() {
  const visRubrics = getVisibleRubrics();
  if (!visRubrics.some((r) => r.id === state.selectedRubricId)) {
    state.selectedRubricId = visRubrics[0]?.id || null;
  }
  const visClasses = getVisibleClasses();
  if (!visClasses.some((c) => c.id === state.selectedClassId)) {
    state.selectedClassId = visClasses[0]?.id || null;
  }
  const rub = getSelectedRubric();
  if (rub && rub.fileType) {
    els.studentFileInput.setAttribute('accept', `.${rub.fileType}`);
  }
  els.btnOpenEtalon.classList.toggle('hidden', !rub);
}

function renderSchoolYearSelector() {
  if (!els.schoolYearSelect) return;
  els.schoolYearSelect.innerHTML = (state.schoolYears || [])
    .map((sy) => `<option value="${escapeHtml(sy)}" ${sy === state.selectedSchoolYear ? 'selected' : ''}>${escapeHtml(sy)}</option>`)
    .join('');
}

async function init() {
  const [rubRes, clsRes, syRes] = await Promise.all([
    fetch('/api/rubrics').then((r) => r.json()),
    fetch('/api/classes').then((r) => r.json()),
    fetch('/api/school-years').then((r) => r.json()),
  ]);
  state.rubrics = rubRes.rubrics || [];
  state.classes = clsRes.classes || [];
  state.schoolYears = syRes.schoolYears || [];
  state.selectedSchoolYear = syRes.current || state.schoolYears[0] || '';
  syncSelectionsForGrade();

  renderSchoolYearSelector();
  renderGradeTabs();
  renderRubrics();
  renderClassSelector();
  await loadCurrentSession();
}

function renderGradeTabs() {
  els.gradeTabs.forEach((tab) => {
    tab.classList.toggle('active', Number(tab.dataset.grade) === Number(state.selectedGradeLevel));
  });
}

function renderRubrics() {
  els.rubricGrid.innerHTML = '';
  const visRubrics = getVisibleRubrics();
  if (visRubrics.length === 0) {
    els.rubricGrid.innerHTML = `
      <div class="empty-rubric-notice">
        A(z) <strong>${state.selectedGradeLevel}. évfolyam</strong> dolgozatai a következő lépésben kerülnek beépítésre. Az osztálynévsorok már betöltésre kerültek alább.
      </div>
    `;
    return;
  }
  for (const r of visRubrics) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = `rubric-card${r.id === state.selectedRubricId ? ' selected' : ''}`;
    card.innerHTML = `
      <div class="rubric-card-title">${escapeHtml(r.shortTitle)}</div>
      <div class="rubric-card-desc">${escapeHtml(r.description)}</div>
      <div class="rubric-card-meta">${r.itemCount} tétel · ${r.maxScore} pont · .${escapeHtml(r.fileType || 'xlsx')}</div>
    `;
    card.addEventListener('click', async () => {
      state.selectedRubricId = r.id;
      syncSelectionsForGrade();
      renderRubrics();
      await loadCurrentSession();
    });
    els.rubricGrid.appendChild(card);
  }
}

function renderClassSelector() {
  els.classSelector.innerHTML = '';
  const visClasses = getVisibleClasses();
  if (visClasses.length === 0) {
    const syLabel = state.selectedSchoolYear ? `A(z) ${escapeHtml(state.selectedSchoolYear)} tanévhez még ` : '';
    els.classSelector.innerHTML =
      `<p class="manage-desc">${syLabel}nincs felvett ${state.selectedGradeLevel}. évfolyamos osztály. Kattints az „Osztályok szerkesztése / KRÉTA import” gombra!</p>`;
    els.rosterSection.classList.add('hidden');
    return;
  }

  for (const cls of visClasses) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `class-pill${cls.id === state.selectedClassId ? ' selected' : ''}`;
    btn.innerHTML = `
      <span>${escapeHtml(cls.name)}</span>
      <span class="class-pill-count">${cls.students.length} fő</span>
    `;
    btn.addEventListener('click', async () => {
      state.selectedClassId = cls.id;
      renderClassSelector();
      await loadCurrentSession();
    });
    els.classSelector.appendChild(btn);
  }
}

let sessionLoadSeq = 0;

async function loadCurrentSession() {
  const cls = getSelectedClass();
  const rub = getSelectedRubric();
  if (!cls || !rub) {
    els.rosterSection.classList.add('hidden');
    return;
  }

  const reqSeq = ++sessionLoadSeq;
  const targetClassId = cls.id;
  const targetRubricId = rub.id;
  const targetSchoolYear = state.selectedSchoolYear;
  const syQuery = targetSchoolYear ? `?schoolYear=${encodeURIComponent(targetSchoolYear)}` : '';

  try {
    const res = await fetch(`/api/sessions/${encodeURIComponent(targetClassId)}/${encodeURIComponent(targetRubricId)}${syQuery}`);
    const data = await res.json();
    if (
      reqSeq !== sessionLoadSeq ||
      state.selectedClassId !== targetClassId ||
      state.selectedRubricId !== targetRubricId ||
      state.selectedSchoolYear !== targetSchoolYear
    ) {
      return;
    }
    if (!res.ok) {
      setStatus(data.error || 'Nem sikerült betölteni a munkamenetet.', true);
      return;
    }
    state.sessionRecords = (data.session && data.session.records) || {};
    renderRoster();
  } catch (err) {
    if (reqSeq === sessionLoadSeq) {
      setStatus(`Nem sikerült betölteni a munkamenetet: ${err.message}`, true);
    }
  }
}

function renderRoster() {
  const cls = getSelectedClass();
  const rub = getSelectedRubric();
  if (!cls || !rub) {
    els.rosterSection.classList.add('hidden');
    return;
  }

  els.rosterSection.classList.remove('hidden');
  const sySuffix = state.selectedSchoolYear ? ` (${state.selectedSchoolYear})` : '';
  els.rosterHeading.textContent = `${cls.name} osztály – ${rub.shortTitle}${sySuffix}`;

  const students = cls.students || [];
  const evaluatedList = students
    .map((s) => state.sessionRecords[s.id]?.evaluation)
    .filter(Boolean);

  const doneCount = evaluatedList.length;
  const provisionalCount = evaluatedList.filter((e) => e.isProvisional).length;
  const remainingCount = students.length - doneCount;
  const avgGrade = doneCount
    ? (evaluatedList.reduce((sum, e) => sum + e.grade, 0) / doneCount).toFixed(2)
    : '–';
  const avgPct = doneCount
    ? (evaluatedList.reduce((sum, e) => sum + e.percent, 0) / doneCount).toFixed(1) + '%'
    : '–';

  els.classStats.innerHTML = `
    <div class="stat-card"><div class="stat-label">Kiértékelve</div><div class="stat-value">${doneCount} / ${students.length} fő${provisionalCount > 0 ? ` <span class="stat-sub-provisional">(${provisionalCount} előzetes)</span>` : ''}</div></div>
    <div class="stat-card"><div class="stat-label">Hátralévő</div><div class="stat-value">${remainingCount} fő</div></div>
    <div class="stat-card"><div class="stat-label">Osztályátlag${provisionalCount > 0 ? ' (előzetes)' : ''}</div><div class="stat-value">${avgGrade}</div></div>
    <div class="stat-card"><div class="stat-label">Átlagos eredmény</div><div class="stat-value">${avgPct}</div></div>
  `;

  els.rosterTbody.innerHTML = '';
  students.forEach((stu, idx) => {
    const rec = state.sessionRecords[stu.id];
    const ev = rec && rec.evaluation ? rec.evaluation : null;
    const isLocked = Boolean(rec && rec.locked && ev);

    const tr = document.createElement('tr');
    tr.className = isLocked ? 'row-done' : 'row-pending';

    if (!isLocked) {
      tr.innerHTML = `
        <td class="col-idx">${idx + 1}.</td>
        <td>
          <button type="button" class="student-name-btn" data-stu-id="${escapeHtml(stu.id)}" data-stu-name="${escapeHtml(stu.name)}" title="Kattints a tanuló dolgozatfájljának betallózásához">
            ${escapeHtml(stu.name)}
          </button>
        </td>
        <td><span class="status-badge status-badge-pending">Várakozik</span></td>
        <td>–</td>
        <td>–</td>
        <td>–</td>
        <td>
          <div class="row-actions">
            <button type="button" class="btn btn-primary btn-sm btn-pick-student" data-stu-id="${escapeHtml(stu.id)}" data-stu-name="${escapeHtml(stu.name)}">Fájl betallózása</button>
          </div>
        </td>
      `;
    } else {
      const isProv = Boolean(ev.isProvisional);
      const statusBadgeHtml = isProv
        ? `<span class="status-badge status-badge-provisional" title="${ev.pendingReviewCount || 0} tartalmi tétel még tanári ellenőrzésre vár">Előzetes (${ev.pendingReviewCount || 0} vár)</span>`
        : '<span class="status-badge status-badge-done">Kiértékelve</span>';
      tr.innerHTML = `
        <td class="col-idx">${idx + 1}.</td>
        <td>
          <span class="student-name-locked" title="Már kiértékelve (inaktív). Az újbóli beolvasáshoz használd az Újraolvasás gombot.">
            ✓ ${escapeHtml(stu.name)}
          </span>
        </td>
        <td>${statusBadgeHtml}</td>
        <td><strong>${ev.score}</strong> / ${ev.maxScore} p</td>
        <td>${ev.percent}%</td>
        <td><span class="grade-pill grade-${ev.grade}">${ev.grade}</span>${isProv ? '<span class="provisional-tag">előzetes</span>' : ''}</td>
        <td>
          <div class="row-actions">
            <button type="button" class="btn btn-secondary btn-sm btn-detail" data-stu-id="${escapeHtml(stu.id)}">Részletek / Módosítás</button>
            <button type="button" class="btn btn-primary btn-sm btn-html" data-stu-id="${escapeHtml(stu.id)}">HTML</button>
            <button type="button" class="btn btn-warning btn-sm btn-reupload" data-stu-id="${escapeHtml(stu.id)}" data-stu-name="${escapeHtml(stu.name)}" title="Felülbírálás: új dolgozatfájl beolvasása">Újraolvasás</button>
            <button type="button" class="btn btn-danger-ghost btn-sm btn-delete-eval" data-stu-id="${escapeHtml(stu.id)}" data-stu-name="${escapeHtml(stu.name)}" title="Értékelés törlése">✕</button>
          </div>
        </td>
      `;
    }

    els.rosterTbody.appendChild(tr);
  });

  // Eseménykezelők a táblázat soraihoz
  els.rosterTbody.querySelectorAll('.student-name-btn, .btn-pick-student').forEach((btn) => {
    btn.addEventListener('click', () => {
      triggerStudentFilePicker(btn.dataset.stuId, btn.dataset.stuName, false);
    });
  });

  els.rosterTbody.querySelectorAll('.btn-reupload').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const name = btn.dataset.stuName;
      const ok = await showConfirmModal({
        title: 'Értékelés felülbírálása',
        message: `Biztosan felülbírálod ${name} eddigi értékelését és új fájlt olvasol be hozzá?`,
        confirmText: 'Igen, új fájl beolvasása',
        tone: 'warning',
      });
      if (ok) {
        triggerStudentFilePicker(btn.dataset.stuId, name, true);
      }
    });
  });

  els.rosterTbody.querySelectorAll('.btn-detail').forEach((btn) => {
    btn.addEventListener('click', () => openDetailModal(btn.dataset.stuId));
  });

  els.rosterTbody.querySelectorAll('.btn-html').forEach((btn) => {
    btn.addEventListener('click', () => {
      const ev = state.sessionRecords[btn.dataset.stuId]?.evaluation;
      if (ev) downloadStudentHtml(ev);
    });
  });

  els.rosterTbody.querySelectorAll('.btn-delete-eval').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const targetClassId = state.selectedClassId;
      const targetRubricId = state.selectedRubricId;
      const targetSchoolYear = state.selectedSchoolYear;
      const targetStudentId = btn.dataset.stuId;
      const name = btn.dataset.stuName;
      if (!targetClassId || !targetRubricId || !targetStudentId) return;
      const ok = await showConfirmModal({
        title: 'Értékelés törlése',
        message: `Biztosan törlöd ${name} értékelését, hogy újra várakozó állapotba kerüljön?`,
        confirmText: 'Törlés',
        tone: 'danger',
      });
      if (!ok) {
        return;
      }
      const syQuery = targetSchoolYear ? `?schoolYear=${encodeURIComponent(targetSchoolYear)}` : '';
      const res = await fetch(
        `/api/sessions/${encodeURIComponent(targetClassId)}/${encodeURIComponent(targetRubricId)}/student/${encodeURIComponent(targetStudentId)}${syQuery}`,
        { method: 'DELETE' }
      );
      const data = await res.json();
      if (res.ok) {
        if (
          state.selectedClassId === targetClassId &&
          state.selectedRubricId === targetRubricId &&
          state.selectedSchoolYear === targetSchoolYear
        ) {
          state.sessionRecords = data.session.records || {};
          renderRoster();
        }
        setStatus(`${name} értékelése törölve.`);
      } else {
        setStatus(data.error || 'Nem sikerült törölni.', true);
      }
    });
  });
}

function triggerStudentFilePicker(studentId, studentName, forceOverwrite) {
  state.pendingStudent = {
    id: studentId,
    name: studentName,
    forceOverwrite,
    classId: state.selectedClassId,
    rubricId: state.selectedRubricId,
    schoolYear: state.selectedSchoolYear,
  };
  els.studentFileInput.value = '';
  els.studentFileInput.click();
}

function openSheetSelectDialog({ studentName, filename, expectedSheetName, sheets }) {
  return new Promise((resolve) => {
    els.sheetSelectMessage.textContent =
      `${studentName} (${filename}) munkafüzetében több munkalap található, és egyik neve sem egyezik az előírt „${expectedSheetName || ''}” névvel. Válaszd ki az értékelendő munkalapot:`;
    els.sheetSelectList.innerHTML = '';

    (sheets || []).forEach((name, idx) => {
      const label = document.createElement('label');
      label.className = 'sheet-select-option';
      label.innerHTML = `<input type="radio" name="chosen-sheet" value="${escapeHtml(name)}" ${idx === 0 ? 'checked' : ''} /> <span>${escapeHtml(name)}</span>`;
      els.sheetSelectList.appendChild(label);
    });

    const cleanup = (result) => {
      els.sheetSelectModal.classList.add('hidden');
      els.sheetSelectConfirm.removeEventListener('click', onConfirm);
      els.sheetSelectCancel.removeEventListener('click', onCancel);
      els.sheetSelectModal.removeEventListener('click', onBackdrop);
      document.removeEventListener('keydown', onKey);
      resolve(result);
    };
    const onConfirm = () => {
      const checked = els.sheetSelectList.querySelector('input[name="chosen-sheet"]:checked');
      cleanup(checked ? checked.value : null);
    };
    const onCancel = () => cleanup(null);
    const onBackdrop = (e) => { if (e.target === els.sheetSelectModal) cleanup(null); };
    const onKey = (e) => {
      if (e.key === 'Escape') cleanup(null);
      else if (e.key === 'Enter') onConfirm();
    };

    els.sheetSelectConfirm.addEventListener('click', onConfirm);
    els.sheetSelectCancel.addEventListener('click', onCancel);
    els.sheetSelectModal.addEventListener('click', onBackdrop);
    document.addEventListener('keydown', onKey);
    els.sheetSelectModal.classList.remove('hidden');
  });
}

async function uploadStudentFile({ id, name, forceOverwrite, classId, rubricId, schoolYear, file, sheetName }) {
  setStatus(`${name} dolgozatának kiértékelése (${file.name})…`);
  const formData = new FormData();
  formData.append('file', file, file.name);
  formData.append('studentId', id);
  formData.append('studentName', name);
  formData.append('forceOverwrite', forceOverwrite ? 'true' : 'false');
  if (schoolYear) formData.append('schoolYear', schoolYear);
  if (sheetName) formData.append('sheetName', sheetName);

  try {
    const res = await fetch(
      `/api/sessions/${encodeURIComponent(classId)}/${encodeURIComponent(rubricId)}/evaluate-student`,
      { method: 'POST', body: formData }
    );
    const data = await res.json();
    if (res.status === 422 && data.code === 'SHEET_SELECTION_REQUIRED' && Array.isArray(data.sheets)) {
      const chosen = await openSheetSelectDialog({
        studentName: name,
        filename: file.name,
        expectedSheetName: data.expectedSheetName,
        sheets: data.sheets,
      });
      if (!chosen) {
        setStatus(`${name}: a kiértékelés megszakítva (nem választottál munkalapot).`);
        return;
      }
      await uploadStudentFile({ id, name, forceOverwrite, classId, rubricId, schoolYear, file, sheetName: chosen });
      return;
    }
    if (!res.ok) {
      setStatus(data.error || 'Nem sikerült kiértékelni a fájlt.', true);
      return;
    }

    if (
      state.selectedClassId === classId &&
      state.selectedRubricId === rubricId &&
      state.selectedSchoolYear === schoolYear
    ) {
      state.sessionRecords = data.session.records || {};
      renderRoster();
    }
    setStatus(
      `${name} kiértékelve: ${data.evaluation.score}/${data.evaluation.maxScore} pont (${data.evaluation.percent}%, jegy: ${data.evaluation.grade}).`
    );
  } catch (err) {
    setStatus(`Hálózati hiba: ${err.message}`, true);
  }
}

els.studentFileInput.addEventListener('change', async (e) => {
  const file = e.target.files && e.target.files[0];
  if (!file || !state.pendingStudent) return;

  const { id, name, forceOverwrite, classId, rubricId, schoolYear } = state.pendingStudent;
  state.pendingStudent = null;
  if (!classId || !rubricId) return;

  await uploadStudentFile({ id, name, forceOverwrite, classId, rubricId, schoolYear, file });
});

function renderModalSaveBar() {
  if (!els.modalSaveBar) return;
  const st = state.modalSaveState;
  if (st === 'idle') {
    els.modalSaveBar.className = 'modal-save-bar hidden';
    els.modalSaveBar.innerHTML = '';
    return;
  }
  if (st === 'saving') {
    els.modalSaveBar.className = 'modal-save-bar is-saving';
    els.modalSaveBar.innerHTML = '<span>Mentés folyamatban…</span>';
    return;
  }
  if (st === 'saved') {
    els.modalSaveBar.className = 'modal-save-bar is-saved';
    els.modalSaveBar.innerHTML = '<span>Módosítás elmentve.</span>';
    return;
  }
  els.modalSaveBar.className = 'modal-save-bar is-error';
  const msg = escapeHtml(state.modalSaveMessage || 'Nem sikerült menteni a módosítást.');
  const retryBtn = st === 'error'
    ? '<button type="button" id="btn-retry-save" class="btn btn-primary btn-sm">Újrapróbálás</button>'
    : '';
  const revertLabel = st === 'conflict' ? 'Szerver friss állapotának betöltése' : 'Utolsó mentett visszaállítása';
  els.modalSaveBar.innerHTML = `
    <span>${msg}</span>
    <div class="modal-save-actions">
      ${retryBtn}
      <button type="button" id="btn-revert-save" class="btn btn-secondary btn-sm">${revertLabel}</button>
    </div>
  `;
  const btnRetry = document.getElementById('btn-retry-save');
  if (btnRetry) {
    btnRetry.addEventListener('click', () => persistActiveStudentEvaluation());
  }
  const btnRevert = document.getElementById('btn-revert-save');
  if (btnRevert) {
    btnRevert.addEventListener('click', () => {
      const stuId = state.activeStudentId;
      if (!stuId || !state.sessionRecords[stuId]) return;
      if (state.modalSaveState === 'conflict' && state.modalConflictData && state.modalConflictData.serverEvaluation) {
        state.sessionRecords[stuId].evaluation = JSON.parse(JSON.stringify(state.modalConflictData.serverEvaluation));
        state.sessionRecords[stuId].revision = state.modalConflictData.serverRevision;
        state.lastSavedSnapshot = JSON.parse(JSON.stringify(state.sessionRecords[stuId]));
      } else if (state.lastSavedSnapshot) {
        state.sessionRecords[stuId] = JSON.parse(JSON.stringify(state.lastSavedSnapshot));
      }
      state.modalSaveState = 'idle';
      state.modalSaveMessage = '';
      state.modalConflictData = null;
      renderModalSaveBar();
      renderModalContent();
      renderRoster();
    });
  }
}

let slidePreviewPollTimer = null;

function stopSlidePreviewPolling() {
  if (slidePreviewPollTimer) {
    clearTimeout(slidePreviewPollTimer);
    slidePreviewPollTimer = null;
  }
}

async function fetchPendingSlidePreviewOnce(classId, rubricId, schoolYear, studentId) {
  if (
    els.modal.classList.contains('hidden') ||
    state.activeStudentId !== studentId ||
    state.selectedClassId !== classId ||
    state.selectedRubricId !== rubricId ||
    state.selectedSchoolYear !== schoolYear
  ) {
    return true;
  }
  try {
    const syParam = schoolYear ? `?schoolYear=${encodeURIComponent(schoolYear)}` : '';
    const res = await fetch(`/api/sessions/${encodeURIComponent(classId)}/${encodeURIComponent(rubricId)}${syParam}`);
    const data = await res.json().catch(() => ({}));
    if (
      els.modal.classList.contains('hidden') ||
      state.activeStudentId !== studentId ||
      state.selectedClassId !== classId ||
      state.selectedRubricId !== rubricId ||
      state.selectedSchoolYear !== schoolYear
    ) {
      return true;
    }
    const remoteEv = data?.session?.records?.[studentId]?.evaluation;
    const localRec = state.sessionRecords[studentId];
    if (remoteEv && localRec && localRec.evaluation && remoteEv.evaluatedAt === localRec.evaluation.evaluatedAt) {
      if (!remoteEv.slidePreviewPending) {
        localRec.evaluation.slidePreviews = Array.isArray(remoteEv.slidePreviews) ? remoteEv.slidePreviews : [];
        localRec.evaluation.slidePreviewNotice = remoteEv.slidePreviewNotice || '';
        localRec.evaluation.slidePreviewPending = false;
        renderModalContent();
        return true;
      }
    }
  } catch {
    // hálózati hiba esetén következő körben újra próbáljuk
  }
  return false;
}

function scheduleSlidePreviewPoll(classId, rubricId, schoolYear, studentId, remainingTries = 45) {
  stopSlidePreviewPolling();
  if (remainingTries <= 0) return;
  slidePreviewPollTimer = setTimeout(async () => {
    slidePreviewPollTimer = null;
    const done = await fetchPendingSlidePreviewOnce(classId, rubricId, schoolYear, studentId);
    if (!done) {
      scheduleSlidePreviewPoll(classId, rubricId, schoolYear, studentId, remainingTries - 1);
    }
  }, 2000);
}

// --- Részletes nézet + kézi felülbírálás ---
function openDetailModal(studentId) {
  stopSlidePreviewPolling();
  state.activeStudentId = studentId;
  state.modalFilter = 'all';
  modalSaveQueued = false;
  const rec = state.sessionRecords[studentId];
  state.lastSavedSnapshot = rec ? JSON.parse(JSON.stringify(rec)) : null;
  state.modalSaveState = 'idle';
  state.modalSaveMessage = '';
  state.modalConflictData = null;
  renderModalSaveBar();
  els.modal.querySelectorAll('.filter-chip').forEach((c) => {
    c.classList.toggle('active', c.dataset.filter === 'all');
  });
  renderModalContent();
  els.modal.classList.remove('hidden');
  els.modalBody.scrollTop = 0;
  if (rec?.evaluation?.slidePreviewPending && state.selectedClassId && state.selectedRubricId) {
    scheduleSlidePreviewPoll(state.selectedClassId, state.selectedRubricId, state.selectedSchoolYear, studentId);
  }
}

let modalSaveInFlight = false;
let modalSaveQueued = false;

async function persistActiveStudentEvaluation() {
  if (modalSaveInFlight) {
    modalSaveQueued = true;
    return;
  }

  const cls = getSelectedClass();
  const rub = getSelectedRubric();
  const stuId = state.activeStudentId;
  const rec = state.sessionRecords[stuId];
  const ev = rec?.evaluation;
  if (!cls || !rub || !stuId || !ev) return;

  const targetClassId = cls.id;
  const targetRubricId = rub.id;
  const targetSchoolYear = state.selectedSchoolYear;
  const expectedRevision = Number.isInteger(rec.revision) ? rec.revision : 0;

  modalSaveInFlight = true;
  modalSaveQueued = false;
  state.modalSaveState = 'saving';
  state.modalSaveMessage = '';
  state.modalConflictData = null;
  renderModalSaveBar();

  const isStillSameContext = () =>
    state.selectedClassId === targetClassId &&
    state.selectedRubricId === targetRubricId &&
    state.selectedSchoolYear === targetSchoolYear &&
    state.activeStudentId === stuId &&
    !els.modal.classList.contains('hidden');

  try {
    const res = await fetch(
      `/api/sessions/${encodeURIComponent(targetClassId)}/${encodeURIComponent(targetRubricId)}/student/${encodeURIComponent(stuId)}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ evaluation: ev, expectedRevision, schoolYear: targetSchoolYear }),
      }
    );
    const data = await res.json().catch(() => ({}));
    if (!isStillSameContext()) return;
    if (!res.ok) {
      if (res.status === 409 && data.code === 'REVISION_CONFLICT') {
        state.modalSaveState = 'conflict';
        state.modalSaveMessage = data.error || 'Ütközés: ezt az értékelést egy másik fülön közben módosították.';
        state.modalConflictData = { serverRevision: data.serverRevision, serverEvaluation: data.serverEvaluation };
      } else {
        state.modalSaveState = 'error';
        state.modalSaveMessage = data.error || 'Nem sikerült menteni a kézi módosítást! A módosítás piszkozatként megmaradt.';
      }
      renderModalSaveBar();
      setStatus(state.modalSaveMessage, true);
      return;
    }
    if (data.evaluation && state.sessionRecords[stuId]) {
      if (Number.isInteger(data.revision)) {
        state.sessionRecords[stuId].revision = data.revision;
      }
      if (!modalSaveQueued) {
        state.sessionRecords[stuId].evaluation = data.evaluation;
        state.lastSavedSnapshot = JSON.parse(JSON.stringify(state.sessionRecords[stuId]));
        renderRoster();
      }
    }
    if (!modalSaveQueued) {
      state.modalSaveState = 'saved';
      state.modalSaveMessage = '';
      renderModalSaveBar();
    }
  } catch (err) {
    if (!isStillSameContext()) return;
    state.modalSaveState = 'error';
    state.modalSaveMessage = `Mentési hiba (${err.message}). A módosítás piszkozatként megmaradt.`;
    renderModalSaveBar();
    setStatus(state.modalSaveMessage, true);
  } finally {
    modalSaveInFlight = false;
    if (modalSaveQueued && !els.modal.classList.contains('hidden') && state.activeStudentId) {
      modalSaveQueued = false;
      persistActiveStudentEvaluation();
    }
  }
}

function renderModalScoreSummary(ev) {
  const provHtml = ev.isProvisional
    ? `<span class="status-badge status-badge-provisional">Előzetes (${ev.pendingReviewCount || 0} vár)</span>`
    : '';
  els.modalScoreSummary.innerHTML = `
    ${provHtml}
    <span>${ev.score} / ${ev.maxScore} p (${ev.percent}%)</span>
    <span class="grade-pill grade-${ev.grade}">${ev.grade}</span>
  `;
}

function getSourceKindLabel(ev) {
  const fn = String(ev?.filename || '').toLowerCase();
  if (fn.endsWith('.pptx')) return 'Bemutató';
  if (fn.endsWith('.zip')) return 'Leadás';
  if (fn.endsWith('.docx') || fn.endsWith('.txt')) return 'Dokumentum';
  return 'Munkalap';
}

function renderModalContent() {
  const ev = state.sessionRecords[state.activeStudentId]?.evaluation;
  if (!ev) return;

  els.modalStudentName.textContent = ev.studentName;
  els.modalSubtitle.textContent = `${ev.rubricTitle} · Fájl: ${ev.filename} · ${getSourceKindLabel(ev)}: ${ev.sheetName}`;
  renderModalScoreSummary(ev);

  els.modalBody.innerHTML = '';
  if (ev.slidePreviewNotice) {
    const noticeBox = document.createElement('div');
    noticeBox.className = 'slide-preview-notice';
    const textSpan = document.createElement('span');
    textSpan.textContent = ev.slidePreviewNotice;
    noticeBox.appendChild(textSpan);
    if (ev.slidePreviewPending && state.selectedClassId && state.selectedRubricId) {
      const refreshBtn = document.createElement('button');
      refreshBtn.type = 'button';
      refreshBtn.className = 'btn btn-secondary btn-sm btn-refresh-slide-preview';
      refreshBtn.style.marginLeft = '10px';
      refreshBtn.textContent = 'Előnézet frissítése';
      refreshBtn.addEventListener('click', async () => {
        refreshBtn.disabled = true;
        const done = await fetchPendingSlidePreviewOnce(
          state.selectedClassId,
          state.selectedRubricId,
          state.selectedSchoolYear,
          state.activeStudentId
        );
        if (!done) {
          refreshBtn.disabled = false;
          scheduleSlidePreviewPoll(
            state.selectedClassId,
            state.selectedRubricId,
            state.selectedSchoolYear,
            state.activeStudentId
          );
        }
      });
      noticeBox.appendChild(refreshBtn);
    }
    els.modalBody.appendChild(noticeBox);
  }
  if (Array.isArray(ev.slidePreviews) && ev.slidePreviews.length > 0) {
    const galleryBox = document.createElement('div');
    galleryBox.className = 'slide-previews-box';
    galleryBox.innerHTML = `
      <div class="slide-previews-title">Diák előnézete (kattints egy diára a nagyításhoz):</div>
      <div class="slide-previews-grid">
        ${ev.slidePreviews
          .map(
            (sl) => `<figure class="slide-preview-card">
              <img class="slide-preview-img" src="${sl.dataUrl}" alt="${sl.slideNumber}. dia előnézete" data-slide-num="${sl.slideNumber}" title="Kattints a nagyításhoz" />
              <figcaption>${sl.slideNumber}. dia</figcaption>
            </figure>`
          )
          .join('')}
      </div>
    `;
    galleryBox.querySelectorAll('.slide-preview-img').forEach((imgEl) => {
      imgEl.addEventListener('click', () => {
        openImageLightbox(imgEl.src, `${ev.studentName} – ${imgEl.dataset.slideNum}. dia`);
      });
    });
    els.modalBody.appendChild(galleryBox);
  }
  if (Array.isArray(ev.warnings) && ev.warnings.length > 0) {
    const warnBox = document.createElement('div');
    warnBox.className = 'eval-warnings-box';
    warnBox.innerHTML = `
      <div class="eval-warnings-title">Tájékoztató figyelmeztetések (a pontszámot nem módosítják):</div>
      <ul class="eval-warnings-list">
        ${ev.warnings.map((w) => `<li>${escapeHtml(w)}</li>`).join('')}
      </ul>
    `;
    els.modalBody.appendChild(warnBox);
  }
  ev.items.forEach((item, itemIdx) => {
    const isPendingReview = Boolean(item.needsReview && item.reviewStatus === 'pending');
    const baseStatus = item.score >= item.max ? 'ok' : item.score > 0 ? 'partial' : 'fail';
    const cardStatus = isPendingReview ? 'pending' : baseStatus;
    if (state.modalFilter === 'issues' && cardStatus === 'ok') return;

    const card = document.createElement('div');
    card.className = `detail-card status-${cardStatus}`;

    const checksHtml = (item.checks || [])
      .map((ch) => {
        const chBase = ch.score >= ch.max ? 'ok' : ch.score > 0 ? 'partial' : 'fail';
        const chStatus = isPendingReview ? 'pending' : chBase;
        const previewTextHtml = ch.previewText
          ? `<pre class="check-preview-text">${escapeHtml(ch.previewText)}</pre>`
          : '';
        const previewImgHtml = ch.previewImageDataUrl
          ? `<img class="check-preview-img" src="${ch.previewImageDataUrl}" alt="${escapeHtml(ch.label)} előnézet" title="Kattints a nagyításhoz" />`
          : '';
        const previewNoteHtml = ch.previewNote
          ? `<div class="check-preview-note">${escapeHtml(ch.previewNote)}</div>`
          : '';
        return `<li class="check-item ${chStatus}">
          <div>
            <div><strong>${escapeHtml(ch.label)}</strong></div>
            <div class="check-item-detail">${escapeHtml(ch.detail)}</div>
            ${previewTextHtml}
            ${previewImgHtml}
            ${previewNoteHtml}
          </div>
          <div class="check-item-score"><strong>${ch.score}/${ch.max} p</strong></div>
        </li>`;
      })
      .join('');

    const reviewBarHtml = item.needsReview
      ? `<div class="review-decision-bar" data-review-status="${escapeHtml(item.reviewStatus || 'pending')}">
          <span class="review-decision-label">${
            item.reviewStatus === 'approved'
              ? '✓ Tanár által elfogadva'
              : item.reviewStatus === 'rejected'
                ? '✕ Tanár által elutasítva'
                : '⏳ Tanári tartalmi ellenőrzésre vár (előzetes pont)'
          }</span>
          <div class="review-decision-btns">
            <button type="button" class="btn-review-approve${item.reviewStatus === 'approved' ? ' is-active' : ''}">Elfogadom (${item.max} p)</button>
            <button type="button" class="btn-review-reject${item.reviewStatus === 'rejected' ? ' is-active' : ''}">Elutasítom (0 p)</button>
          </div>
        </div>`
      : '';

    const slideNum =
      Number.isInteger(item.slideNumber)
        ? item.slideNumber
        : (() => {
            const m = String(item.title || '').match(/^(\d+)\.\s*dia\b/i);
            return m ? parseInt(m[1], 10) : null;
          })();
    const matchedSlide =
      slideNum && Array.isArray(ev.slidePreviews)
        ? ev.slidePreviews.find((sl) => Number(sl.slideNumber) === slideNum)
        : null;
    const slideJumpBtnHtml = matchedSlide
      ? `<button type="button" class="btn-slide-jump" title="${slideNum}. dia megtekintése nagyban">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><polyline points="21 15 16 10 5 21"></polyline></svg>
          <span>${slideNum}. dia</span>
        </button>`
      : '';

    card.innerHTML = `
      <div class="detail-card-head">
        <div class="detail-title">${item.id}. ${escapeHtml(item.title)}</div>
        <div class="override-controls">
          ${slideJumpBtnHtml}
          <label>Pont:</label>
          <input type="number" class="score-input" min="0" max="${item.max}" step="1" value="${item.score}" />
          <span>/ ${item.max} p</span>
        </div>
      </div>
      <ul class="check-items">${checksHtml}</ul>
      ${reviewBarHtml}
      <input type="text" class="note-input" placeholder="Opcionális tanári megjegyzés a diáknak…" value="${escapeHtml(item.overrideNote || '')}" />
    `;

    const applyScoreAndReview = async (newVal, explicitReviewStatus = null) => {
      const currentEv = state.sessionRecords[state.activeStudentId]?.evaluation;
      if (!currentEv || !currentEv.items[itemIdx]) return;
      const currentItem = currentEv.items[itemIdx];
      let val = parseInt(newVal, 10);
      if (Number.isNaN(val) || val < 0) val = 0;
      if (val > currentItem.max) val = currentItem.max;
      const scoreInputEl = card.querySelector('.score-input');
      if (scoreInputEl) scoreInputEl.value = val;
      currentItem.score = val;
      if (currentItem.needsReview) {
        currentItem.reviewStatus = explicitReviewStatus || (val > 0 ? 'approved' : 'rejected');
      }
      recalcEvaluation(currentEv);
      const newBaseStatus = currentItem.score >= currentItem.max ? 'ok' : currentItem.score > 0 ? 'partial' : 'fail';
      const newCardStatus = currentItem.needsReview && currentItem.reviewStatus === 'pending' ? 'pending' : newBaseStatus;
      card.className = `detail-card status-${newCardStatus}`;
      if (Array.isArray(currentItem.checks) && currentItem.checks.length === 1) {
        currentItem.checks[0].score = val;
        currentItem.checks[0].status = newBaseStatus;
        if (currentItem.needsReview) currentItem.checks[0].reviewStatus = currentItem.reviewStatus;
        const li = card.querySelector('.check-item');
        if (li) {
          li.className = `check-item ${newCardStatus}`;
          const scoreEl = li.querySelector('.check-item-score strong');
          if (scoreEl) scoreEl.textContent = `${val}/${currentItem.checks[0].max} p`;
        }
      }
      const revBar = card.querySelector('.review-decision-bar');
      if (revBar && currentItem.needsReview) {
        revBar.dataset.reviewStatus = currentItem.reviewStatus;
        const lbl = revBar.querySelector('.review-decision-label');
        if (lbl) {
          lbl.textContent =
            currentItem.reviewStatus === 'approved'
              ? '✓ Tanár által elfogadva'
              : currentItem.reviewStatus === 'rejected'
                ? '✕ Tanár által elutasítva'
                : '⏳ Tanári tartalmi ellenőrzésre vár (előzetes pont)';
        }
        const btnApp = revBar.querySelector('.btn-review-approve');
        const btnRej = revBar.querySelector('.btn-review-reject');
        if (btnApp) btnApp.classList.toggle('is-active', currentItem.reviewStatus === 'approved');
        if (btnRej) btnRej.classList.toggle('is-active', currentItem.reviewStatus === 'rejected');
      }
      renderModalScoreSummary(currentEv);
      renderRoster();
      await persistActiveStudentEvaluation();
    };

    const slideJumpBtn = card.querySelector('.btn-slide-jump');
    if (slideJumpBtn && matchedSlide) {
      slideJumpBtn.addEventListener('click', () => {
        openImageLightbox(matchedSlide.dataUrl, `${slideNum}. dia – ${item.id}. ${item.title}`);
      });
    }

    const btnApprove = card.querySelector('.btn-review-approve');
    if (btnApprove) {
      btnApprove.addEventListener('click', () => applyScoreAndReview(item.max, 'approved'));
    }
    const btnReject = card.querySelector('.btn-review-reject');
    if (btnReject) {
      btnReject.addEventListener('click', () => applyScoreAndReview(0, 'rejected'));
    }

    card.querySelector('.score-input').addEventListener('change', async (e) => {
      await applyScoreAndReview(e.target.value);
    });

    card.querySelector('.note-input').addEventListener('change', async (e) => {
      const currentEv = state.sessionRecords[state.activeStudentId]?.evaluation;
      if (!currentEv || !currentEv.items[itemIdx]) return;
      currentEv.items[itemIdx].overrideNote = e.target.value;
      await persistActiveStudentEvaluation();
    });

    card.querySelectorAll('.check-preview-img').forEach((imgEl) => {
      imgEl.addEventListener('click', () => openImageLightbox(imgEl.src, `${item.id}. ${item.title}`));
    });

    els.modalBody.appendChild(card);
  });
}

function openImageLightbox(src, caption) {
  const overlay = document.createElement('div');
  overlay.className = 'img-lightbox';
  overlay.innerHTML = `
    <div class="img-lightbox-head">
      <span>${escapeHtml(caption || 'Kép előnézete')}</span>
      <button type="button" class="img-lightbox-close">Bezárás (Esc)</button>
    </div>
    <img class="img-lightbox-img" src="${src}" alt="${escapeHtml(caption || 'Előnézet')}" />
  `;
  const close = () => {
    document.removeEventListener('keydown', onKey);
    overlay.remove();
  };
  const onKey = (e) => {
    if (e.key === 'Escape') close();
  };
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay || e.target.closest('.img-lightbox-close')) close();
  });
  document.addEventListener('keydown', onKey);
  document.body.appendChild(overlay);
}

// --- Exportálás ---
async function downloadBlobResponse(res, fallbackName) {
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    setStatus(err.error || 'Letöltési hiba történt.', true);
    return;
  }
  const blob = await res.blob();
  const disp = res.headers.get('Content-Disposition') || '';
  const match = disp.match(/filename\*=UTF-8''([^;]+)/i);
  const filename = match ? decodeURIComponent(match[1]) : fallbackName;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

async function downloadStudentHtml(ev) {
  const res = await fetch('/api/report/html', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      classId: state.selectedClassId || ev.classId,
      rubricId: state.selectedRubricId || ev.rubricId,
      studentId: ev.studentId,
      schoolYear: state.selectedSchoolYear || ev.schoolYear,
    }),
  });
  await downloadBlobResponse(res, `${ev.studentName} - Értékelés.html`);
}

function getEvaluatedForCurrentClass() {
  const cls = getSelectedClass();
  if (!cls) return [];
  return cls.students
    .map((s) => state.sessionRecords[s.id]?.evaluation)
    .filter(Boolean);
}

els.btnExportZip.addEventListener('click', async () => {
  const cls = getSelectedClass();
  const evaluations = getEvaluatedForCurrentClass();
  if (evaluations.length === 0) {
    setStatus('Még egyetlen tanuló sincs kiértékelve ebben az osztályban.', true);
    return;
  }
  const res = await fetch('/api/report/zip', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      classId: cls.id,
      rubricId: state.selectedRubricId,
      schoolYear: state.selectedSchoolYear,
    }),
  });
  await downloadBlobResponse(res, `${cls.name} - Riportok.zip`);
});

els.btnExportSummary.addEventListener('click', async () => {
  const cls = getSelectedClass();
  const rub = getSelectedRubric();
  if (!cls) return;
  const evaluations = getEvaluatedForCurrentClass();
  const res = await fetch('/api/report/summary-html', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      classId: cls.id,
      rubricId: rub ? rub.id : state.selectedRubricId,
      schoolYear: state.selectedSchoolYear,
    }),
  });
  await downloadBlobResponse(res, `${cls.name} - Összesítő.html`);
});

// --- Osztályok kezelése & KRÉTA import ---
function openClassesModal() {
  resetClassForm();
  renderManageClassesList();
  els.classesModal.classList.remove('hidden');
}

function resetClassForm() {
  els.editClassId.value = '';
  els.editClassName.value = '';
  els.editClassStudents.value = '';
  els.classFormTitle.textContent = 'Új osztály létrehozása';
}

function renderManageClassesList() {
  els.manageClassesList.innerHTML = '';
  if (state.classes.length === 0) {
    els.manageClassesList.innerHTML = '<p class="manage-desc">Nincs még osztály.</p>';
    return;
  }
  for (const cls of state.classes) {
    const row = document.createElement('div');
    row.className = 'manage-class-item';
    row.innerHTML = `
      <div><strong>${escapeHtml(cls.name)}</strong> – ${cls.students.length} tanuló</div>
      <div class="row-actions">
        <button type="button" class="btn btn-secondary btn-sm btn-edit-cls">Szerkesztés</button>
        <button type="button" class="btn btn-danger-ghost btn-sm btn-del-cls">Törlés</button>
      </div>
    `;
    row.querySelector('.btn-edit-cls').addEventListener('click', () => {
      els.editClassId.value = cls.id;
      els.editClassName.value = cls.name;
      els.editClassStudents.value = cls.students.map((s) => s.name).join('\n');
      els.classFormTitle.textContent = `Osztály szerkesztése: ${cls.name}`;
    });
    row.querySelector('.btn-del-cls').addEventListener('click', async () => {
      const targetSchoolYear = state.selectedSchoolYear;
      const ok = await showConfirmModal({
        title: 'Osztály törlése',
        message: `Biztosan törlöd a(z) ${cls.name} osztályt (${targetSchoolYear})?`,
        confirmText: 'Osztály törlése',
        tone: 'danger',
      });
      if (!ok || state.selectedSchoolYear !== targetSchoolYear) return;
      const syParam = targetSchoolYear ? `?schoolYear=${encodeURIComponent(targetSchoolYear)}` : '';
      const res = await fetch(`/api/classes/${encodeURIComponent(cls.id)}${syParam}`, { method: 'DELETE' });
      const data = await res.json();
      if (state.selectedSchoolYear !== targetSchoolYear) return;
      if (res.ok) {
        state.classes = data.classes || [];
        if (state.selectedClassId === cls.id) {
          state.selectedClassId = state.classes[0]?.id || null;
        }
        renderManageClassesList();
        renderClassSelector();
        await loadCurrentSession();
      }
    });
    els.manageClassesList.appendChild(row);
  }
}

els.btnManageClassesInline.addEventListener('click', openClassesModal);
els.classesModalClose.addEventListener('click', () => els.classesModal.classList.add('hidden'));
els.classesModal.addEventListener('click', (e) => {
  if (e.target === els.classesModal) els.classesModal.classList.add('hidden');
});

els.btnHelp.addEventListener('click', () => els.helpModal.classList.remove('hidden'));
els.helpModalClose.addEventListener('click', () => els.helpModal.classList.add('hidden'));
els.helpModal.addEventListener('click', (e) => {
  if (e.target === els.helpModal) els.helpModal.classList.add('hidden');
});

// Évfolyam-fülek
els.gradeTabs.forEach((tab) => {
  tab.addEventListener('click', async () => {
    state.selectedGradeLevel = Number(tab.dataset.grade);
    syncSelectionsForGrade();
    renderGradeTabs();
    renderRubrics();
    renderClassSelector();
    setStatus('');
    await loadCurrentSession();
  });
});

// Etalon modal kezelés
function formatRubricKeyPlainText(etalon) {
  const lines = [`${etalon.title} – Megoldókulcs`, ''];
  for (const item of etalon.rubricKey.items) {
    lines.push(`${item.id}. ${item.title} – ${item.points} pont`);
    if (item.checks.length > 1) {
      for (const ch of item.checks) {
        lines.push(`   • ${ch.label}: ${ch.points} p`);
      }
    }
  }
  lines.push('');
  lines.push(`Összesen: ${etalon.rubricKey.totalMax} pont`);
  lines.push('Ponthatárok:');
  for (const t of etalon.rubricKey.thresholds) {
    const pct = typeof t.minPct === 'number' ? ` (${t.minPct}–${t.maxPct}%)` : '';
    lines.push(`  ${t.grade}-es${pct}: ${t.min} – ${t.max} pont`);
  }
  return lines.join('\n');
}

const SCORING_PRINCIPLES_BY_RUBRIC = {
  '5_01_mappa_fajlkezeles': [
    {
      title: 'Beküldési forma (.zip) és atomi pontozás (32 × 1 p = 32 p)',
      items: [
        'A tanuló teljes dolgozatmappáját (amelyben az „Informatika”, a „Billentyűzet” és az „Egér” mappa található) .zip archívumba tömörítve kell betallózni; a program az esetleges külső tanulói burkolómappát és a Windows Intéző CP852 ékezetes fájlneveit automatikusan kezeli.',
        'Minden egyes ellenőrzési pont önálló, 1 pontos atomi tételként jelenik meg (összesen 32 tétel), így a tanár pontosan az érintett tételnél tudja módosítani a pontszámot vagy megjegyzést fűzni hozzá.',
      ],
    },
    {
      title: 'Mappafa kialakítása (10 × 1 p = 10 p)',
      items: [
        'Informatika (1 p), Szoftver és hardver (1 p), Hardver (1 p), Tálca (1 p), Szoftver (1 p), Monitor (1 p), Számítógépház (1 p), Billentyűzet (1 p), Egér (1 p), Fájl és mappa (1 p).',
        'Hiányzó vagy elírt nevű mappa = 0 p az adott tételnél.',
      ],
    },
    {
      title: 'Szöveges dokumentumok (.txt, 6 × 2 külön tétel = 12 p)',
      items: [
        'Mind a 6 .txt fájlnál (Operációs rendszer, Hardver jelentése, Tálca jelentése, Szoftver jelentése, Egérműveletek, Fájl és mappa) külön 1 pontos tétel a fájl létrehozása, és külön 1 pontos tétel a nem-üres tartalom (szöveg-előnézettel a tanári ellenőrzéshez).',
        'Hiányzó vagy kettős kiterjesztésű (.txt.txt) fájl = 0 p; üres fájl esetén a létrehozás 1 p, a tartalom 0 p.',
      ],
    },
    {
      title: 'Paint rajzok (.bmp), másolás, kivágás és törlés (10 × 1 p = 10 p)',
      items: [
        'Monitor.bmp (1 + 1 + 1 p): létrehozás (1 p), rajz előnézettel (1 p), átmásolás a Monitor mappába úgy, hogy az eredeti is megmarad (1 p). Ha másolás helyett kivágta, a létrehozás és a rajz pontja megmarad, csak a másolás = 0 p.',
        'Számítógépház.bmp (1 + 1 + 1 p): létrehozás (1 p), rajz előnézettel (1 p), kivágás/áthelyezés az Informatika mappából a Számítógépház mappába (1 p). Ha másolta (eredeti ott maradt), csak az áthelyezés = 0 p.',
        'Lakat.bmp (1 + 1 + 1 + 1 p): létrehozás (1 p), áthúzott okostelefon rajz előnézettel (1 p), átmásolás a Szoftver mappába (1 p), törlés a Billentyűzet mappából (1 p – csak akkor jár, ha a Billentyűzet mappa és a Szoftver/Lakat.bmp is létezik).',
      ],
    },
  ],
  '5_02_ppt_gyakorlat_1': [
    {
      title: 'Fájlnév és szerkezet (2 + 4 p – atomi tételek)',
      items: [
        'Pontos fájlnév („Képeket kísérő szövegek.pptx”) = 2 p; kizárólag ékezethiba vagy legfeljebb 2 karakteres elírás (Levenshtein ≤ 2) = 1 p; eltérő név = 0 p.',
        'Pontos diaszám (3 látható dia) = 1 p; elrendezések külön-külön 1–1 p: 1. dia Címdia, 2–3. dia Üres.',
      ],
    },
    {
      title: '1. dia – Cím és alcím (1 + 1 p)',
      items: [
        '1. dia címe pontosan „Képeket kísérő szövegek” = 1 p; hiányzó/eltérő cím = 0 p.',
        '1. dia alcíme kötelezően „Készítette:” előtag + tanuló neve = 1 p; hiányzó előtag vagy név = 0 p.',
      ],
    },
    {
      title: '2. dia – Kép és felirat (3 + 7 külön atomi tétel)',
      items: [
        'Kép (3 × 1 p): beszúrás (1 p), eredeti forgalom.jpg (1 p), teljes dia lefedése (1 p).',
        'Felirat (7 × 1 p): pontos szöveg („Utcai forgalom a naplementében”), Arial Black, 20 pt, fehér betűszín, fekete háttérszín, 50%-os áttetszőség, bal felső sarok pozíció.',
      ],
    },
    {
      title: '3. dia – Kép és felirat (2 + 3 külön atomi tétel)',
      items: [
        'Kép (2 × 1 p): beszúrás (1 p), teljes dia lefedése (1 p).',
        'Felirat (3 × 1 p): pontos szöveg („Utcakép egy forgalmas helyen”), Arial Black, 20 pt.',
      ],
    },
  ],
  '5_03_ppt_gyakorlat_2': [
    {
      title: 'Fájlnév, szerkezet és 1–3. dia (25 p – atomi tételek)',
      items: [
        'Pontos fájlnév („Gyakorlati feladat.pptx”) = 2 p; pontos diaszám (5 dia) = 1 p; 1. dia Címdia, 2–5. dia Üres elrendezés (5 × 1 p).',
        '1. dia: „Gyakorlati feladat” cím (1 p), „Készítette: [név]” alcím (1 p). 2. és 3. dia: az 1. gyakorlathoz hasonlóan külön 1 pontos atomi tételek (10 + 5 p).',
      ],
    },
    {
      title: '4. dia – Audi logó és felirat (6 + 5 külön atomi tétel)',
      items: [
        'Audi logó (6 × 1 p): 4 szabályos kör, kitöltés nélkül, szürke körvonal, 16 pt körvonalvastagság, egymásba kapcsolódó eltolás, vízszintesen középre igazítva.',
        'Audi felirat (5 × 1 p): pontos „Audi” szöveg, Arial Black, 96 pt, piros betűszín, középre igazítva.',
      ],
    },
    {
      title: '5. dia – STOP KRESZ-tábla és háttér (5 + 4 + 1 külön atomi tétel)',
      items: [
        'Alakzatok (5 × 1 p): nyolcszög alakzat, piros kitöltés, fehér 16 pt körvonal, sötétszürke tartóoszlop, oszlop körvonal nélkül.',
        'STOP felirat (4 × 1 p): „STOP” szöveg, Arial Narrow, 120 pt, fehér betűszín. 5. dia világosszürke háttérszín (1 p).',
      ],
    },
  ],
  '5_04_ppt_temazaro': [
    {
      title: 'Szerkezet és atomi bontás (5 × 1 p)',
      items: [
        'Pontos diaszám (4 látható dia) = 1 p; 1. dia Címdia, 2–4. dia Üres elrendezés (4 × 1 p).',
        'A 2 pontos fájlnév kivételével minden ellenőrzési pont önálló, 1 pontos kártyaként jelenik meg; hiányzó vagy hibás formázás = 0 p az adott tételnél.',
      ],
    },
    {
      title: '1. dia – Cím, alcím, fecskek.png és háttér (12 × 1 p)',
      items: [
        'Cím (4 × 1 p): „A szabadság madarai”, Bodoni MT Black, 66 pt, halványzöld kitöltés. Alcím (2 × 1 p): „Készítette: [név]”, tetszőleges betűtípus, 28 pt.',
        'Kép (5 × 1 p): fecskek.png beszúrás, eredeti kép, jobb oldal, teljes dia magasság, hátraküldve a cím mögé. 1. dia halvány háttérszín (1 p).',
      ],
    },
    {
      title: '2–4. dia – Füstifecske, Molnárfecske, Partifecske (9 + 8 + 8 × 1 p)',
      items: [
        'Címek: pontos madárnév, Bodoni MT Black, 66 pt (2. dián a halványzöld címháttér eltávolítása külön +1 p), pontos leíró szöveg (1–1 p).',
        'Képek (3 × 3 × 1 p): beszúrás, oldal szerinti elhelyezés (2. dia bal, 3–4. dia jobb), háttéreltávolítás. Mindhárom dián az 1. diával egyező háttérszín (3 × 1 p).',
      ],
    },
    {
      title: 'Animációk a 2–4. dián (18 × 1 p)',
      items: [
        'Mindhárom dián 6 külön 1 pontos atomi tétel: kép Elhalványulás, kép 1 mp időtartam, szövegek Beúszás, szövegek 1 mp időtartam, oldal szerinti irány (2. dia jobbról, 3–4. dia balról), helyes sorrend (kép → cím → leírás).',
      ],
    },
  ],
  '6_01_jegyzettomb': [
    {
      title: 'Fájlnév (2 p)',
      items: ['Pontos fájlnév („Szövegszerkesztés teszt.txt”) = 2 p; ékezethiba vagy apró elírás = 1 p; teljesen eltérő vagy alapértelmezett név = 0 p.'],
    },
    {
      title: 'Sorok beírása, másolása és sorrendje (szigorú ellenőrzés)',
      items: [
        'Kis- és nagybetűre, valamint mondatvégi írásjelekre (vessző, felkiáltójel) szigorúan érzékeny: kisbetűs kezdés, elírás vagy hiányzó írásjel = 0 p az adott sorra.',
        'Az 1. versszak elején pontosan 3× „Dob\'bele, itt van a motorcsónak,” (vagy „mentőcsónak”) = 3 p; kevesebb = 1–2 p; túl sok beillesztésnél felesleges soronként −1 p levonás (6+ sor = 0 p); hibás belső sorrend = −1 p; hiányzó vagy elírt sorok = 0 p.',
        'A 2. versszak elején pontosan 3× „Lógjon a keze az orrkötélen,” (vagy „lába”, a „,!” is elfogadott) = 3 p; kevesebb = 1–2 p; túl sok beillesztésnél felesleges soronként −1 p levonás (6+ sor = 0 p); hibás belső sorrend = −1 p; hiányzó vagy elírt sorok = 0 p.',
        'A „Minden áldott reggel!” pontosan 1× az 1. versszak utolsó sorában = 1 p és pontosan 1× a 2. versszak utolsó sorában = 1 p; ha hiányzik, el van írva, többször szerepel vagy nem a versszak végén van = 0 p.',
      ],
    },
    {
      title: 'Versszakok elválasztása (1 p)',
      items: ['Pontosan 1 üres sor (2 Enter) a két versszak között, és nincs üres sor a versszakokon belül = 1 p; hiányzó üres sor (1 Enter), túl sok üres sor (3+ Enter) vagy versszakon belüli üres sor = 0 p.'],
    },
    {
      title: 'Keresés és csere (3 + 3 p)',
      items: [
        'Szigorú helyesírási és ékezet-ellenőrzés (szóhatárral, kisbetűsen): ékezethibás vagy elírt alak (pl. „motorcsonak”, „mentöcsonak”, „Motorcsónak”) nem elfogadott, az adott előfordulásra = 0 p.',
        '„mentőcsónak” → „motorcsónak”: pontosan 3 helyes „motorcsónak” és 0 „mentőcsónak” (ékezethibás alak sem maradt) = 3 p; részleges csere = arányos részpont (1–2 p); túl sok előfordulásnál feleslegenként −1 p levonás; egyetlen helyes csere sincs = 0 p.',
        '„lába” → „keze”: pontosan 3 helyes „keze” és 0 „lába” (ékezethibás alak sem maradt) = 3 p; részleges csere = arányos részpont (1–2 p); túl sok előfordulásnál feleslegenként −1 p levonás; egyetlen helyes csere sincs = 0 p.',
      ],
    },
  ],
  '6_02_betu_bekezdes': [
    {
      title: 'Fájlnév és teljes szöveg (2 + 3 p)',
      items: [
        'Fájlnév („Betű- és bekezdésformázások.docx” vagy „Betu_es_bekezdesformazasok.docx”): pontos = 2 p; ékezethiba vagy apró elírás = 1 p; teljesen eltérő név = 0 p.',
        'Teljes szöveg (1–7. bekezdés, 100%-os egyezés): Century betűtípus = 1 p, 12 pt betűméret = 1 p, sorkizárt igazítás = 1 p; ha akár 1 bekezdés kimarad = 0 p.',
      ],
    },
    {
      title: 'Bekezdésenkénti pontozás (1 p / bekezdés)',
      items: [
        '12 pt térköz (7 p): pontosan 12 pt előtte VAGY utána (vagy mindkettő) = 1 p / bekezdés; más érték vagy 0 pt = 0 p.',
        '2 cm első sor behúzás (7 p): pontos 2 cm = 1 p / bekezdés; hiányzó vagy hibás behúzás = 0 p.',
        '2. mondatok félkövér (7 p) és 1–3. bekezdés utolsó mondata dőlt (3 p): a teljes mondat pontos formázása = 1 p / bekezdés; félbehagyott kijelölés, hiányzó formázás vagy az egész bekezdés túlformázása = 0 p.',
      ],
    },
    {
      title: 'Filmcímek (6 × 2 p = 12 p)',
      items: ['Minden filmcímnél külön 1 p az aláhúzás és külön 1 p a kék betűszín; hiányzó formázás vagy az egész 7. bekezdés túlformázása = 0 p.'],
    },
    {
      title: '1 + 1 pontos atomi elv (behúzás és térköz)',
      items: [
        '4. bekezdés bal és jobb 3 cm behúzása (2 + 2 p): oldalanként van behúzás (> 0 cm) = 1 p, pontosan 3 cm = +1 p; ha nincs behúzás = 0 p.',
        'Begépelt mondat előtti 72 pt térköze (2 p): van előtte térköz (> 0 pt) = 1 p, pontosan 72 pt = +1 p; ha nincs előtte térköz = 0 p.',
      ],
    },
    {
      title: 'Pontos sortörés és begépelt mondat (1 + 1 p = 2 p)',
      items: [
        'Pontosan 1 Enter a 7. bekezdés után = 1 p (dupla Enter, Shift+Enter vagy hiányzó sortörés = 0 p).',
        'Szigorú mondat („A diszkóhoz kapcsolódó szimbólumok:”, kis-/nagybetűre és kettőspontra érzékeny) = 1 p; elírás vagy hiányzó kettőspont = 0 p (az 1 Enter pontja ettől függetlenül megkapható).',
        'A sor többi formázása (0 cm behúzás, középre, 20 pt, Century Gothic): elemenként 1 p; hiányzó vagy hibás beállítás = 0 p.',
      ],
    },
    {
      title: 'Szimbólumok sora (11 p)',
      items: [
        'Előtte 0 pt térköz (1 p) és középre igazítás (1 p) közvetlenül a szimbólumok során mérve; eltérő érték = 0 p.',
        '4 elvárt Webdings szimbólum (fejhallgató, hangjegy, szintetizátor, magnó): egyedi szimbólumonként 1 p (max. 4 p); más szimbólum = 0 p; 5+ szimbólumnál feleslegenként −1 p levonás.',
        '72 pt méret (az összes szimbólumon) = 1 p (ha akár 1 eltér = 0 p); 4 eltérő szín (a fekete is számíthat külön színnek, de mind egyszínű / fekete = 0 p) = 1 p / szín (max. 4 p).',
      ],
    },
  ],
  '6_03_csillagasz': [
    {
      title: 'Fájlnév, 3 mondat és tájolás (2 + 3 + 1 p)',
      items: [
        'Fájlnév („Csillagászszakkör.docx”): pontos = 2 p; ékezethiba vagy apró elírás = 1 p; teljesen eltérő név = 0 p.',
        'A 3 mondat szigorú, teljes bekezdéses begépelése (kis-/nagybetűre és írásjelre érzékeny; „½” és „1/2” is elfogadott): mondatonként 1 p; elírt, kisbetűs vagy egybeírt mondat = 0 p.',
        'Fekvő tájolás = 1 p; álló tájolás = 0 p.',
      ],
    },
    {
      title: 'Szövegformázások és lila kiemelések (7 p)',
      items: [
        'Egységes formázás (100%): Segoe UI Black = 1 p, 2–3. bekezdés 20 pt = 1 p, mind a 3 bekezdés alapszövege sötétkék = 1 p; ha akár 1 bekezdés kimarad = 0 p.',
        '1. bekezdés (cím) 40 pt = 1 p; 3. bekezdés középre igazítása = 1 p; hiányzó vagy hibás beállítás = 0 p.',
        'Lila kiemelés („pénteken ½ 3-kor” és „itt a helyed”): szakaszonként 1 p (2 p); hiányzó, részleges vagy egész bekezdésre kiterjedő túlformázás = 0 p.',
      ],
    },
    {
      title: 'Csillagász kép atomi pontozása (9 p)',
      items: [
        'Üres bekezdés (Enter) a 2. és 3. szövegbekezdés között = 1 p (hiányzik vagy rossz helyen van = 0 p); bármilyen kép beszúrása = 1 p (nincs kép = 0 p); eredeti csillagász kép = 1 p (más kép = 0 p).',
        'Körbefuttatás (1 + 1 p): bármilyen körbefuttatás beállítva = 1 p, pontosan Szoros típus = +1 p; alapértelmezett „Szöveggel egy sorban” = 0 p.',
        'Levágás (1 + 1 p): felső levágás = 1 p, alsó levágás = 1 p — kizárólag akkor, ha a levágás után a kép magassága 12,4–12,6 cm közötti (különben = 0 p).',
        'Margóhoz igazítás (1 + 1 p): felső margó = 1 p (nincs = 0 p); jobb margó = 1 p (nincs = 0 p).',
      ],
    },
    {
      title: '1 + 1 pontos atomi elv (behúzás és pontos térközök)',
      items: [
        '1. bekezdés (cím) utána térköze (2 p): van utána térköz (> 0 pt) = 1 p, pontosan 42 pt (nincs tűrés) = +1 p; nincs utána térköz = 0 p.',
        '2. bekezdés jobb behúzása (2 p): van jobb behúzás (> 0 cm) = 1 p, pontosan 15,5 cm = +1 p; nincs jobb behúzás = 0 p.',
        '3. bekezdés előtti térköze (2 p): van előtte térköz (> 0 pt) = 1 p, pontosan 210 pt (nincs tűrés) = +1 p; nincs előtte térköz = 0 p.',
      ],
    },
  ],
  '6_04_ludas_patika': [
    {
      title: 'Fájlnév és betűtípusok (2 + 4 p)',
      items: [
        'Fájlnév („Lúdas Patika.docx”): pontos = 2 p; ékezethiba vagy apró elírás = 1 p; teljesen eltérő név = 0 p.',
        'Betűtípusok (100%-os egyezés): Forte a címen (1 p) és Döbrögi ajánláson (1 p), Arial a csodaturmixa soron (1 p), Garamond a teljes alapszövegen és köztes címeken (1 p); hiányzó vagy részleges beállítás = 0 p.',
      ],
    },
    {
      title: 'Ikonok, elemi tulajdonságok és kiemelések',
      items: [
        'Levél/boríték és telefon ikon (1 + 1 p): csak valódi levél, illetve telefon szimbólum (Webdings, Wingdings, Wingdings 2 vagy Unicode) = 1 p; más ikon vagy hiány = 0 p.',
        '3 köztes cím (Javallatok, Adagolás, Fontos tudnivalók): 6 tulajdonság (előtte 24 pt, utána 6 pt, zöld, kiskapitális, 16 pt, félkövér) × 3 cím = 18 p; hiányzó vagy hibás beállítás = 0 p.',
        'Kiemelések a 2 törzsbekezdésben (3 + 3 p): csak a kért szavak formázása = 1 p / kiemelés; hiányzó vagy az egész bekezdésre kiterjedő túlformázás = 0 p.',
      ],
    },
    {
      title: '1 + 1 pontos atomi elv (pontos térközök és 3,5 cm behúzások)',
      items: [
        'Térközök (nincs tűrés): telefonszám utána 30 pt (2 p) és Döbrögi előtte 48 pt (2 p) — van beállítás (> 0 pt) = 1 p, pontos érték = +1 p; nincs térköz = 0 p.',
        '3,5 cm behúzások: „Adagolás:” cím bal (2 p), Javallatok alatti jobb (2 p), Adagolás alatti bal (2 p) — van behúzás (> 0 cm) = 1 p, pontosan 3,5 cm = +1 p; nincs behúzás = 0 p.',
      ],
    },
    {
      title: 'Képek atomi pontozása (7 + 6 p)',
      items: [
        '1. kép (ludas_01, 7 p): beszúrás (1 p), eredeti kép (1 p), pontosan 2,5 cm magasság (1 p), bármilyen körbefuttatás (1 p) + pontosan négyzetes (+1 p), felső margó (1 p), jobb margó (1 p); hiányzó vagy eltérő elem = 0 p.',
        '2. kép (ludas_02, 6 p): beszúrás (1 p), eredeti kép (1 p), 0 cm behúzás (1 p), pontosan 10 cm szélesség (1 p), függőleges tükrözés (1 p), középre igazítás (1 p); hiányzó vagy eltérő elem = 0 p.',
      ],
    },
  ],
  '7_01_word_ismetles': [
    {
      title: 'Fájlnév és szövegformázások',
      items: [
        'Fájlnév („Word ismétlés dolgozat.docx”): pontos = 2 p; ékezethiba vagy apró elírás = 1 p; teljesen eltérő név = 0 p.',
        'Betűtípusok (Old English Text MT, Lucida Calligraphy, Georgia – 100%), betűméretek (20 / 24 / 16 / 18 pt – 100%), színek és igazítások tulajdonságonként 1 p; hiányzó vagy hibás beállítás = 0 p.',
        'Kezdőbetűk sötétvörös színe (E, F és B, G): bekezdésenként 1 p; hiányzó színezés vagy az egész sor túlformázása = 0 p.',
        'Területek a 2. oldalon (2 p): félkövér levétele (1 p) + vesszőkkel tagolás (1 p); hiányzó elem = 0 p.',
      ],
    },
    {
      title: '1 + 1 pontos atomi elv (pontos térközök, 0 tűrés)',
      items: [
        '2. bekezdés előtte 24 pt (2 p), 3. bekezdés utána 24 pt (2 p), üres elválasztó bekezdés előtte 24 pt (2 p) és utána 24 pt (2 p), 2. oldal 1. bekezdés utána 12 pt (2 p): van térköz (> 0 pt) = 1 p, pontos érték = +1 p; nincs térköz = 0 p.',
      ],
    },
    {
      title: 'Keretek (3 + 3 p)',
      items: [
        'Mindkét oldalon az összes érintett bekezdésre: 4 oldali szegély (1 p), pontosan 12 pt szövegtávolság mind a 4 oldalon (1 p), halványszürke árnyékolás (Fehér 1. háttér 5/15/25% sötétebb vagy Világosszürke 2. háttér / 10% sötétebb) (1 p); hiányzó vagy eltérő elem = 0 p.',
      ],
    },
    {
      title: 'Térkép kép atomi pontozása (6 p)',
      items: [
        'Beszúrás (1 p), eredeti erdelyi1.png kép (1 p), pontosan 4,6 cm magasság (1 p), bármilyen körbefuttatás (1 p) + pontosan „Szöveg elé” (+1 p), jobb margóhoz igazítás (1 p); hiányzó kép vagy hibás beállítás = 0 p az adott elemre.',
      ],
    },
  ],
  '7_02_tablazatok': [
    {
      title: 'Fájlnév és táblázat mérete (2 + 2 p)',
      items: [
        'Fájlnév („2. gyakorlati feladat.docx”): pontos = 2 p; ékezethiba vagy apró elírás = 1 p; teljesen eltérő név = 0 p.',
        '10 sor (1 p) és 7 oszlop (1 p); hibás sor-/oszlopszám vagy hiányzó táblázat = 0 p.',
      ],
    },
    {
      title: 'Cellaformázások, egyesítések és pontos 24 pt térköz',
      items: [
        '1. sor utána 24 pt térköze (1 + 1 p, 0 tűrés): van utána térköz (> 0 pt) = 1 p, pontosan 24 pt = +1 p; nincs térköz = 0 p.',
        'Minden kért tulajdonság (egyesítés, igazítás, félkövér, dőlt, pontos 20 / 14 / 12 pt méret, 4–9. sor teljes függőleges egyesítése, függőleges szövegirány) elemenként 1 p; hiányzó vagy hibás beállítás = 0 p.',
        '3. sor (1950, 1980, 2011): cellánként félkövér (1 p) + középre (1 p), plusz 1 közös pont a sor pontos 12 pt méretére (ha akár 1 cella eltér = 0 p).',
      ],
    },
    {
      title: 'Szegélyek elrejtése és háttérszín-blokkok (8 + 3 p)',
      items: [
        'Szegély elrejtése az 1., 2., 3. és 10. sor összes érintett üres cellájánál: soronként 2 p; ha akár 1 üres cella szegélye látható maradt = 0 p.',
        'Háttérszínek (1–1 p a 3 teljes oszlopblokkra): Zöld = Zöld 6. jelölőszín oszlopa vagy Világoszöld/Zöld alapszín; Narancs = Narancs 2. jelölőszín oszlopa vagy Narancs alapszín; Kék = Kék 1. jelölőszín oszlopa vagy Világoskék/Kék/Sötétkék alapszín. Más szín vagy hiányos színezés = 0 p.',
      ],
    },
  ],
  '7_03_tablazat_tabulator': [
    {
      title: 'Fájlnév és 8×2 táblázat cellafelbontással (2 + 2 p)',
      items: [
        'Fájlnév („Táblázatok, tabulátorok.docx”): pontos = 2 p; ékezethiba vagy apró elírás = 1 p; teljesen eltérő név = 0 p.',
        '8 sor × 2 oszlop + a 4. sor bal oldali cellájának felbontása = 2 p; hiányzó táblázat vagy felbontás nélkül = 0 p.',
      ],
    },
    {
      title: 'Betűtípus, cím és atomi 1 + 1 p térközök (0 tűrés)',
      items: [
        'Times New Roman (100%) = 1 p; cím 18 pt (1 p), félkövér (1 p); táblázat többi szövege pontos 11 pt (100%) = 1 p; hiányzó vagy részleges beállítás = 0 p.',
        'Cím előtte 12 pt (1 + 1 p), utána 12 pt (1 + 1 p), törzscellák előtte 6 pt (1 + 1 p), utána 18 pt (1 + 1 p): van térköz (> 0 pt) = 1 p, minden érintett soron pontos érték = +1 p; nincs térköz = 0 p.',
        'Utolsó pontsor (aláírás fölött) térköz utána 0 pt = 1 p; más érték = 0 p.',
      ],
    },
    {
      title: 'Pontvonalas tabulátorok (egységesen 2 p / szakasz)',
      items: [
        'Kizárólag a tanult Ctrl + Tab (tényleges tabulátor-karakterek számával egyező) + pontvonalas kitöltés (leader="dot") ér 2 p / szakaszt; kézzel bepötyögött pontokra vagy tabulátor nélküli megoldásra = 0 p.',
        'Mind az egy- (Megoldás2.docx), mind a kéttabulátoros (Megoldás.docx) elrendezés 100%-ban elfogadott.',
        'Azonosító anyagok: 3 × 2 p = 6 p; Gyártás időpontja + Forgalmazható: 6 × 2 p = 12 p; Kiállító aláírása: 4 × 2 p = 8 p (minden hiányzó szakasz = 0 p).',
      ],
    },
  ],
  '7_04_naprendszer_tz': [
    {
      title: 'Fájlnév, alapszöveg és stílusok (2 + 9 + 26 p)',
      items: [
        'Fájlnév („Naprendszer és a nap.docx”): pontos = 2 p; ékezethiba vagy apró elírás = 1 p; teljesen eltérő név = 0 p.',
        'Alapszöveg (100%): Georgia (1 p), 12 pt (1 p), sorkizárt (1 p), 1,15 sorköz (1 p), előtte 0 pt (1 p), utána 6 pt (1 + 1 p, 0 tűrés), automatikus elválasztás (1 p); hiányzó elem = 0 p.',
        'Címsor 1 (7 p) és Címsor 2 (9 p): minden kért stílustulajdonság 1 p (narancs = Narancs 2. jelölőszín teljes oszlopa vagy Narancs alapszín), a nem-nulla térközök (24 / 12 / 6 pt) atomi 1 + 1 p (0 tűrés); alkalmazott címsorok 3 + 7 = 10 p; hiányzó vagy hibás beállítás = 0 p.',
      ],
    },
    {
      title: 'Fejléc, lábléc és 5 kép atomi pontozása (6 + 40 p)',
      items: [
        'Fejléc (Candara, 12 pt, „Naprendszerről” = 3 p) és lábléc (oldalszám, eltérő első oldal, páratlan bal / páros jobb igazítás = 3 p); hiányzó vagy hibás beállítás = 0 p.',
        'Mind az 5 képnél (6 p / kép): beszúrás (1 p), eredeti 01–05.jpg kép (1 p), pontosan 8 cm szélesség (1 p), bármilyen körbefuttatás (1 p) + pontosan négyzetes (+1 p), jobb margó (1 p).',
        'Mind az 5 képfeliratnál (2 p / felirat): pontos szöveg (1 p) + középre igazítás (1 p); hiányzó vagy nem középre zárt felirat = 0 p.',
      ],
    },
    {
      title: 'Táblázat, tartalomjegyzék, 8 bolygó és Nap alakzat (8 + 3 + 9 + 4 p)',
      items: [
        'Táblázat (8 p): 6×2 méret (2 p), váltakozó Narancs 2. jelölőszín sorok (1 + 1 p), előtte 6 pt (1 + 1 p, 0 tűrés), utána 6 pt (1 + 1 p, 0 tűrés).',
        'Automatikus tartalomjegyzék (3 p), 8 bolygó félkövér neve túlformázás-védelemmel (8 × 1 p), „Tartalom” szó Narancs 2. jelölőszín (1 p), Nap alakzat (alakzat + pontos Narancs 2. jelölőszín kitöltés + körvonal nélkül + effektus = 4 p); hiányzó vagy hibás elem = 0 p.',
      ],
    },
  ],
  '01_arosszehasonlitas': [
    {
      title: 'Fájlnév és munkalapnév (2 + 2 p)',
      items: ['Pontos egyezés = 2 p; ékezethiba vagy apró elírás = 1 p; teljesen eltérő név (vagy Munka1) = 0 p.'],
    },
    {
      title: 'Cellaegyesítés (0 / 1 / 2 p) és tartalom (1 p)',
      items: [
        'Minden cellaegyesítés: pontos tartomány = 2 p; eltérő méretű egyesítés = 1 p; nincs egyesítés = 0 p.',
        'Minden begépelt cím és adatcella pontos, ékezethelyes tartalma = 1 p; elírt, ékezethibás vagy üres cella = 0 p.',
      ],
    },
    {
      title: 'Egyéni számformátumok és szegélyek',
      items: [
        'Tesco (D5:F8) és Auchan (I5:K8) egyéni formátumkódok (l, kg, g, Ft, db): cellánként 1 p; sima szövegként beírva vagy formátum nélkül = 0 p.',
        'Átlós szegélyek: cellánként 1 p (hiányzik = 0 p); termékek közötti pontvonal: elválasztónként 1 p (hiányzik = 0 p); vastag szegélyek: szakaszonként 2 p (hiányzik = 0 p).',
      ],
    },
  ],
  '02_ki_mit_tud': [
    {
      title: 'Fájlnév, munkalapnév, egyesítés és tartalom',
      items: [
        'Fájlnév és munkalapnév: pontos = 2 p; ékezethiba = 1 p; teljesen eltérő / Munka1 = 0 p.',
        'Cellaegyesítés: pontos tartomány = 2 p; hibás méretű egyesítés = 1 p; nincs egyesítés = 0 p. Pontos szövegbevitel = 1 p; elírás vagy üres cella = 0 p.',
      ],
    },
    {
      title: 'Függvények atomi pontozása (3 p / cella)',
      items: [
        'SZUM, ÁTLAG, MIN, MAX: helyes függvény (1 p) + helyes tartomány (1 p) + pt. formátumkód (1 p). Képlet nélkül beírt szám = 0 p a függvényre és tartományra.',
        'HA függvény (G5:G9): logikai feltétel (1 p) + igaz ág (1 p) + hamis ág (1 p); képlet nélküli szöveg = 0 p.',
        'DARABTELI (D17): függvény + tartomány (1 p) + kritérium 4 (1 p) + db formátumkód (1 p); hiányzó elem = 0 p.',
      ],
    },
    {
      title: 'Arany 4 kitöltőszín (6 p)',
      items: ['Mind a 6 számított tartományra külön 1–1 p; hiányzó vagy más szín = 0 p.'],
    },
  ],
  '03_szallodai_nyilvantartas': [
    {
      title: 'Fájlnév, munkalapnév, egyesítés és A6:C15 mentesség',
      items: [
        'Fájlnév és munkalapnév: pontos = 2 p; ékezethiba = 1 p; eltérő / Munka1 = 0 p. Cellaegyesítés: pontos = 2 p; hibás méret = 1 p; nincs = 0 p.',
        'Az A6:C15 adatok elgépeléséért nem jár pontlevonás — a képleteket a diák saját adatai alapján ellenőrzi a program.',
      ],
    },
    {
      title: 'Soronkénti képlet-pontozás (10 sor)',
      items: [
        'Minden kért képletművelet, abszolút $ hivatkozás és számformátum soronként külön 1–1 p (D6:D15 20 p, E6:E15 20 p, F6:F15 20 p, G6:G15 10 p, H6:H15 10 p, I6:I15 30 p).',
        'Képlet nélkül beírt érték, hiányzó $ jel vagy hiányzó formátumkód esetén az adott elemre = 0 p.',
      ],
    },
  ],
  '04_temazaro': [
    {
      title: 'Fájlnév (4 p), munkalapnév (2 p) és egyesítés (0 / 1 / 2 p)',
      items: [
        'Fájlnév 4 eleme (tanév, „témazáró”, teljes név, „Excel”): elemenként 1 p; hiányzó elem = 0 p.',
        'Munkalapnév: pontos = 2 p; ékezethiba = 1 p; marad Munka1 = 0 p. Cellaegyesítés: pontos = 2 p; hibás méret = 1 p; nincs = 0 p.',
      ],
    },
    {
      title: 'Soronkénti képletek és webes Excel komment',
      items: [
        '7 soros táblázatoknál minden művelet, abszolút $ hivatkozás és számformátum soronként 1–1 p; képlet nélkül beírt szám, hiányzó $ jel vagy hiányzó formátumkód = 0 p az adott elemre.',
        'Webes Excel esetén a D4, F4, F24 fejlécekbe írt „Nem támogatott funkció.” megjegyzés teljes pontot ér; ha sem formátumkód, sem megjegyzés nincs = 0 p.',
      ],
    },
  ],
};

function getScoringPrinciplesForRubric(etalon) {
  const staticSections = SCORING_PRINCIPLES_BY_RUBRIC[etalon.id] || [];
  const meta = etalon && etalon.rubricMeta;
  if (!meta) return staticSections;

  // 5-I06: Élő rubrikaadatokból generált fejléc-szekció (pontszám, tételszám, verzió, fájlnév, kézi ellenőrzés)
  const liveItems = [
    `Aktív rubrika: ${meta.itemCount} tétel, összesen ${meta.totalMax} pont (verzió: ${meta.rubricVersion}, fájltípus: .${meta.fileType}).`,
  ];
  if (meta.expectedFilename) {
    liveItems.push(
      `Elvárt fájlnév: „${meta.expectedFilename}” (pontos egyezés = teljes pont; ékezethiba vagy legfeljebb 2 karakteres elírás = részpont; ettől eltérő név = 0 p).`
    );
  }
  if (Array.isArray(meta.manualReviewItemIds) && meta.manualReviewItemIds.length > 0) {
    liveItems.push(
      `Kötelező tanári tartalmi jóváhagyás (${meta.manualReviewItemIds.length} tétel: #${meta.manualReviewItemIds.join(', #')}): az értékelés „Előzetes” jelzéssel indul, amíg a tanár el nem fogadja vagy el nem utasítja ezeket.`
    );
  } else if (meta.fileType === 'pptx') {
    liveItems.push(
      'Tanári ellenőrzés: módosított/egyedi kép vagy a névsori névtől eltérő készítőnév esetén az érintett tétel „Előzetes” jelzéssel tanári jóváhagyásra kerül.'
    );
  }
  return [
    {
      title: `Aktív rubrika-paraméterek (verzió: ${meta.rubricVersion})`,
      items: liveItems,
    },
    ...staticSections,
  ];
}

function formatPrinciplesPlainText(etalon) {
  const sections = getScoringPrinciplesForRubric(etalon);
  const lines = [`${etalon.title} – Pontozási elvek`, ''];
  for (const sec of sections) {
    lines.push(sec.title);
    for (const it of sec.items) lines.push(`  • ${it}`);
    lines.push('');
  }
  return lines.join('\n');
}

function renderEtalonBody() {
  const et = state.activeEtalon;
  if (!et) return;

  els.btnEtalonCopy.classList.toggle('hidden', state.etalonTab === 'assets');

  if (state.etalonTab === 'assignment') {
    els.etalonModalBody.innerHTML = et.assignmentText
      ? `<pre class="etalon-pre">${escapeHtml(et.assignmentText)}</pre>`
      : `<p class="manage-desc">Ehhez a dolgozathoz nincs rögzített feladatkiírás.</p>`;
    return;
  }

  if (state.etalonTab === 'rubric') {
    const rowsHtml = et.rubricKey.items
      .map((item) => {
        const subHtml =
          item.checks.length > 1
            ? `<ul class="etalon-sub-list">${item.checks
                .map((c) => `<li>${escapeHtml(c.label)}: <strong>${c.points} p</strong></li>`)
                .join('')}</ul>`
            : '';
        return `<tr>
          <td style="width: 40px;"><strong>${item.id}.</strong></td>
          <td><strong>${escapeHtml(item.title)}</strong>${subHtml}</td>
          <td style="width: 85px; text-align: right;"><strong>${item.points} p</strong></td>
        </tr>`;
      })
      .join('');

    const thHtml = et.rubricKey.thresholds
      .map((t) => {
        const pct = typeof t.minPct === 'number' ? ` (${t.minPct}–${t.maxPct}%)` : '';
        return `<span class="etalon-threshold-chip">${t.grade}-es${pct}: ${t.min}–${t.max} p</span>`;
      })
      .join('');

    els.etalonModalBody.innerHTML = `
      <table class="etalon-key-table">
        <thead><tr><th>#</th><th>Értékelési tétel és részpontok</th><th style="text-align: right;">Pont</th></tr></thead>
        <tbody>${rowsHtml}</tbody>
        <tfoot><tr><td colspan="2"><strong>Összesen</strong></td><td style="text-align: right;"><strong>${et.rubricKey.totalMax} p</strong></td></tr></tfoot>
      </table>
      <div class="etalon-thresholds">${thHtml}</div>
    `;
    return;
  }

  if (state.etalonTab === 'principles') {
    const sections = getScoringPrinciplesForRubric(et);
    els.etalonModalBody.innerHTML = sections.map(
      (sec) => `<section class="help-section">
        <h3>${escapeHtml(sec.title)}</h3>
        <ul class="help-list">${sec.items.map((it) => `<li>${escapeHtml(it)}</li>`).join('')}</ul>
      </section>`
    ).join('');
    return;
  }

  // Minta / fájlok fül
  if (!et.assets || et.assets.length === 0) {
    els.etalonModalBody.innerHTML = '<p class="manage-desc">Ehhez a dolgozathoz nincs feltöltött mintafájl.</p>';
    return;
  }
  const listHtml = et.assets
    .map((a) => {
      const preview = a.isImage
        ? `<img src="${a.url}" alt="${escapeHtml(a.filename)}" class="etalon-preview-img" />`
        : '';
      return `<div class="etalon-asset-row">
        <div><strong>${escapeHtml(a.filename)}</strong></div>
        <a href="${a.url}" download="${escapeHtml(a.filename)}" class="btn btn-primary btn-sm" style="text-decoration: none;">Letöltés</a>
      </div>${preview}`;
    })
    .join('');
  els.etalonModalBody.innerHTML = `<div class="etalon-assets-list">${listHtml}</div>`;
}

els.btnOpenEtalon.addEventListener('click', async () => {
  const rub = getSelectedRubric();
  if (!rub) return;
  try {
    const res = await fetch(`/api/rubrics/${encodeURIComponent(rub.id)}/etalon`);
    const data = await res.json();
    if (!res.ok) {
      await showAlertModal(data.error || 'Nem sikerült betölteni az etalon anyagokat.', 'Hiba', 'danger');
      return;
    }
    state.activeEtalon = data.etalon;
    state.etalonTab = 'assignment';
    els.etalonModalTitle.textContent = data.etalon.title;
    els.etalonModalSub.textContent = `${data.etalon.gradeLevel}. évfolyam · ${data.etalon.subject} · Összesen ${data.etalon.rubricKey.totalMax} pont`;
    document.querySelectorAll('#etalon-tabs .filter-chip').forEach((c) => {
      c.classList.toggle('active', c.dataset.etalonTab === 'assignment');
    });
    renderEtalonBody();
    els.etalonModal.classList.remove('hidden');
  } catch (err) {
    await showAlertModal(`Hálózati hiba: ${err.message}`, 'Hiba', 'danger');
  }
});

els.etalonModalClose.addEventListener('click', () => els.etalonModal.classList.add('hidden'));
els.etalonModal.addEventListener('click', (e) => {
  if (e.target === els.etalonModal) els.etalonModal.classList.add('hidden');
});

document.querySelectorAll('#etalon-tabs .filter-chip').forEach((chip) => {
  chip.addEventListener('click', () => {
    state.etalonTab = chip.dataset.etalonTab;
    document.querySelectorAll('#etalon-tabs .filter-chip').forEach((c) => {
      c.classList.toggle('active', c.dataset.etalonTab === state.etalonTab);
    });
    renderEtalonBody();
  });
});

els.btnEtalonCopy.addEventListener('click', async () => {
  if (!state.activeEtalon) return;
  const text =
    state.etalonTab === 'assignment'
      ? state.activeEtalon.assignmentText
      : state.etalonTab === 'principles'
        ? formatPrinciplesPlainText(state.activeEtalon)
        : formatRubricKeyPlainText(state.activeEtalon);
  try {
    await navigator.clipboard.writeText(text || '');
    const orig = els.btnEtalonCopy.textContent;
    els.btnEtalonCopy.textContent = 'Másolva a vágólapra ✓';
    setTimeout(() => {
      els.btnEtalonCopy.textContent = orig;
    }, 1800);
  } catch {
    await showAlertModal('Nem sikerült a vágólapra másolás.', 'Hiba', 'warning');
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && els.dialogModal.classList.contains('hidden')) {
    els.helpModal.classList.add('hidden');
    els.classesModal.classList.add('hidden');
    els.etalonModal.classList.add('hidden');
    els.modal.classList.add('hidden');
  }
});

els.btnResetClassForm.addEventListener('click', resetClassForm);

els.btnSaveClass.addEventListener('click', async () => {
  const id = els.editClassId.value.trim() || undefined;
  const name = els.editClassName.value.trim();
  const studentNames = els.editClassStudents.value
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (!name) {
    await showAlertModal('Add meg az osztály nevét (pl. 8.a)!', 'Hiányzó adat', 'warning');
    return;
  }

  const targetSchoolYear = state.selectedSchoolYear;
  const res = await fetch('/api/classes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, name, studentNames, schoolYear: targetSchoolYear }),
  });
  const data = await res.json();
  if (state.selectedSchoolYear !== targetSchoolYear) return;
  if (!res.ok) {
    await showAlertModal(data.error || 'Nem sikerült elmenteni az osztályt.', 'Mentési hiba', 'danger');
    return;
  }

  state.classes = data.classes || [];
  state.selectedClassId = data.classObj.id;
  resetClassForm();
  renderManageClassesList();
  renderClassSelector();
  await loadCurrentSession();
  setStatus(`A(z) ${data.classObj.name} osztály elmentve (${data.classObj.students.length} fő).`);
});

els.btnKretaUpload.addEventListener('click', () => {
  els.kretaFileInput.value = '';
  els.kretaFileInput.click();
});

els.kretaFileInput.addEventListener('change', async (e) => {
  const file = e.target.files && e.target.files[0];
  if (!file) return;

  const targetSchoolYear = state.selectedSchoolYear;
  const formData = new FormData();
  formData.append('file', file, file.name);
  formData.append('gradeFilter', els.kretaGradeFilter.value);
  formData.append('replaceExisting', 'true');
  if (targetSchoolYear) {
    formData.append('schoolYear', targetSchoolYear);
  }

  const res = await fetch('/api/classes/import-kreta', { method: 'POST', body: formData });
  const data = await res.json();
  if (state.selectedSchoolYear !== targetSchoolYear) return;
  if (!res.ok) {
    await showAlertModal(data.error || 'Nem sikerült a KRÉTA export beolvasása.', 'Importálási hiba', 'danger');
    return;
  }

  state.classes = data.classes || [];
  syncSelectionsForGrade();
  renderManageClassesList();
  renderClassSelector();
  await loadCurrentSession();
  if (state.selectedSchoolYear !== targetSchoolYear) return;
  setStatus(`KRÉTA import kész (${targetSchoolYear})! ${data.importedCount} osztály betöltve.`);
});

// Detail modal bezárás és szűrő
els.modalClose.addEventListener('click', () => {
  stopSlidePreviewPolling();
  els.modal.classList.add('hidden');
});
els.modal.addEventListener('click', (e) => {
  if (e.target === els.modal) {
    stopSlidePreviewPolling();
    els.modal.classList.add('hidden');
  }
});

els.modal.querySelectorAll('.filter-chip').forEach((chip) => {
  chip.addEventListener('click', () => {
    state.modalFilter = chip.dataset.filter;
    els.modal.querySelectorAll('.filter-chip').forEach((c) => c.classList.remove('active'));
    chip.classList.add('active');
    renderModalContent();
  });
});

els.modalDownloadHtml.addEventListener('click', () => {
  const ev = state.sessionRecords[state.activeStudentId]?.evaluation;
  if (ev) downloadStudentHtml(ev);
});

if (els.schoolYearSelect) {
  els.schoolYearSelect.addEventListener('change', async () => {
    const targetYear = els.schoolYearSelect.value;
    state.selectedSchoolYear = targetYear;
    state.classes = [];
    state.selectedClassId = null;
    state.sessionRecords = {};
    state.activeStudentId = null;
    state.pendingStudent = null;
    state.lastSavedSnapshot = null;
    state.modalSaveState = 'idle';
    state.modalSaveMessage = '';
    state.modalConflictData = null;
    stopSlidePreviewPolling();
    renderModalSaveBar();
    els.modal.classList.add('hidden');
    els.rosterSection.classList.add('hidden');
    els.rosterTbody.innerHTML = '';
    renderClassSelector();
    setStatus(`Tanév betöltése (${targetYear})…`);
    try {
      const clsRes = await fetch(`/api/classes?schoolYear=${encodeURIComponent(targetYear)}`).then((r) => r.json());
      if (state.selectedSchoolYear !== targetYear) return;
      state.classes = clsRes.classes || [];
      syncSelectionsForGrade();
      renderClassSelector();
      if (state.selectedClassId) {
        await loadCurrentSession();
      }
      if (state.selectedSchoolYear !== targetYear) return;
      setStatus(
        state.classes.length > 0
          ? `Aktív tanév: ${targetYear}`
          : `Aktív tanév: ${targetYear} (ehhez a tanévhez még nincs betöltött osztálynévsor)`
      );
    } catch (err) {
      if (state.selectedSchoolYear !== targetYear) return;
      setStatus(`Nem sikerült betölteni a(z) ${targetYear} tanév osztályait.`, true);
    }
  });
}

fetch('/api/health')
  .then((r) => r.json())
  .then((d) => {
    const verEl = document.getElementById('help-app-version');
    if (verEl && d && d.version) verEl.textContent = d.version;
  })
  .catch(() => {});

init();
