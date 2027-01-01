const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

// Minden tárolási és HTTP-teszt teljesen elszigetelt, szintetikus ideiglenes adatmappában fut
const TEST_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'dolgozat-javito-test-'));
process.env.APP_DATA_DIR = TEST_DATA_DIR;

const JSZip = require('jszip');
const ExcelJS = require('exceljs');

const { getAllRubrics, getRubricById, getRubricEtalon } = require('../src/rubrics');
const { calculateGrade, buildThresholds, isPercentFormat, hasTwoDecimals, isDottedStyle, hasCustomUnit, isCurrencyFt } = require('../src/evaluator/helpers');
const { evaluateTxtDocument } = require('../src/evaluator/txtEngine');
const { evaluateWordDocument } = require('../src/evaluator/wordEngine');
const { evaluatePptxDocument } = require('../src/evaluator/pptxEngine');
const { renderPptxSlidePreviews } = require('../src/evaluator/pptxPreview');
const { evaluateZipFolderSubmission } = require('../src/evaluator/zipFolderEngine');
const { parseDocx } = require('../src/evaluator/wordHelpers');
const { evaluateWorkbook } = require('../src/evaluator/engine');
const { generateSummaryHtml } = require('../src/evaluator/summaryExporter');
const { generateStudentHtml } = require('../src/evaluator/reportGenerator');
const classStore = require('../src/storage/classStore');
const sessionStore = require('../src/storage/sessionStore');
const { app } = require('../server');

const ROOT = path.join(__dirname, '..');

async function testGradeThresholdsConsistency() {
  let checkedPoints = 0;
  for (const r of getAllRubrics()) {
    const thresholds = buildThresholds(r.maxScore);
    for (let s = 0; s <= r.maxScore; s++) {
      const { grade } = calculateGrade(s, r.maxScore);
      const band = thresholds.find((t) => s >= t.min && s <= t.max);
      assert(band, `Hiányzó pontsáv: ${r.id} ${s}/${r.maxScore}`);
      assert.strictEqual(band.grade, grade, `Jegyeltérés: ${r.id} ${s}/${r.maxScore} (motor=${grade}, sáv=${band.grade})`);
      checkedPoints += 1;
    }
  }
  console.log(`PASS [P-01] Ponthatár-egyezőség: ${checkedPoints} pontérték ellenőrizve, 0 eltérés.`);
}

async function testAllEtalons() {
  const etalons = [
    ['5_02_ppt_gyakorlat_1', 'src/etalon/5_02_ppt_gyakorlat_1/Megoldás.pptx', 'Képeket kísérő szövegek.pptx', 23],
    ['5_03_ppt_gyakorlat_2', 'src/etalon/5_03_ppt_gyakorlat_2/Megoldás.pptx', 'Gyakorlati feladat.pptx', 46],
    ['5_04_ppt_temazaro', 'src/etalon/5_04_ppt_temazaro/Megoldás.pptx', 'A szabadság madarai.pptx', 62],
    ['6_01_jegyzettomb', 'src/etalon/6_01_jegyzettomb/Megoldás.txt', 'Szövegszerkesztés teszt.txt', 17],
    ['6_02_betu_bekezdes', 'src/etalon/6_02_betu_bekezdes/Megoldás.docx', 'Betű- és bekezdésformázások.docx', 64],
    ['6_03_csillagasz', 'src/etalon/6_03_csillagasz/Megoldás.docx', 'Csillagászszakkör.docx', 28],
    ['6_04_ludas_patika', 'src/etalon/6_04_ludas_patika/Megoldás.docx', 'Lúdas Patika.docx', 72],
    ['7_01_word_ismetles', 'src/etalon/7_01_word_ismetles/Megoldás.docx', 'Word ismétlés dolgozat.docx', 46],
    ['7_02_tablazatok', 'src/etalon/7_02_tablazatok/MEGOLDÁS.docx', '2. gyakorlati feladat.docx', 46],
    ['7_03_tablazat_tabulator', 'src/etalon/7_03_tablazat_tabulator/Megoldás.docx', 'Táblázatok, tabulátorok.docx', 52],
    ['7_03_tablazat_tabulator', 'src/etalon/7_03_tablazat_tabulator/Megoldás2.docx', 'Táblázatok, tabulátorok.docx', 52],
    ['7_04_naprendszer_tz', 'src/etalon/7_04_naprendszer_tz/Megoldás.docx', 'Naprendszer és a nap.docx', 107],
    ['01_arosszehasonlitas', 'src/etalon/01_arosszehasonlitas/MEGOLDÁS - 01 Gyakorlati jegy.xlsx', 'Árösszehasonlítás.xlsx', 122],
    ['02_ki_mit_tud', 'src/etalon/02_ki_mit_tud/MEGOLDÁS - 02 Gyakorlati jegy.xlsx', 'Ki mit tud.xlsx', 164],
    ['03_szallodai_nyilvantartas', 'src/etalon/03_szallodai_nyilvantartas/MEGOLDÁS - 03 Gyakorlati jegy.xlsx', 'Szállodai nyilvántartás.xlsx', 143],
    ['04_temazaro', 'src/etalon/04_temazaro/MEGOLDÁS - Témazáró dolgozat.xlsx', '2026-27 Témazáró Excel Teszt Elek.xlsx', 254],
  ];
  const cards = Object.fromEntries(getAllRubrics().map((r) => [r.id, r.maxScore]));
  for (const [id, relPath, fn, expectedScore] of etalons) {
    const rubric = getRubricById(id);
    const buf = fs.readFileSync(path.join(ROOT, relPath));
    let ev;
    if (rubric.fileType === 'txt') ev = await evaluateTxtDocument(buf, fn, 'Teszt', rubric);
    else if (rubric.fileType === 'docx') ev = await evaluateWordDocument(buf, fn, 'Teszt', rubric);
    else if (rubric.fileType === 'pptx') ev = await evaluatePptxDocument(buf, fn, 'Teszt', rubric, { skipPreview: true });
    else ev = await evaluateWorkbook(buf, fn, 'Teszt', rubric);

    assert.strictEqual(ev.maxScore, cards[id], `Maximum eltérés (${id}): motor=${ev.maxScore}, kártya=${cards[id]}`);
    assert.strictEqual(ev.score, expectedScore, `Etalon pontszám eltérés (${id} / ${relPath}): ${ev.score} != ${expectedScore}`);
  }
  console.log(`PASS [Etalonok] Mind a(z) ${etalons.length} etalonmegoldás és kártya-maximum rendben.`);
}

async function testEmptyWordStability() {
  const base = fs.readFileSync(path.join(ROOT, 'src/etalon/6_02_betu_bekezdes/Megoldás.docx'));
  const zip = await JSZip.loadAsync(base);
  zip.file(
    'word/document.xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p/></w:body></w:document>'
  );
  const emptyDocx = await zip.generateAsync({ type: 'nodebuffer' });

  for (const r of getAllRubrics().filter((x) => x.fileType === 'docx')) {
    const ev = await evaluateWordDocument(emptyDocx, 'ures.docx', 'Teszt', getRubricById(r.id));
    assert(Number.isFinite(ev.score) && Number.isFinite(ev.maxScore) && Number.isFinite(ev.percent), `NaN/Infinity hiba: ${r.id}`);
    assert.strictEqual(ev.maxScore, r.maxScore, `Üres Word maximum elcsúszott: ${r.id} (${ev.maxScore} != ${r.maxScore})`);
  }
  console.log('PASS [P-03] Üres Word dokumentum minden Word rubrikán stabil maximumot ad.');
}

async function testExcelIfBoundaryAndLiterals() {
  const r02 = getRubricById('02_ki_mit_tud');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(fs.readFileSync(path.join(ROOT, 'src/etalon/02_ki_mit_tud/MEGOLDÁS - 02 Gyakorlati jegy.xlsx')));

  const evalG5 = async (formula) => {
    wb.worksheets[0].getCell('G5').value = { formula, result: 'továbbjutott' };
    const ev = await evaluateWorkbook(await wb.xlsx.writeBuffer(), 'Ki mit tud.xlsx', 'Teszt', r02);
    return ev.items.find((i) => i.id === 13).score;
  };

  assert.strictEqual(await evalG5('IF(F5>=6,"továbbjutott","nem jutott tovább")'), 15, '>=6 pontos ágakkal 15/15');
  assert.strictEqual(await evalG5('IF(F5<6,"nem jutott tovább","továbbjutott")'), 15, '<6 inverz ágakkal 15/15');
  assert.strictEqual(await evalG5('IF(F5>6,"továbbjutott","nem jutott tovább")'), 14, '>6 hibás operátor 14/15');
  assert.strictEqual(await evalG5('IF(F5>=6,"továbbjutott?","nem jutott tovább")'), 14, 'kérdőjeles ágszöveg 14/15');
  console.log('PASS [X-01] Excel HA határérték és pontos ágszöveg-ellenőrzés rendben.');
}

async function testExcelFormulaStructureAndOrder() {
  // 1. Szállodai nyilvántartás: osztás, kivonás sorrendje és kommutatív szorzás
  const r03 = getRubricById('03_szallodai_nyilvantartas');
  const buf03 = fs.readFileSync(path.join(ROOT, 'src/etalon/03_szallodai_nyilvantartas/MEGOLDÁS - 03 Gyakorlati jegy.xlsx'));

  const eval03 = async (cellAddr, formula, itemId) => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf03);
    wb.worksheets[0].getCell(cellAddr).value = { formula, result: 1 };
    const ev = await evaluateWorkbook(await wb.xlsx.writeBuffer(), 'Szállodai nyilvántartás.xlsx', 'Teszt', r03);
    return ev.items.find((i) => i.id === itemId).score;
  };

  assert.strictEqual(await eval03('I6', 'H6/$H$3', 14), 30, 'Helyes osztás H6/$H$3: 30/30');
  assert.strictEqual(await eval03('I6', '$H$3/H6', 14), 29, 'Fordított osztás $H$3/H6 nem kaphat képletpontot: 29/30');
  assert.strictEqual(await eval03('I6', 'H6/$H$3+1', 14), 29, 'Extra tag az osztásban nem kaphat képletpontot: 29/30');
  assert.strictEqual(await eval03('D6', 'C6-B6', 9), 20, 'Helyes kivonás C6-B6: 20/20');
  assert.strictEqual(await eval03('D6', 'B6-C6', 9), 19, 'Fordított kivonás B6-C6 nem kaphat pontot: 19/20');
  assert.strictEqual(await eval03('E6', '$D$3*D6', 10), 20, 'Kommutatív szorzás $D$3*D6 elfogadva: 20/20');

  // 2. Témazáró: sub_and_mul (I25)
  const r04 = getRubricById('04_temazaro');
  const buf04 = fs.readFileSync(path.join(ROOT, 'src/etalon/04_temazaro/MEGOLDÁS - Témazáró dolgozat.xlsx'));
  const eval04 = async (cellAddr, formula, itemId) => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf04);
    wb.worksheets[0].getCell(cellAddr).value = { formula, result: 1 };
    const ev = await evaluateWorkbook(await wb.xlsx.writeBuffer(), '2026-27 Témazáró Excel Teszt Elek.xlsx', 'Teszt', r04);
    return ev.items.find((i) => i.id === itemId).score;
  };

  assert.strictEqual(await eval04('I25', 'G25*(1-H25)', 37), 14, 'G25*(1-H25) elfogadva: 14/14');
  assert.strictEqual(await eval04('I25', 'G25*H25-G25', 37), 13, 'Fordított kivonás G25*H25-G25 csak részpont (13/14)');

  // 3. Ki mit tud: SUM, AVERAGE, MIN, MAX, COUNTIF argumentum-ellenőrzés
  const r02 = getRubricById('02_ki_mit_tud');
  const buf02 = fs.readFileSync(path.join(ROOT, 'src/etalon/02_ki_mit_tud/MEGOLDÁS - 02 Gyakorlati jegy.xlsx'));
  const eval02 = async (cellAddr, formula, itemId) => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf02);
    wb.worksheets[0].getCell(cellAddr).value = { formula, result: 1 };
    const ev = await evaluateWorkbook(await wb.xlsx.writeBuffer(), 'Ki mit tud.xlsx', 'Teszt', r02);
    return ev.items.find((i) => i.id === itemId).score;
  };

  assert.strictEqual(await eval02('E5', 'SUM(A1:A2)+B5:D5', 11), 13, 'Külső tagos SUM elutasítva (13/15)');
  assert.strictEqual(await eval02('E5', 'SUM(B5:D5,A1)', 11), 14, 'Extra argumentumos SUM tartománypontja elutasítva (14/15)');
  assert.strictEqual(await eval02('F5', 'AVERAGE(A1:A2)+B5:D5', 12), 13, 'Külső tagos AVERAGE elutasítva (13/15)');
  assert.strictEqual(await eval02('D13', 'MIN(B5:D9,E5)', 23), 5, 'Extra argumentumos MIN elutasítva (5/6)');
  assert.strictEqual(await eval02('D14', 'MAX(B5:D9)+1', 23), 4, 'Külső tagos MAX elutasítva (4/6)');
  assert.strictEqual(await eval02('D17', 'COUNTIF(4,B5:D9)', 27), 1, 'Felcserélt argumentumú COUNTIF elutasítva (1/3)');
  assert.strictEqual(await eval02('D17', 'COUNTIF(A1:A2,4)+B5:D9', 27), 1, 'Külső tagos COUNTIF elutasítva (1/3)');
  console.log('PASS [X-02] Excel osztás/kivonás sorrend és függvény-argumentum ellenőrzés rendben.');
}

async function testTxtStrictness() {
  const r601 = getRubricById('6_01_jegyzettomb');
  const perfect = fs.readFileSync(path.join(ROOT, 'src/etalon/6_01_jegyzettomb/Megoldás.txt'), 'utf8');
  const evExtra = await evaluateTxtDocument(Buffer.from("Dob'bele, itt van a motorcsónak,\r\n" + perfect, 'utf8'), 'Szövegszerkesztés teszt.txt', 'Teszt', r601);
  assert.strictEqual(evExtra.score, 14, '4x beillesztésnél levonás és az üres sor sem a 4. sor után áll (14/17)');
  const evAccent = await evaluateTxtDocument(Buffer.from(perfect.replace(/motorcsónak/g, 'motorcsonak'), 'utf8'), 'Szövegszerkesztés teszt.txt', 'Teszt', r601);
  assert.strictEqual(evAccent.score, 11, 'ékezethibás motorcsonak szigorú elutasítás (11/17)');

  // T-01: Üres sor a versszak közepén (nem a versszakhatáron) → elválasztás 0/1 pont
  const lines = perfect.trim().split(/\r?\n/).filter((l) => l.trim() !== '');
  const midBlankText = [...lines.slice(0, 2), '', ...lines.slice(2)].join('\r\n');
  const evMidBlank = await evaluateTxtDocument(Buffer.from(midBlankText, 'utf8'), 'Szövegszerkesztés teszt.txt', 'Teszt', r601);
  const item3Checks = evMidBlank.items.find((i) => i.id === 3).checks;
  const blankCheck = item3Checks.find((c) => c.label.includes('Üres sor'));
  assert.strictEqual(blankCheck.score, 0, 'Versszak közepén lévő üres sor 0/1 pont (T-01)');

  // T-02: 3 helyes motorcsónak + 1 extra hibás motorcsonak → szócsere 2/3 pont (levonás)
  const evExtraTypo = await evaluateTxtDocument(Buffer.from(perfect + '\r\nmotorcsonak', 'utf8'), 'Szövegszerkesztés teszt.txt', 'Teszt', r601);
  assert.strictEqual(evExtraTypo.items.find((i) => i.id === 6).score, 2, 'Extra hibás motorcsonak levonást ad a szócserére (2/3, T-02)');

  // T-01 szigorítás: idő előtt megismételt zárósor (2. sor) utáni üres sor → 0/1 pont (csak a 4. sor után jó!)
  const earlyClose = "Dob'bele, itt van a motorcsónak,\r\nMinden áldott reggel!\r\n\r\nDob'bele, itt van a motorcsónak,\r\nDob'bele, itt van a motorcsónak,\r\nMinden áldott reggel!";
  const evEarlyClose = await evaluateTxtDocument(Buffer.from(earlyClose, 'utf8'), 'Szövegszerkesztés teszt.txt', 'Teszt', r601);
  assert.strictEqual(evEarlyClose.items.find((i) => i.id === 3).checks.find((c) => c.label.includes('Üres sor')).score, 0, '2. sor utáni üres sor 0/1 pont');

  // T-02 szigorítás: rossz versszakban lévő 3× motorcsónak → 0/3 pont
  const wrongPlace = "Dob'bele, itt van a hajó,\r\nDob'bele, itt van a hajó,\r\nDob'bele, itt van a hajó,\r\nMinden áldott reggel!\r\n\r\nmotorcsónak\r\nmotorcsónak\r\nmotorcsónak\r\nMinden áldott reggel!";
  const evWrongPlace = await evaluateTxtDocument(Buffer.from(wrongPlace, 'utf8'), 'Szövegszerkesztés teszt.txt', 'Teszt', r601);
  assert.strictEqual(evWrongPlace.items.find((i) => i.id === 6).score, 0, 'Rossz versszakba írt 3× motorcsónak 0/3 pont');

  console.log('PASS [TXT, T-01, T-02] 6/01 szigorúsági, versszakhatár- és szócsere-tesztek rendben.');
}

async function testRubricVersions() {
  for (const r of getAllRubrics()) {
    assert(r.rubricVersion && r.rubricVersion.length > 0, `Hiányzó rubricVersion: ${r.id}`);
  }
  const evTxt = await evaluateTxtDocument(
    fs.readFileSync(path.join(ROOT, 'src/etalon/6_01_jegyzettomb/Megoldás.txt')),
    'Szövegszerkesztés teszt.txt',
    'Teszt',
    getRubricById('6_01_jegyzettomb')
  );
  assert.strictEqual(evTxt.rubricVersion, '2026.3');
  console.log('PASS [A-01] Rubrika-verziózás (2026.2 / 6_01: 2026.3) minden rubrikán és értékelésen jelen van.');
}

async function testDuplicateStudentNamesAndSummary() {
  // Szintetikus KRÉTA-export két azonos nevű tanulóval
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Tanulók');
  ws.addRow(['Neve', 'B', 'C', 'D', 'E', 'F', 'Osztály']);
  ws.addRow(['NAGY BENCE', '', '', '', '', '', '6.a']);
  ws.addRow(['NAGY BENCE', '', '', '', '', '', '6.a']);
  const buf = await wb.xlsx.writeBuffer();
  const imported = await classStore.parseKretaExportBuffer(buf, '6-8');
  assert.strictEqual(imported.length, 1);
  assert.strictEqual(imported[0].students.length, 2, 'Két azonos nevű tanuló megmaradt');
  const [s1, s2] = imported[0].students;
  assert.notStrictEqual(s1.id, s2.id, 'Két azonos nevű tanuló eltérő stabil ID-t kapott');

  // Csak az első ad be dolgozatot → összesítő pontosan 1/2 főt és 1 badge-ok sort mutasson
  const html = generateSummaryHtml(
    [{
      studentId: s1.id,
      studentName: s1.name,
      rubricTitle: 'Teszt dolgozat',
      score: 17,
      maxScore: 17,
      percent: 100,
      grade: 5,
      items: [{ id: 1, title: 'Tétel', score: 17, max: 17 }],
    }],
    { className: '6.a', rosterStudents: [s1, s2], rubricTitle: 'Teszt dolgozat' }
  );
  assert(html.includes('1 / 2 fő'), 'Összesítő pontosan 1 / 2 főt mutat');
  const okBadges = (html.match(/class="badge badge-ok"/g) || []).length;
  assert.strictEqual(okBadges, 1, 'Csak 1 tanuló szerepel Kiértékelve jelvénnyel');

  // U-03: Felcserélt tételsorrendnél item.id alapján párosít (100% és 0%, nem 50% és 50%) + eltérő rubricVersion jelzése
  const reorderedHtml = generateSummaryHtml(
    [
      {
        studentId: s1.id,
        studentName: s1.name,
        rubricTitle: 'Teszt',
        rubricVersion: '2026.2',
        score: 2,
        maxScore: 4,
        percent: 50,
        grade: 2,
        items: [
          { id: 1, title: 'Első tétel', score: 2, max: 2 },
          { id: 2, title: 'Második tétel', score: 0, max: 2 },
        ],
      },
      {
        studentId: s2.id,
        studentName: s2.name,
        rubricTitle: 'Teszt',
        rubricVersion: 'legacy',
        score: 2,
        maxScore: 4,
        percent: 50,
        grade: 2,
        items: [
          { id: 2, title: 'Második tétel', score: 0, max: 2 },
          { id: 1, title: 'Első tétel', score: 2, max: 2 },
        ],
      },
    ],
    { className: '6.a', rosterStudents: [s1, s2], rubricTitle: 'Teszt' }
  );
  assert(reorderedHtml.includes('Első tétel') && reorderedHtml.includes('<strong>100%</strong>'), '1. tétel átlaga 100%');
  assert(reorderedHtml.includes('Második tétel') && reorderedHtml.includes('<strong>0%</strong>'), '2. tétel átlaga 0%');
  assert(!reorderedHtml.includes('<strong>50%</strong>'), 'Felcserélt sorrend nem torzítja 50%-ra');
  assert(reorderedHtml.includes('eltérő rubrikaverziók'), 'Eltérő rubricVersion esetén figyelmeztetés jelenik meg');

  console.log('PASS [D-05, U-03] Azonos nevű tanulók stabil azonosítása és ID-alapú összesítő rendben.');
}

async function testSchoolYearIsolationAndCorruptionBackup() {
  const testClassId = '__test_sy_cls__';
  const testRubricId = '6_01_jegyzettomb';
  const sessionsDir = path.join(TEST_DATA_DIR, 'sessions');

  sessionStore.setStudentEvaluation(testClassId, testRubricId, 'stu_1', { score: 17, maxScore: 17, items: [] }, '2026-2027');
  const s26 = sessionStore.loadSession(testClassId, testRubricId, '2026-2027');
  const s27 = sessionStore.loadSession(testClassId, testRubricId, '2027-2028');
  assert(s26.records.stu_1, '2026-2027 tanév tartalmazza a rekordot');
  assert.strictEqual(Object.keys(s27.records).length, 0, '2027-2028 tanév üres (elkülönített)');

  // Sérült JSON → hiba + .corrupt.*.bak mentés + visszaállítás
  const targetFile = path.join(sessionsDir, `2026-2027__${testClassId}__${testRubricId}.json`);
  const validBackup = fs.readFileSync(targetFile, 'utf8');
  fs.writeFileSync(targetFile, '{ hibás json', 'utf8');
  let threw = false;
  try {
    sessionStore.loadSession(testClassId, testRubricId, '2026-2027');
  } catch (err) {
    threw = /Sérült a munkamenet-fájl/.test(err.message);
  }
  assert(threw, 'Sérült JSON hibát dobott');
  const bakFiles = fs.readdirSync(sessionsDir).filter((f) => f.includes(testClassId) && f.includes('.corrupt.'));
  assert(bakFiles.length >= 1, 'Biztonsági másolat (.corrupt.*.bak) létrejött');

  // Helyreállítás
  fs.writeFileSync(targetFile, validBackup, 'utf8');
  const restored = sessionStore.loadSession(testClassId, testRubricId, '2026-2027');
  assert.strictEqual(restored.records.stu_1.evaluation.score, 17, 'Helyreállítás után újra olvasható');

  // Osztálynévsorok tanévenkénti elkülönítése
  const curSy = sessionStore.getCurrentSchoolYear();
  const [curStart] = curSy.split('-').map((n) => parseInt(n, 10));
  const prevSy = `${curStart - 1}-${curStart}`;
  const nextSy = `${curStart + 1}-${curStart + 2}`;
  classStore.upsertClass({ name: '5.t', studentNames: ['Aktuális Diák'], schoolYear: curSy });
  assert(classStore.loadClasses(curSy).some((c) => c.name === '5.t'), 'Aktuális tanévben megvan a felvett osztály');
  assert.strictEqual((await classStore.initClassesFromDefaultKretaIfNeeded(prevSy)).length, 0, 'Korábbi tanévben üres a névsor (nincs automatikus áthozás)');
  assert.strictEqual((await classStore.initClassesFromDefaultKretaIfNeeded(nextSy)).length, 0, 'Következő tanévben üres a névsor (nincs automatikus áthozás)');
  classStore.upsertClass({ name: '5.j', studentNames: ['Jövőbeli Diák'], schoolYear: nextSy });
  assert(classStore.loadClasses(nextSy).some((c) => c.name === '5.j') && !classStore.loadClasses(nextSy).some((c) => c.name === '5.t'), 'Következő tanév csak saját névsorát tartalmazza');
  assert(!classStore.loadClasses(curSy).some((c) => c.name === '5.j'), 'Aktuális tanév névsora érintetlen marad');

  // Régi, tanév nélküli classes.json (2025 őszi dátummal) automatikus migrációja a saját 2025-2026 tanévébe
  const legacyFile = path.join(TEST_DATA_DIR, 'classes.json');
  const legacyMigratedTarget = path.join(TEST_DATA_DIR, 'classes__2025-2026.json');
  if (fs.existsSync(legacyMigratedTarget)) fs.unlinkSync(legacyMigratedTarget);
  fs.writeFileSync(
    legacyFile,
    JSON.stringify({
      updatedAt: '2025-10-15T10:00:00.000Z',
      classes: [{ id: 'cls_old_5a', name: '5.a', students: [{ id: 'stu_old_1', name: 'Tavalyi Diák' }] }],
    }, null, 2),
    'utf8'
  );
  const loadedOld = classStore.loadClasses('2025-2026');
  assert(loadedOld.some((c) => c.id === 'cls_old_5a'), '2025 őszi legacy classes.json a 2025-2026 tanévhez került');
  assert(!classStore.loadClasses('2026-2027').some((c) => c.id === 'cls_old_5a'), '2025 őszi legacy classes.json nem szivárog át a 2026-2027 tanévbe');
  assert(fs.existsSync(legacyMigratedTarget), 'Migráció létrehozta a classes__2025-2026.json fájlt');
  // Sérült régi classes.json (más évre dátumozva) nem blokkolhatja a már ép classes__2025-2026.json olvasását
  fs.writeFileSync(legacyFile, '{ sérült json', 'utf8');
  const d2023 = new Date('2023-10-10T10:00:00.000Z');
  fs.utimesSync(legacyFile, d2023, d2023);
  assert(classStore.loadClasses('2025-2026').some((c) => c.id === 'cls_old_5a'), 'Ép classes__2025-2026.json sérült legacy classes.json mellett is olvasható');
  fs.unlinkSync(legacyFile);
  console.log('PASS [D-06, D-02] Tanév-elkülönítés (munkamenet + névsor) és sérült JSON biztonsági másolat/helyreállítás rendben.');
}

async function testWordImagesStylesAndMissingParagraphs() {
  // W-03: Felcserélt képek a 6/04 Lúdas Patika etalonban
  const base604 = fs.readFileSync(path.join(ROOT, 'src/etalon/6_04_ludas_patika/Megoldás.docx'));
  const zip604 = await JSZip.loadAsync(base604);
  const docXml = await zip604.file('word/document.xml').async('string');
  const embeds = [...docXml.matchAll(/r:embed="(rId\d+)"/g)].map((m) => m[1]);
  assert(embeds.length >= 2, '6/04 legalább 2 beágyazott képet tartalmaz');
  const swappedXml = docXml
    .replace(`r:embed="${embeds[0]}"`, 'r:embed="__SWAP_TMP__"')
    .replace(`r:embed="${embeds[1]}"`, `r:embed="${embeds[0]}"`)
    .replace('r:embed="__SWAP_TMP__"', `r:embed="${embeds[1]}"`);
  zip604.file('word/document.xml', swappedXml);
  const swappedBuf = await zip604.generateAsync({ type: 'nodebuffer' });
  const evSwapped = await evaluateWordDocument(swappedBuf, 'Lúdas Patika.docx', 'Teszt', getRubricById('6_04_ludas_patika'));
  assert(evSwapped.score <= 70, `Felcserélt képek nem kaphatják meg a correctMedia pontokat (kapott: ${evSwapped.score}/72)`);

  // W-01: Örökölt stílus (basedOn -> Normal)
  const zipStyle = new JSZip();
  zipStyle.file('word/styles.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
    <w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:style w:type="paragraph" w:styleId="Normal"><w:name w:val="Normal"/><w:rPr><w:rFonts w:ascii="Arial"/><w:sz w:val="28"/></w:rPr></w:style>
      <w:style w:type="paragraph" w:styleId="CustomChild"><w:name w:val="CustomChild"/><w:basedOn w:val="Normal"/><w:pPr><w:jc w:val="center"/></w:pPr></w:style>
    </w:styles>`);
  zipStyle.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
    <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:body><w:p><w:pPr><w:pStyle w:val="CustomChild"/></w:pPr><w:r><w:t>Teszt</w:t></w:r></w:p></w:body>
    </w:document>`);
  const parsedStyle = await parseDocx(await zipStyle.generateAsync({ type: 'nodebuffer' }));
  assert.strictEqual(parsedStyle.paragraphs[0].runs[0].font, 'Arial', 'Örökölt betűtípus feloldva');
  assert.strictEqual(parsedStyle.paragraphs[0].runs[0].sizePt, 14, 'Örökölt betűméret feloldva');
  assert.strictEqual(parsedStyle.paragraphs[0].jc, 'center', 'Stílus igazítás feloldva');
  console.log('PASS [W-03, W-01, W-02] Word kép-r:embed azonosítás és örökölt stíluskezelés rendben.');
}

async function testWordTabsTocPageAndCaptions() {
  // W-06: 7/03-ban 0 cm pozíciójú pontvonalas tabulátor nem ér pontot
  const r703 = getRubricById('7_03_tablazat_tabulator');
  const zip703 = await JSZip.loadAsync(fs.readFileSync(path.join(ROOT, 'src/etalon/7_03_tablazat_tabulator/Megoldás.docx')));
  let xml703 = await zip703.file('word/document.xml').async('string');
  // Az első 3 pontvonalas tabulátor pozícióját (Azonosító anyagok) 0-ra állítjuk
  let replaced = 0;
  xml703 = xml703.replace(/w:leader="dot"\s+w:pos="\d+"/g, (m) => {
    if (replaced < 3) {
      replaced += 1;
      return 'w:leader="dot" w:pos="0"';
    }
    return m;
  });
  zip703.file('word/document.xml', xml703);
  const ev703Zero = await evaluateWordDocument(await zip703.generateAsync({ type: 'nodebuffer' }), 'Táblázatok, tabulátorok.docx', 'Teszt', r703);
  assert.strictEqual(ev703Zero.items.find((i) => i.id === 7).score, 0, '0 cm pozíciójú pontvonalas tabulátor 0/6 pont');

  // W-06: Két táblázatcímke (Mennyiség <-> Tömeg) felcserélése → 6. tétel 7/9
  const zip703Swap = await JSZip.loadAsync(fs.readFileSync(path.join(ROOT, 'src/etalon/7_03_tablazat_tabulator/Megoldás.docx')));
  let xml703Swap = await zip703Swap.file('word/document.xml').async('string');
  xml703Swap = xml703Swap
    .replace('Mennyiség:', '__TMP_LABEL__')
    .replace('Tömeg:', 'Mennyiség:')
    .replace('__TMP_LABEL__', 'Tömeg:');
  zip703Swap.file('word/document.xml', xml703Swap);
  const ev703Swap = await evaluateWordDocument(await zip703Swap.generateAsync({ type: 'nodebuffer' }), 'Táblázatok, tabulátorok.docx', 'Teszt', r703);
  assert.strictEqual(ev703Swap.items.find((i) => i.id === 6).score, 7, 'Két táblázatcímke felcserélésekor 7/9 pont');

  // W-07: 7/04 valódi TOC mező, valódi PAGE mező és pontos képaláírás
  const r704 = getRubricById('7_04_naprendszer_tz');
  const base704 = fs.readFileSync(path.join(ROOT, 'src/etalon/7_04_naprendszer_tz/Megoldás.docx'));

  // 1) Valódi TOC mező eltávolítása + sima "TOC" szöveg → 8. tétel 1/3 (csak a cím marad)
  const zipNoToc = await JSZip.loadAsync(base704);
  let docNoToc = await zipNoToc.file('word/document.xml').async('string');
  docNoToc = docNoToc
    .replace(/<w:instrText[^>]*>[^<]*\bTOC\b[^<]*<\/w:instrText>/gi, '<w:t>TOC</w:t>')
    .replace(/Table of Contents/gi, 'PlainText');
  zipNoToc.file('word/document.xml', docNoToc);
  const evNoToc = await evaluateWordDocument(await zipNoToc.generateAsync({ type: 'nodebuffer' }), 'Naprendszer és a nap.docx', 'Teszt', r704);
  assert.strictEqual(evNoToc.items.find((i) => i.id === 8).score, 1, 'Sima TOC szöveg valódi mező nélkül nem ér TOC pontot (1/3)');

  // 2) Valódi PAGE mező lecserélése sima "PAGE" szövegre a láblécekben → 5. tétel 4/6
  const zipNoPage = await JSZip.loadAsync(base704);
  for (const f of ['word/footer1.xml', 'word/footer2.xml']) {
    if (zipNoPage.file(f)) {
      const fx = await zipNoPage.file(f).async('string');
      zipNoPage.file(f, fx.replace(/<w:instrText[^>]*>[^<]*\bPAGE\b[^<]*<\/w:instrText>/gi, '<w:t>PAGE</w:t>'));
    }
  }
  const evNoPage = await evaluateWordDocument(await zipNoPage.generateAsync({ type: 'nodebuffer' }), 'Naprendszer és a nap.docx', 'Teszt', r704);
  assert.strictEqual(evNoPage.items.find((i) => i.id === 5).score, 4, 'Sima PAGE szöveg valódi mező nélkül nem ér oldalszám-pontot (4/6)');

  // 3) "4. ábra A Nap" felirat eltávolítása → a törzsszövegben lévő "A Naprendszer..." nem ad hamis pozitív pontot (38/40)
  const zipNoCap = await JSZip.loadAsync(base704);
  let docNoCap = await zipNoCap.file('word/document.xml').async('string');
  docNoCap = docNoCap.replace(/<w:txbxContent>([\s\S]*?)<\/w:txbxContent>/gi, (whole, inner) => {
    const plain = [...inner.matchAll(/<w:t[^>]*>([\s\S]*?)<\/w:t>/g)].map((m) => m[1]).join('').trim();
    return /^4\.\s*ábra\s*A Nap$/i.test(plain) ? '<w:txbxContent></w:txbxContent>' : whole;
  });
  zipNoCap.file('word/document.xml', docNoCap);
  const evNoCap = await evaluateWordDocument(await zipNoCap.generateAsync({ type: 'nodebuffer' }), 'Naprendszer és a nap.docx', 'Teszt', r704);
  assert.strictEqual(evNoCap.items.find((i) => i.id === 6).score, 38, 'Hiányzó "A Nap" képfeliratnál a törzsszöveg nem ad hamis pontot (38/40)');

  // 4) Első két kép feliratának felcserélése → 6. tétel 36/40
  const zipSwapCap = await JSZip.loadAsync(base704);
  let docSwapCap = await zipSwapCap.file('word/document.xml').async('string');
  docSwapCap = docSwapCap
    .replace(/A tejútrendszer és a Nap/gi, '__TMP_CAP_1__')
    .replace(/A Nagybolygók sorrendje a Naptól távolodva/gi, 'A tejútrendszer és a Nap')
    .replace(/__TMP_CAP_1__/g, 'A Nagybolygók sorrendje a Naptól távolodva');
  zipSwapCap.file('word/document.xml', docSwapCap);
  const evSwapCap = await evaluateWordDocument(await zipSwapCap.generateAsync({ type: 'nodebuffer' }), 'Naprendszer és a nap.docx', 'Teszt', r704);
  assert.strictEqual(evSwapCap.items.find((i) => i.id === 6).score, 36, 'Első két kép feliratának felcserélésekor 36/40 pont');

  // 5) W-07: Két alakzat, ahol az effektus a Napról eltávolítva és csak a közvetlen mögötte lévő másik alakzaton szerepel → 10. tétel 3/4
  const zipTwoShapes = await JSZip.loadAsync(base704);
  let docTwoShapes = await zipTwoShapes.file('word/document.xml').async('string');
  docTwoShapes = docTwoShapes.replace(/<wps:wsp\b[^>]*>[\s\S]*?<\/wps:wsp>/gi, (whole) => {
    if (!/prst="sun"/i.test(whole)) return whole;
    const sunNoEff = whole.replace(/<a:effectLst\b[^>]*>[\s\S]*?<\/a:effectLst>/gi, '');
    const secondShapeWithEff = '<wps:wsp><wps:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:effectLst><a:outerShdw blurRad="76200"/></a:effectLst></wps:spPr></wps:wsp>';
    return `${sunNoEff}${secondShapeWithEff}`;
  });
  zipTwoShapes.file('word/document.xml', docTwoShapes);
  const evTwoShapes = await evaluateWordDocument(await zipTwoShapes.generateAsync({ type: 'nodebuffer' }), 'Naprendszer és a nap.docx', 'Teszt', r704);
  assert.strictEqual(evTwoShapes.items.find((i) => i.id === 10).score, 3, 'Másik alakzat effektusa nem ad pontot a Nap alakzatnak (3/4)');

  console.log('PASS [W-06, W-07] Word tabulátorpozíció, valódi TOC/PAGE mező, képaláírás és Nap alakzat rendben.');
}

async function testHttpApiAndRevisionConflict() {
  const { classObj: synthCls } = classStore.upsertClass({
    name: '6.teszt',
    studentNames: ['Teszt Elek'],
  });
  const synthStu = synthCls.students[0];
  const testRubricId = '6_01_jegyzettomb';

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  try {
    const port = server.address().port;
    const baseUrl = `http://127.0.0.1:${port}`;

    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.strictEqual(healthRes.status, 200);
    const health = await healthRes.json();
    assert.strictEqual(health.ok, true);

    const syRes = await fetch(`${baseUrl}/api/school-years`);
    assert.strictEqual(syRes.status, 200);
    const syData = await syRes.json();
    assert(syData.current && Array.isArray(syData.schoolYears) && syData.schoolYears.includes(syData.current), '/api/school-years visszaadja az aktuális tanévet és a listát');

    // D-03: Revízió-ütközés (409 Conflict) két párhuzamos fül szimulálásával
    const baseEval = {
      rubricId: testRubricId,
      rubricVersion: '2026.2',
      studentId: synthStu.id,
      studentName: synthStu.name,
      items: [{ id: 1, title: 'Tétel 1', score: 2, max: 2, overrideNote: '' }],
    };
    const saved = sessionStore.setStudentEvaluation(synthCls.id, testRubricId, synthStu.id, baseEval);
    const rev1 = saved.records[synthStu.id].revision;

    // 1. fül menti rev1 alapján → 200 és rev2 lesz
    const put1 = await fetch(`${baseUrl}/api/sessions/${synthCls.id}/${testRubricId}/student/${synthStu.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expectedRevision: rev1, evaluation: { items: [{ id: 1, score: 1, overrideNote: '1. fül' }] } }),
    });
    assert.strictEqual(put1.status, 200);
    const put1Data = await put1.json();
    assert.strictEqual(put1Data.revision, rev1 + 1);

    // 2. fül elavult rev1-gyel próbál menteni → 409 Conflict!
    const put2 = await fetch(`${baseUrl}/api/sessions/${synthCls.id}/${testRubricId}/student/${synthStu.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expectedRevision: rev1, evaluation: { items: [{ id: 1, score: 0, overrideNote: '2. fül' }] } }),
    });
    assert.strictEqual(put2.status, 409, 'Elavult revízióra HTTP 409 Conflict érkezik');
    const put2Data = await put2.json();
    assert.strictEqual(put2Data.code, 'REVISION_CONFLICT');
    assert.strictEqual(put2Data.serverEvaluation.score, 1, 'Az 1. fül mentése sértetlen maradt');

    // D-06: Korábbi tanév exportja (tanulói HTML és osztályösszesítő) a saját tanév pontját használja
    const syOld = '2025-2026';
    const syCur = '2026-2027';
    classStore.upsertClass({ id: synthCls.id, name: synthCls.name, studentNames: [synthStu.name], schoolYear: syOld });
    classStore.upsertClass({ id: synthCls.id, name: synthCls.name, studentNames: [synthStu.name], schoolYear: syCur });
    sessionStore.setStudentEvaluation(synthCls.id, testRubricId, synthStu.id, {
      rubricId: testRubricId,
      rubricVersion: '2026.2',
      rubricTitle: '01 – Jegyzettömb',
      studentId: synthStu.id,
      studentName: synthStu.name,
      filename: 'teszt.txt',
      items: [{ id: 1, title: 'Tétel', score: 7, max: 17, checks: [] }],
    }, syOld);
    sessionStore.setStudentEvaluation(synthCls.id, testRubricId, synthStu.id, {
      rubricId: testRubricId,
      rubricVersion: '2026.2',
      rubricTitle: '01 – Jegyzettömb',
      studentId: synthStu.id,
      studentName: synthStu.name,
      filename: 'teszt.txt',
      items: [{ id: 1, title: 'Tétel', score: 15, max: 17, checks: [] }],
    }, syCur);

    const htmlRes = await fetch(`${baseUrl}/api/report/html`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ classId: synthCls.id, rubricId: testRubricId, studentId: synthStu.id, schoolYear: syOld }),
    });
    assert.strictEqual(htmlRes.status, 200);
    const htmlBody = await htmlRes.text();
    assert(htmlBody.includes('7 / 17') || htmlBody.includes('7/17'), 'Korábbi tanév tanulói HTML-je 7/17 pontot tartalmaz');
    assert(!htmlBody.includes('15 / 17') && !htmlBody.includes('15/17'), 'Korábbi tanév tanulói HTML-je nem veszi át a 15/17 pontot');

    const sumRes = await fetch(`${baseUrl}/api/report/summary-html`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ classId: synthCls.id, rubricId: testRubricId, schoolYear: syOld }),
    });
    assert.strictEqual(sumRes.status, 200);
    const sumBody = await sumRes.text();
    assert(sumBody.includes('<strong>7</strong> / 17 p'), 'Korábbi tanév osztályösszesítője 7/17 pontot tartalmaz');
    assert(!sumBody.includes('<strong>15</strong> / 17 p'), 'Korábbi tanév osztályösszesítője nem veszi át a 15/17 pontot');

    console.log('PASS [D-03, D-06, O-04] HTTP API (/api/health), revízió-ütközés (409) és tanéves export teszt rendben.');

    // X-07 HTTP: Több nem egyező nevű munkalap esetén 422 SHEET_SELECTION_REQUIRED és NEM ment rekordot
    const r02 = getRubricById('02_ki_mit_tud');
    const wbAmbig = new ExcelJS.Workbook();
    wbAmbig.addWorksheet('Munka1');
    wbAmbig.addWorksheet('MasikLap');
    const ambigBuf = await wbAmbig.xlsx.writeBuffer();

    const fd1 = new FormData();
    fd1.append('file', new Blob([ambigBuf]), 'Ki mit tud.xlsx');
    fd1.append('studentId', synthStu.id);
    fd1.append('studentName', synthStu.name);
    const res422 = await fetch(`${baseUrl}/api/sessions/${synthCls.id}/${r02.id}/evaluate-student`, {
      method: 'POST',
      body: fd1,
    });
    assert.strictEqual(res422.status, 422, 'Több nem egyező munkalapra HTTP 422 érkezik');
    const data422 = await res422.json();
    assert.strictEqual(data422.code, 'SHEET_SELECTION_REQUIRED');
    assert.deepStrictEqual(data422.sheets, ['Munka1', 'MasikLap']);
    const after422 = sessionStore.loadSession(synthCls.id, r02.id);
    assert.strictEqual(after422.records[synthStu.id], undefined, '422 esetén nem mentődik értékelés');

    // Tanári választással (sheetName='MasikLap') lefut és mentődik
    const fd2 = new FormData();
    fd2.append('file', new Blob([ambigBuf]), 'Ki mit tud.xlsx');
    fd2.append('studentId', synthStu.id);
    fd2.append('studentName', synthStu.name);
    fd2.append('sheetName', 'MasikLap');
    const res200 = await fetch(`${baseUrl}/api/sessions/${synthCls.id}/${r02.id}/evaluate-student`, {
      method: 'POST',
      body: fd2,
    });
    assert.strictEqual(res200.status, 200);
    const data200 = await res200.json();
    assert.strictEqual(data200.evaluation.sheetName, 'MasikLap');
    console.log('PASS [X-07 HTTP] Több nem egyező munkalap 422-t ad mentés nélkül, tanári választással 200.');

    // T-04 & S-03: Tényleges fájltípus-ellenőrzés és ZIP-kibontáskorlát
    // 1) .txt dolgozathoz .txt-re átnevezett .xlsx → 400
    const fdFakeTxt = new FormData();
    fdFakeTxt.append('file', new Blob([ambigBuf]), 'Szövegszerkesztés teszt.txt');
    fdFakeTxt.append('studentId', synthStu.id);
    fdFakeTxt.append('studentName', synthStu.name);
    fdFakeTxt.append('forceOverwrite', 'true');
    const resFakeTxt = await fetch(`${baseUrl}/api/sessions/${synthCls.id}/6_01_jegyzettomb/evaluate-student`, {
      method: 'POST',
      body: fdFakeTxt,
    });
    assert.strictEqual(resFakeTxt.status, 400, 'Átnevezett ZIP/Office fájl .txt-ként elutasítva (400)');

    // 2) .xlsx dolgozathoz .xlsx-re átnevezett .docx → 400 (Word érkezett Excel helyett)
    const docxSample = fs.readFileSync(path.join(ROOT, 'src/etalon/6_02_betu_bekezdes/Megoldás.docx'));
    const fdFakeXlsx = new FormData();
    fdFakeXlsx.append('file', new Blob([docxSample]), 'Ki mit tud.xlsx');
    fdFakeXlsx.append('studentId', synthStu.id);
    fdFakeXlsx.append('studentName', synthStu.name);
    fdFakeXlsx.append('forceOverwrite', 'true');
    const resFakeXlsx = await fetch(`${baseUrl}/api/sessions/${synthCls.id}/${r02.id}/evaluate-student`, {
      method: 'POST',
      body: fdFakeXlsx,
    });
    assert.strictEqual(resFakeXlsx.status, 400, 'Átnevezett .docx Excel helyett elutasítva (400)');
    const fakeXlsxData = await resFakeXlsx.json();
    assert(/Word/.test(fakeXlsxData.error), 'Érthető hibaüzenet Word vs. Excel cserénél');

    // 3) Túl sok belső elemet (> 500) tartalmazó ZIP → 413 kibontáskorlát
    const bombZip = new JSZip();
    for (let i = 0; i < 505; i++) bombZip.file(`f${i}.txt`, 'x');
    const bombBuf = await bombZip.generateAsync({ type: 'nodebuffer' });
    const fdBomb = new FormData();
    fdBomb.append('file', new Blob([bombBuf]), 'Ki mit tud.xlsx');
    fdBomb.append('studentId', synthStu.id);
    fdBomb.append('studentName', synthStu.name);
    fdBomb.append('forceOverwrite', 'true');
    const resBomb = await fetch(`${baseUrl}/api/sessions/${synthCls.id}/${r02.id}/evaluate-student`, {
      method: 'POST',
      body: fdBomb,
    });
    assert.strictEqual(resBomb.status, 413, '500 feletti ZIP-bejegyzésszám elutasítva (413)');

    // 4) Tényleges kibontott méret > 50 MB (kisméretű, erősen tömörített ZIP-bomba) → 413
    const hugeZip = new JSZip();
    hugeZip.file('xl/workbook.xml', '<workbook/>');
    hugeZip.file('xl/padding.txt', '0'.repeat(52 * 1024 * 1024));
    const hugeZipBuf = await hugeZip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 9 } });
    assert(hugeZipBuf.length < 1024 * 1024, 'A tömörített próba-ZIP < 1 MB');
    const fdHuge = new FormData();
    fdHuge.append('file', new Blob([hugeZipBuf]), 'Ki mit tud.xlsx');
    fdHuge.append('studentId', synthStu.id);
    fdHuge.append('studentName', synthStu.name);
    fdHuge.append('forceOverwrite', 'true');
    const resHuge = await fetch(`${baseUrl}/api/sessions/${synthCls.id}/${r02.id}/evaluate-student`, {
      method: 'POST',
      body: fdHuge,
    });
    assert.strictEqual(resHuge.status, 413, '50 MB feletti tényleges kibontott méret elutasítva (413)');
    console.log('PASS [T-04, S-03] Tényleges fájltípus-validáció és ZIP-kibontáskorlát (400/413) rendben.');
  } finally {
    server.close();
  }
}

async function testExcelSheetSelectionAndWebExcelComment() {
  // X-07: Ki mit tud etalon elé betett üres lap → előírt nevű lapot választja → 164/164
  const r02 = getRubricById('02_ki_mit_tud');
  const wb02 = new ExcelJS.Workbook();
  await wb02.xlsx.load(fs.readFileSync(path.join(ROOT, 'src/etalon/02_ki_mit_tud/MEGOLDÁS - 02 Gyakorlati jegy.xlsx')));
  wb02.addWorksheet('UresLap');
  const rawBuf = await wb02.xlsx.writeBuffer();
  const zip02 = await JSZip.loadAsync(rawBuf);
  const wbXml = await zip02.file('xl/workbook.xml').async('string');
  const sheetsMatch = wbXml.match(/<sheets>([\s\S]*?)<\/sheets>/);
  const sheetTags = sheetsMatch ? [...sheetsMatch[1].matchAll(/<sheet\b[^>]*\/>/g)].map((m) => m[0]) : [];
  assert.strictEqual(sheetTags.length, 2, 'Pontosan 2 munkalap van a tesztfájlban');
  zip02.file('xl/workbook.xml', wbXml.replace(sheetsMatch[0], `<sheets>${sheetTags[1]}${sheetTags[0]}</sheets>`));
  const bufWithEmptyFirst = await zip02.generateAsync({ type: 'nodebuffer' });
  const wbCheck = new ExcelJS.Workbook();
  await wbCheck.xlsx.load(bufWithEmptyFirst);
  assert.strictEqual(wbCheck.worksheets[0].name, 'UresLap', 'Az üres lap valóban az első helyen áll');
  const ev02 = await evaluateWorkbook(bufWithEmptyFirst, 'Ki mit tud.xlsx', 'Teszt', r02);
  assert.strictEqual(ev02.sheetName, 'Résztvevők és eredményeik');
  assert.strictEqual(ev02.score, 164, 'Előírt nevű lap kiválasztásával 164/164 pont');

  // X-07: Név szerint egyező, de REJTETT lapot nem választ ki automatikusan (SHEET_SELECTION_REQUIRED)
  const wbHidden = new ExcelJS.Workbook();
  await wbHidden.xlsx.load(bufWithEmptyFirst);
  const hiddenTarget = wbHidden.worksheets.find((s) => s.name === 'Résztvevők és eredményeik');
  hiddenTarget.state = 'hidden';
  let hiddenThrew = false;
  try {
    await evaluateWorkbook(await wbHidden.xlsx.writeBuffer(), 'Ki mit tud.xlsx', 'Teszt', r02);
  } catch (err) {
    hiddenThrew = err && err.code === 'SHEET_SELECTION_REQUIRED';
  }
  assert(hiddenThrew, 'Rejtett egyező nevű munkalapnál tanári választást kér');

  // X-06: Webes Excel megjegyzés szigorítása a témazáró 6. tételén (D5:D11 + D4)
  const r04 = getRubricById('04_temazaro');
  const base04 = fs.readFileSync(path.join(ROOT, 'src/etalon/04_temazaro/MEGOLDÁS - Témazáró dolgozat.xlsx'));
  const makeClearedD = async (noteText, addSecondSheet = false) => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(base04);
    const ws = wb.worksheets[0];
    for (let r = 5; r <= 11; r++) ws.getCell(`D${r}`).numFmt = 'General';
    if (noteText !== null) ws.getCell('D4').note = noteText;
    if (addSecondSheet) wb.addWorksheet('MasikLap');
    return wb.xlsx.writeBuffer();
  };

  const scoreItem6 = async (buf) => {
    const ev = await evaluateWorkbook(buf, '2026-27 Témazáró Excel Teszt Elek.xlsx', 'Teszt', r04);
    return ev.items.find((i) => i.id === 6).score;
  };

  assert.strictEqual(await scoreItem6(await makeClearedD(null)), 0, 'Törölt formátum jegyzet nélkül: 0/7');
  assert.strictEqual(await scoreItem6(await makeClearedD('funkció')), 0, 'Csak „funkció” szó: 0/7');
  assert.strictEqual(await scoreItem6(await makeClearedD('Nem támogatott')), 0, 'Hiányos „Nem támogatott”: 0/7');
  assert.strictEqual(await scoreItem6(await makeClearedD('Ez nem támogatott funkció itt')), 0, 'Extra szöveges megjegyzés: 0/7');
  assert.strictEqual(await scoreItem6(await makeClearedD('Nem támogatott funkció.')), 7, 'Pontos „Nem támogatott funkció.”: 7/7');
  assert.strictEqual(
    await scoreItem6(await makeClearedD('[Szálas megjegyzés]\n\nEz a munkafüzet az Excel egy újabb verziójával készült.\nMegjegyzés:\n    Nem támogatott funkció.')),
    7,
    'Webes Excel [Szálas megjegyzés] fallback pontos szöveggel: 7/7'
  );

  // Szálas megjegyzés XML (sheet1.xml.rels -> threadedComment1.xml) teszt
  const attachThreadedComment = async (buf, sheetNum, text) => {
    const zip = await JSZip.loadAsync(buf);
    const tcName = `threadedComment${sheetNum}.xml`;
    zip.file(
      `xl/threadedComments/${tcName}`,
      `<?xml version="1.0" encoding="UTF-8"?><ThreadedComments><threadedComment ref="D4"><text>${text}</text></threadedComment></ThreadedComments>`
    );
    const relsPath = `xl/worksheets/_rels/sheet${sheetNum}.xml.rels`;
    const existingRels = zip.file(relsPath) ? await zip.file(relsPath).async('string') : null;
    const relTag = `<Relationship Id="rIdTc${sheetNum}" Type="http://schemas.microsoft.com/office/2017/10/relationships/threadedComment" Target="../threadedComments/${tcName}"/>`;
    const nextRels = existingRels
      ? existingRels.replace('</Relationships>', `${relTag}</Relationships>`)
      : `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relTag}</Relationships>`;
    zip.file(relsPath, nextRels);
    return zip.generateAsync({ type: 'nodebuffer' });
  };

  const cleanBufTwoSheets = await makeClearedD(null, true);
  assert.strictEqual(
    await scoreItem6(await attachThreadedComment(cleanBufTwoSheets, 1, 'Nem támogatott funkció.')),
    7,
    'Kiválasztott munkalap (sheet1) threadedComments XML pontos szöveggel: 7/7'
  );
  assert.strictEqual(
    await scoreItem6(await attachThreadedComment(cleanBufTwoSheets, 1, 'funkció')),
    0,
    'Kiválasztott munkalap (sheet1) threadedComments XML csak „funkció” szóval: 0/7'
  );
  assert.strictEqual(
    await scoreItem6(await attachThreadedComment(cleanBufTwoSheets, 2, 'Nem támogatott funkció.')),
    0,
    'Másik munkalap (sheet2) D4 szálas megjegyzése NEM ad pontot a kiválasztott lapra: 0/7'
  );

  console.log('PASS [X-07, X-06] Excel munkalapválasztás (rejtett lap védelemmel) és laphoz kötött webes Excel megjegyzés rendben.');
}

async function testExcelCacheBordersAndNumFmt() {
  // X-03: Hiányzó és elavult képleteredmény (cache) külön jelzése a 03-as etalonon
  const r03 = getRubricById('03_szallodai_nyilvantartas');
  const buf03 = fs.readFileSync(path.join(ROOT, 'src/etalon/03_szallodai_nyilvantartas/MEGOLDÁS - 03 Gyakorlati jegy.xlsx'));

  // 1) Hiányzó cache az E6 cellában (képlet jó, result nincs) → warnings jelzi, de a jó képletből kiszámolja az F6 kedvezményt
  const wbNoCache = new ExcelJS.Workbook();
  await wbNoCache.xlsx.load(buf03);
  wbNoCache.worksheets[0].getCell('E6').value = { formula: 'D6*$D$3' };
  const evNoCache = await evaluateWorkbook(await wbNoCache.xlsx.writeBuffer(), 'Szállodai nyilvántartás.xlsx', 'Teszt', r03);
  assert(Array.isArray(evNoCache.warnings) && evNoCache.warnings.some((w) => w.includes('E6') && w.includes('hiányzó')), 'Hiányzó cache jelölve a warnings-ben');
  assert.strictEqual(evNoCache.items.find((i) => i.id === 11).score, 20, 'F6 kedvezmény jó képletből kiszámítva is 20/20');

  // 2) Elavult cache az E6 cellában (mentett: 1, számított: 23700) → warnings jelzi az elavult eredményt
  const wbStale = new ExcelJS.Workbook();
  await wbStale.xlsx.load(buf03);
  wbStale.worksheets[0].getCell('E6').value = { formula: 'D6*$D$3', result: 1 };
  const evStale = await evaluateWorkbook(await wbStale.xlsx.writeBuffer(), 'Szállodai nyilvántartás.xlsx', 'Teszt', r03);
  assert(evStale.warnings.some((w) => w.includes('E6') && w.includes('elavult')), 'Elavult cache jelölve a warnings-ben');

  // 3) Ki mit tud E5 mentett eredmény törlése → 164/164 marad, de a figyelmeztetés megjelenik a HTML riportban is
  const r02 = getRubricById('02_ki_mit_tud');
  const wb02NoCache = new ExcelJS.Workbook();
  await wb02NoCache.xlsx.load(fs.readFileSync(path.join(ROOT, 'src/etalon/02_ki_mit_tud/MEGOLDÁS - 02 Gyakorlati jegy.xlsx')));
  wb02NoCache.worksheets[0].getCell('E5').value = { formula: 'SUM(B5:D5)' };
  const ev02NoCache = await evaluateWorkbook(await wb02NoCache.xlsx.writeBuffer(), 'Ki mit tud.xlsx', 'Teszt', r02);
  assert.strictEqual(ev02NoCache.score, 164, 'Hiányzó E5 cache nem változtatja meg a pontszámot (164/164)');
  assert(ev02NoCache.warnings.some((w) => w.includes('E5')), 'E5 hiányzó cache szerepel a warnings-ben');
  const reportHtml = generateStudentHtml(ev02NoCache);
  assert(reportHtml.includes('eval-warnings-box') && reportHtml.includes('E5'), 'A figyelmeztetés megjelenik a generált HTML riportban is');

  // X-04: Szegélystílusok (szaggatott != pontvonal, és csak külső keret != belső rács)
  assert.strictEqual(isDottedStyle('dotted'), true);
  assert.strictEqual(isDottedStyle('hair'), true);
  assert.strictEqual(isDottedStyle('dashed'), false, 'Szaggatott vonal nem pontvonal');
  assert.strictEqual(isDottedStyle('dashDot'), false, 'Pont-vonal nem pontvonal');

  const r01 = getRubricById('01_arosszehasonlitas');
  const wb01 = new ExcelJS.Workbook();
  await wb01.xlsx.load(fs.readFileSync(path.join(ROOT, 'src/etalon/01_arosszehasonlitas/MEGOLDÁS - 01 Gyakorlati jegy.xlsx')));
  const ws01 = wb01.worksheets[0];
  // 5-6. sor közötti pontvonalat szaggatottra (dashed) cseréljük → 21. tétel veszít 1 pontot
  for (let c = 1; c <= 12; c++) {
    if (ws01.getCell(5, c).border) ws01.getCell(5, c).border = { ...ws01.getCell(5, c).border, bottom: { style: 'dashed' } };
    if (ws01.getCell(6, c).border) ws01.getCell(6, c).border = { ...ws01.getCell(6, c).border, top: { style: 'dashed' } };
  }
  const evDashed = await evaluateWorkbook(await wb01.xlsx.writeBuffer(), 'Árösszehasonlítás.xlsx', 'Teszt', r01);
  assert.strictEqual(evDashed.items.find((i) => i.id === 21).score, 2, 'Szaggatott vonal nem fogadható el pontvonalként (2/3)');

  // X-04: Egységes átlóirány-ellenőrzés (04_temazaro 40. tétel: D32, E32, H32)
  const r04 = getRubricById('04_temazaro');
  const buf04 = fs.readFileSync(path.join(ROOT, 'src/etalon/04_temazaro/MEGOLDÁS - Témazáró dolgozat.xlsx'));
  const wbDiagSame = new ExcelJS.Workbook();
  await wbDiagSame.xlsx.load(buf04);
  for (const addr of ['D32', 'E32', 'H32']) {
    const c = wbDiagSame.worksheets[0].getCell(addr);
    c.border = { ...(c.border || {}), diagonal: { style: 'thin', up: true, down: false } };
  }
  const evDiagSame = await evaluateWorkbook(await wbDiagSame.xlsx.writeBuffer(), '2026-27 Témazáró Excel Teszt Elek.xlsx', 'Teszt', r04);
  assert.strictEqual(evDiagSame.items.find((i) => i.id === 40).score, 3, 'Egységes másik irányú (up) átló mindhárom cellán: 3/3');

  const wbDiagMixed = new ExcelJS.Workbook();
  await wbDiagMixed.xlsx.load(buf04);
  const h32 = wbDiagMixed.worksheets[0].getCell('H32');
  h32.style = { ...JSON.parse(JSON.stringify(h32.style || {})), border: { ...(h32.border || {}), diagonal: { style: 'thin', up: true, down: false } } };
  const evDiagMixed = await evaluateWorkbook(await wbDiagMixed.xlsx.writeBuffer(), '2026-27 Témazáró Excel Teszt Elek.xlsx', 'Teszt', r04);
  assert.strictEqual(evDiagMixed.items.find((i) => i.id === 40).score, 2, 'Vegyes átlóiránynál az eltérő cella (H32) nem kap pontot: 2/3');

  // X-05: Valódi százalékformátum, pontos 2 tizedesjegy és mértékegység-tokenek
  assert.strictEqual(isPercentFormat('0%'), true);
  assert.strictEqual(isPercentFormat('0.00%'), true);
  assert.strictEqual(isPercentFormat('0 "%"'), false, 'Idézett "%" nem valódi százalékformátum');
  assert.strictEqual(hasTwoDecimals('0.00'), true);
  assert.strictEqual(hasTwoDecimals('#,##0.00'), true);
  assert.strictEqual(hasTwoDecimals('0.000'), false, '3 tizedesjegy nem 2 tizedesjegy');
  assert.strictEqual(hasTwoDecimals('0.00#'), false, 'Változó 3. tizedesjegy nem pontosan 2 tizedesjegy');
  assert.strictEqual(hasTwoDecimals('"0.00"'), false, 'Idézett "0.00" nem számformátum');
  assert.strictEqual(hasCustomUnit('General "l"', ['l', 'liter']), true);
  assert.strictEqual(hasCustomUnit('General "találat"', ['l']), false, 'Szó belsejében lévő l nem liter egység');
  assert.strictEqual(isCurrencyFt('#,##0 "Ft"', true), true);
  assert.strictEqual(isCurrencyFt('"Ft"', true), false, 'Számhelyőrző nélküli pusztán "Ft" nem pénznemformátum');
  console.log('PASS [X-03, X-04, X-05] Excel cache-jelzés, szegély- és számformátum-szigorítás rendben.');
}

async function testGrade5ZipAndPptx() {
  // 1. 5/01 Mappa- és fájlkezelés (.zip) – tökéletes beküldés külső tanulói burkolómappával
  const r501 = getRubricById('5_01_mappa_fajlkezeles');
  const tinyBmp = Buffer.from(
    '424d3a0000000000000036000000280000000100000001000000010018000000000004000000130b0000130b000000000000000000000000ff00',
    'hex'
  );
  const buildGoodZip = async () => {
    const z = new JSZip();
    const root = 'Kovács Anna';
    z.file(`${root}/Informatika/Operációs rendszer.txt`, 'Az operációs rendszer a számítógép alapvető szoftvere.');
    z.file(`${root}/Informatika/Szoftver és hardver/Hardver/Hardver jelentése.txt`, 'A hardver a kézzel fogható részek összessége.');
    z.file(`${root}/Informatika/Szoftver és hardver/Tálca/Tálca jelentése.txt`, 'A tálca a képernyő alján található sáv.');
    z.file(`${root}/Informatika/Szoftver és hardver/Szoftver/Szoftver jelentése.txt`, 'A szoftver a programok összessége.');
    z.file(`${root}/Informatika/Szoftver és hardver/Szoftver/Lakat.bmp`, tinyBmp);
    z.file(`${root}/Informatika/Monitor.bmp`, tinyBmp);
    z.file(`${root}/Informatika/Monitor/Monitor.bmp`, tinyBmp);
    z.file(`${root}/Informatika/Számítógépház/Számítógépház.bmp`, tinyBmp);
    z.file(`${root}/Informatika/Fájl és mappa/Fájl és mappa.txt`, 'A fájl adat, a mappa tároló.');
    z.folder(`${root}/Billentyűzet`);
    z.file(`${root}/Egér/Egérműveletek.txt`, '1. Kattintás 2. Dupla kattintás 3. Jobb kattintás 4. Húzás 5. Görgetés');
    return z.generateAsync({ type: 'nodebuffer' });
  };
  const evGoodZip = await evaluateZipFolderSubmission(await buildGoodZip(), 'Kovacs_Anna.zip', 'Kovács Anna', r501);
  assert.strictEqual(evGoodZip.maxScore, 32, '5/01 maximum 32 pont (32 atomi tétel)');
  assert.strictEqual(evGoodZip.items.length, 32, '5/01 pontosan 32 atomi tétel');
  assert.strictEqual(evGoodZip.score, 32, `5/01 tökéletes ZIP 32/32 kell legyen (kapott: ${evGoodZip.score})`);
  assert.strictEqual(evGoodZip.rubricVersion, '2026.4', '5/01 rubrikaverzió 2026.4');
  assert.strictEqual(evGoodZip.isProvisional, true, '5-Z01: 9 tartalmi tétel miatt előzetes állapot');
  assert.strictEqual(evGoodZip.pendingReviewCount, 9, '5-Z01: pontosan 9 tartalmi tétel vár jóváhagyásra');
  const txtCheck = evGoodZip.items.find((i) => i.id === 3).checks[0];
  assert(txtCheck.previewText && txtCheck.previewText.includes('operációs rendszer'), '5/01 .txt előnézet hiányzik');
  const bmpCheck = evGoodZip.items.find((i) => i.id === 12).checks[0];
  assert(bmpCheck.previewImageDataUrl && bmpCheck.previewImageDataUrl.startsWith('data:image/png;base64,'), '5/01 .bmp -> PNG előnézet hiányzik');
  const htmlGoodZip = generateStudentHtml(evGoodZip);
  assert(htmlGoodZip.includes('data:image/png;base64,'), 'Tanulói HTML-riportba be kell ágyazódnia a PNG rajznak');
  assert(htmlGoodZip.includes('Az operációs rendszer a számítógép alapvető szoftvere.'), 'Tanulói HTML-riportba be kell ágyazódnia a .txt szövegnek');
  assert(htmlGoodZip.includes('(előzetes)') && htmlGoodZip.includes('Ellenőrzésre vár (előzetes)'), '5-Z01: tanulói HTML jelezze az előzetes állapotot');
  const summaryProv = generateSummaryHtml([evGoodZip], { className: '5.a', rubricTitle: r501.title });
  assert(summaryProv.includes('Előzetes összesítő:') && summaryProv.includes('Előzetes (9 vár)'), '5-Z01: osztályösszesítő jelezze az előzetes állapotot');

  // 1/a. 5-Z02 & 5-Z03: Eltérő tartalmú Monitor másolat (0/1), átnevezett 64 bájtos szövegfájl és 24 bájtos, képadat nélküli PNG (0/1 + nincs hamis preview)
  const tinyBmpAlt = Buffer.from(tinyBmp);
  tinyBmpAlt[tinyBmpAlt.length - 1] = 0x11; // eltérő bájtú, de érvényes BMP
  const fakeBmpText = Buffer.from('Ez csak egy 64 bájtnál hosszabb sima szövegfájl, nem valódi BMP képfájl!', 'utf8');
  const fakePng24 = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x10, 0x00, 0x00, 0x00, 0x10,
  ]); // 24 bájtos, képadat (IDAT) és IEND nélküli PNG
  const fakeJpg22 = Buffer.from([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00,
    0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0xff, 0xd9,
  ]); // 22 bájtos, képadat (SOF/SOS) nélküli JPEG
  const zFakeAndDiff = new JSZip();
  zFakeAndDiff.file('Informatika/Monitor.bmp', tinyBmp);
  zFakeAndDiff.file('Informatika/Monitor/Monitor.bmp', tinyBmpAlt); // eltérő tartalom -> #13 = 0/1
  zFakeAndDiff.file('Informatika/Számítógépház/Számítógépház.bmp', fakeBmpText); // hamis BMP -> #14 = 0/1
  zFakeAndDiff.file('Informatika/Szoftver és hardver/Szoftver/Lakat.png', fakePng24); // 24 bájtos üres PNG -> #25 = 0/1
  const evFakeDiff = await evaluateZipFolderSubmission(await zFakeAndDiff.generateAsync({ type: 'nodebuffer' }), 'fake.zip', 'Teszt', r501);
  assert.strictEqual(evFakeDiff.items.find((i) => i.id === 13).score, 0, '5-Z02: eltérő tartalmú Monitor másolat = 0/1 p');
  assert.strictEqual(evFakeDiff.items.find((i) => i.id === 14).score, 0, '5-Z03: megnyithatatlan hamis BMP rajz = 0/1 p');
  assert.strictEqual(evFakeDiff.items.find((i) => i.id === 25).score, 0, '5-Z03: 24 bájtos, képadat nélküli PNG = 0/1 p');
  assert(!evFakeDiff.items.find((i) => i.id === 14).checks[0].previewImageDataUrl, '5-Z03: sérült BMP-ből ne készüljön hamis image data URL');
  assert(!evFakeDiff.items.find((i) => i.id === 25).checks[0].previewImageDataUrl, '5-Z03: 24 bájtos PNG-ből ne készüljön hamis image data URL');
  assert(Boolean(evFakeDiff.items.find((i) => i.id === 25).checks[0].previewNote), '5-Z03: 24 bájtos PNG-nél legyen previewNote magyarázat');

  const realJpg = fs.readFileSync(path.join(ROOT, 'src/etalon/5_02_ppt_gyakorlat_1/forgalom.jpg'));
  const sosIdx = realJpg.indexOf(Buffer.from([0xff, 0xda]));
  const sosLen = realJpg.readUInt16BE(sosIdx + 2);
  // 20%-ra csonkított nagy fotó + EOI (régi bájthossz-becslésen átcsúszhatott volna, valódi MCU-dekódoláson elbukik!)
  const truncatedJpg = Buffer.concat([
    realJpg.slice(0, sosIdx + 2 + sosLen + Math.floor((realJpg.length - sosIdx) * 0.2)),
    Buffer.from([0xff, 0xd9]),
  ]);
  // Szabványos, teljesen ép 1x1 pixeles baseline JPEG (mindössze 1 MCU, néhány bájt scan adat)
  const validTinyJpg1x1 = Buffer.from(
    '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
    'base64'
  );
  // Kiegészítve érvényes DQT+DHT+SOF0+SOS+EOI 1x1 JPEG-re: szabványos 1x1 fekete baseline JPEG
  const valid1x1Jpg = Buffer.from(
    '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==',
    'base64'
  );
  const zFakeJpg = new JSZip();
  zFakeJpg.file('Informatika/Monitor.jpg', valid1x1Jpg); // ép 1x1 JPEG -> #12 = 1/1
  zFakeJpg.file('Informatika/Számítógépház/Számítógépház.jpg', realJpg); // valódi nagy JPEG -> #14 = 1/1
  zFakeJpg.file('Informatika/Szoftver és hardver/Szoftver/Lakat.jpg', truncatedJpg); // 20%-ra csonkított fotó -> #25 = 0/1
  const evFakeJpg = await evaluateZipFolderSubmission(await zFakeJpg.generateAsync({ type: 'nodebuffer' }), 'fakejpg.zip', 'Teszt', r501);
  assert.strictEqual(evFakeJpg.items.find((i) => i.id === 12).score, 1, '5-Z03: ép 1x1 pixeles JPEG elfogadva = 1/1 p');
  assert.strictEqual(evFakeJpg.items.find((i) => i.id === 14).score, 1, '5-Z03: valódi nagy JPEG elfogadva = 1/1 p');
  assert(evFakeJpg.items.find((i) => i.id === 14).checks[0].previewImageDataUrl.startsWith('data:image/jpeg;base64,'), '5-Z03: valódi JPEG előnézet készül');
  assert.strictEqual(evFakeJpg.items.find((i) => i.id === 25).score, 0, '5-Z03: 20%-ra csonkított nagy JPEG elutasítva = 0/1 p');
  assert(!evFakeJpg.items.find((i) => i.id === 25).checks[0].previewImageDataUrl, '5-Z03: csonkított JPEG-ből ne készüljön hamis előnézet');
  void validTinyJpg1x1;

  // Progresszív (SOF2) JPEG próba: ép Audi.jpg (1/1) vs 1334 bájtra és 50%-ra csonkított Audi.jpg + EOI (0/1)
  const progAudi = fs.readFileSync(path.join(ROOT, 'src/etalon/5_03_ppt_gyakorlat_2/Audi.jpg'));
  const progAudiCut1334 = Buffer.concat([progAudi.slice(0, 1332), Buffer.from([0xff, 0xd9])]);
  const progAudiCutHalf = Buffer.concat([progAudi.slice(0, Math.floor(progAudi.length * 0.5)), Buffer.from([0xff, 0xd9])]);
  const zProgJpg = new JSZip();
  zProgJpg.file('Informatika/Monitor.jpg', progAudi); // ép progresszív JPEG -> #12 = 1/1
  zProgJpg.file('Informatika/Számítógépház/Számítógépház.jpg', progAudiCut1334); // 1334 bájtos csonka -> #14 = 0/1
  zProgJpg.file('Informatika/Szoftver és hardver/Szoftver/Lakat.jpg', progAudiCutHalf); // 50%-os csonka -> #25 = 0/1
  const evProgJpg = await evaluateZipFolderSubmission(await zProgJpg.generateAsync({ type: 'nodebuffer' }), 'progjpg.zip', 'Teszt', r501);
  assert.strictEqual(evProgJpg.items.find((i) => i.id === 12).score, 1, '5-Z03: ép progresszív Audi.jpg elfogadva = 1/1 p');
  assert.strictEqual(evProgJpg.items.find((i) => i.id === 14).score, 0, '5-Z03: 1334 bájtra csonkított progresszív JPEG = 0/1 p');
  assert(!evProgJpg.items.find((i) => i.id === 14).checks[0].previewImageDataUrl, '5-Z03: csonka progresszív JPEG-nél nincs hamis előnézet');
  assert.strictEqual(evProgJpg.items.find((i) => i.id === 25).score, 0, '5-Z03: 50%-ra csonkított progresszív JPEG = 0/1 p');

  // 1/a2. 5-Z01 HTTP PUT + GET visszaolvasás: elutasított + jóváhagyott tanári döntés megmarad, és az értékelés véglegessé válik
  const { classObj: cls5Rev } = classStore.upsertClass({ name: '5.rev', studentNames: ['Teszt Dóra'] });
  const stu5Rev = cls5Rev.students[0];
  sessionStore.setStudentEvaluation(cls5Rev.id, '5_01_mappa_fajlkezeles', stu5Rev.id, evGoodZip, '2026-2027');
  const revServer = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  try {
    const revBase = `http://127.0.0.1:${revServer.address().port}`;
    const updatedEv = JSON.parse(JSON.stringify(evGoodZip));
    for (const it of updatedEv.items) {
      if (it.needsReview) {
        if (it.id === 3) {
          it.score = 0;
          it.reviewStatus = 'rejected';
          it.overrideNote = 'Hiányos fogalom';
        } else {
          it.score = it.max;
          it.reviewStatus = 'approved';
        }
      }
    }
    const putRes = await fetch(
      `${revBase}/api/sessions/${encodeURIComponent(cls5Rev.id)}/5_01_mappa_fajlkezeles/student/${encodeURIComponent(stu5Rev.id)}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ evaluation: updatedEv, expectedRevision: 1, schoolYear: '2026-2027' }),
      }
    );
    assert.strictEqual(putRes.status, 200, '5-Z01 PUT mentés HTTP 200');
    const getRes = await fetch(
      `${revBase}/api/sessions/${encodeURIComponent(cls5Rev.id)}/5_01_mappa_fajlkezeles?schoolYear=2026-2027`
    );
    const getData = await getRes.json();
    const reopened = getData.session.records[stu5Rev.id].evaluation;
    assert.strictEqual(reopened.isProvisional, false, '5-Z01: minden tétel elbírálása után végleges (isProvisional=false)');
    assert.strictEqual(reopened.pendingReviewCount, 0, '5-Z01: pendingReviewCount=0 visszanyitáskor');
    assert.strictEqual(reopened.score, 31, '5-Z01: 1 elutasított tétel után 31/32 p');
    assert.strictEqual(reopened.items.find((i) => i.id === 3).reviewStatus, 'rejected', '5-Z01: elutasított tétel reviewStatus megmarad');
    assert.strictEqual(reopened.items.find((i) => i.id === 3).checks[0].score, 0, '5-Z01: elutasított tétel check pontja is 0');
    assert.strictEqual(reopened.items.find((i) => i.id === 12).reviewStatus, 'approved', '5-Z01: elfogadott tétel reviewStatus megmarad');
  } finally {
    await new Promise((resolve) => revServer.close(resolve));
  }

  // 1/b. Nagy (~2,24 MB-os, 1152x648-as 24 bites Windows Paint) BMP -> kicsi (< 50 KB) PNG előnézet
  const makeBigBmp = (w, h) => {
    const stride = Math.floor((24 * w + 31) / 32) * 4;
    const buf = Buffer.alloc(54 + stride * h, 0xff);
    buf[0] = 0x42; buf[1] = 0x4d;
    buf.writeUInt32LE(buf.length, 2);
    buf.writeUInt32LE(54, 10);
    buf.writeUInt32LE(40, 14);
    buf.writeInt32LE(w, 18);
    buf.writeInt32LE(h, 22);
    buf.writeUInt16LE(1, 26);
    buf.writeUInt16LE(24, 28);
    buf.writeUInt32LE(0, 30);
    // Egy piros átlós vonal a vászon közepén
    for (let i = 100; i < 400; i++) {
      const off = 54 + i * stride + i * 3;
      buf[off] = 0x00; buf[off + 1] = 0x00; buf[off + 2] = 0xff;
    }
    return buf;
  };
  const bigBmp = makeBigBmp(1152, 648);
  assert(bigBmp.length > 2 * 1024 * 1024, 'A próba Paint BMP > 2 MB legyen');
  const zBig = new JSZip();
  zBig.file('Informatika/Monitor.bmp', bigBmp);
  const evBigBmp = await evaluateZipFolderSubmission(await zBig.generateAsync({ type: 'nodebuffer' }), 'big.zip', 'Teszt', r501);
  const bigPreview = evBigBmp.items.find((i) => i.id === 12).checks[0].previewImageDataUrl;
  assert(bigPreview && bigPreview.startsWith('data:image/png;base64,'), '2,24 MB-os Paint BMP-ből PNG előnézet készül');
  assert(bigPreview.length < 50 * 1024, `Tömörített PNG előnézet legyen < 50 KB (lett: ${bigPreview.length} bájt)`);

  // 2. 5/01 Hibás ZIP: üres Operációs rendszer.txt, Monitor.bmp kivágva másolás helyett, Számítógépház.bmp másolva, Lakat.bmp nincs törölve Billentyűzetből
  const zBad = new JSZip();
  zBad.file('Informatika/Operációs rendszer.txt', '   ');
  zBad.file('Informatika/Szoftver és hardver/Hardver/Hardver jelentése.txt', 'OK');
  zBad.file('Informatika/Szoftver és hardver/Tálca/Tálca jelentése.txt', 'OK');
  zBad.file('Informatika/Szoftver és hardver/Szoftver/Szoftver jelentése.txt', 'OK');
  zBad.file('Informatika/Szoftver és hardver/Szoftver/Lakat.bmp', tinyBmp);
  zBad.file('Informatika/Monitor/Monitor.bmp', tinyBmp); // kivágta másolás helyett -> #8 és #12 marad 1 p, csak #13 = 0 p!
  zBad.file('Informatika/Számítógépház.bmp', tinyBmp);
  zBad.file('Informatika/Számítógépház/Számítógépház.bmp', tinyBmp);
  zBad.file('Informatika/Fájl és mappa/Fájl és mappa.txt', 'OK');
  zBad.file('Billentyűzet/Lakat.bmp', tinyBmp);
  zBad.file('Egér/Egérműveletek.txt', 'OK');
  const evBadZip = await evaluateZipFolderSubmission(await zBad.generateAsync({ type: 'nodebuffer' }), 'hibas.zip', 'Teszt', r501);
  assert.strictEqual(evBadZip.items.find((i) => i.id === 2).score, 1, 'Operációs rendszer.txt létezik: 1/1 p');
  assert.strictEqual(evBadZip.items.find((i) => i.id === 3).score, 0, 'Üres Operációs rendszer.txt tartalma: 0/1 p');
  assert.strictEqual(evBadZip.items.find((i) => i.id === 8).score, 1, 'Monitor.bmp kivágva is létezik (nincs dupla büntetés): 1/1 p');
  assert.strictEqual(evBadZip.items.find((i) => i.id === 12).score, 1, 'Monitor.bmp rajz előnézete kivágva is pontozható: 1/1 p');
  assert.strictEqual(evBadZip.items.find((i) => i.id === 13).score, 0, 'Monitor.bmp másolás bukik, mert az eredeti eltűnt: 0/1 p');
  assert.strictEqual(evBadZip.items.find((i) => i.id === 15).score, 0, 'Számítógépház.bmp eredeti is maradt (másolta): 0/1 p');
  assert.strictEqual(evBadZip.items.find((i) => i.id === 29).score, 0, 'Billentyűzet/Lakat.bmp nem lett törölve: 0/1 p');

  // 2/a. Lakat.bmp egyáltalán nem létezik sehol -> #29 törlésre nem jár ajándék pont (0/1)
  const zNoLakat = new JSZip();
  zNoLakat.folder('Informatika/Szoftver és hardver/Szoftver');
  zNoLakat.folder('Billentyűzet');
  const evNoLakat = await evaluateZipFolderSubmission(await zNoLakat.generateAsync({ type: 'nodebuffer' }), 'nolakat.zip', 'Teszt', r501);
  assert.strictEqual(evNoLakat.items.find((i) => i.id === 29).score, 0, 'Lakat.bmp nélkül nincs ajándék törlés-pont: 0/1 p');

  // 2/b. 5/01 Windows Intéző CP852 (magyar OEM) ékezetes ZIP fájlnév-dekódolás és üres ZIP (0/32) próba
  const encodeCp852 = (str) => {
    const map = {
      'ü': 0x81, 'é': 0x82, 'Ő': 0x8a, 'ő': 0x8b, 'É': 0x90, 'ö': 0x94, 'Ö': 0x99, 'Ü': 0x9a,
      'á': 0xa0, 'í': 0xa1, 'ó': 0xa2, 'ú': 0xa3, 'Á': 0xb5, 'Í': 0xd6, 'Ó': 0xe0, 'Ú': 0xe9, 'Ű': 0xeb, 'ű': 0xfb,
    };
    return Buffer.from(Array.from(str).map((ch) => (ch.charCodeAt(0) < 0x80 ? ch.charCodeAt(0) : (map[ch] || 0x3f))));
  };
  const buildCp852Zip = (entries) => {
    // Minimális szabványos STORE ZIP UTF-8 flag (0x800) nélkül, CP852 fájlnevekkel (mint a Windows Intéző)
    const locals = [];
    const centrals = [];
    let offset = 0;
    for (const { name, data } of entries) {
      const nameBuf = encodeCp852(name);
      const body = data || Buffer.alloc(0);
      const loc = Buffer.alloc(30);
      loc.writeUInt32LE(0x04034b50, 0);
      loc.writeUInt16LE(20, 4);
      loc.writeUInt16LE(0, 6); // nincs 0x800 UTF-8 bit -> OEM CP852
      loc.writeUInt16LE(0, 8);
      loc.writeUInt32LE(body.length, 18);
      loc.writeUInt32LE(body.length, 22);
      loc.writeUInt16LE(nameBuf.length, 26);
      locals.push(loc, nameBuf, body);

      const cen = Buffer.alloc(46);
      cen.writeUInt32LE(0x02014b50, 0);
      cen.writeUInt16LE(20, 4);
      cen.writeUInt16LE(20, 6);
      cen.writeUInt16LE(0, 8);
      cen.writeUInt16LE(0, 10);
      cen.writeUInt32LE(body.length, 20);
      cen.writeUInt32LE(body.length, 24);
      cen.writeUInt16LE(nameBuf.length, 28);
      cen.writeUInt32LE(offset, 42);
      centrals.push(cen, nameBuf);
      offset += loc.length + nameBuf.length + body.length;
    }
    const cdSize = centrals.reduce((s, b) => s + b.length, 0);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(entries.length, 8);
    eocd.writeUInt16LE(entries.length, 10);
    eocd.writeUInt32LE(cdSize, 12);
    eocd.writeUInt32LE(offset, 16);
    return Buffer.concat([...locals, ...centrals, eocd]);
  };
  const cp852Buf = buildCp852Zip([
    { name: 'Krisztián bácsi/Informatika/Operációs rendszer.txt', data: Buffer.from('OS fogalom', 'utf8') },
    { name: 'Krisztián bácsi/Informatika/Szoftver és hardver/Hardver/Hardver jelentése.txt', data: Buffer.from('HW', 'utf8') },
    { name: 'Krisztián bácsi/Informatika/Szoftver és hardver/Tálca/Tálca jelentése.txt', data: Buffer.from('Tálca', 'utf8') },
    { name: 'Krisztián bácsi/Informatika/Szoftver és hardver/Szoftver/Szoftver jelentése.txt', data: Buffer.from('SW', 'utf8') },
    { name: 'Krisztián bácsi/Informatika/Szoftver és hardver/Szoftver/Lakat.bmp', data: tinyBmp },
    { name: 'Krisztián bácsi/Informatika/Monitor.bmp', data: tinyBmp },
    { name: 'Krisztián bácsi/Informatika/Monitor/Monitor.bmp', data: tinyBmp },
    { name: 'Krisztián bácsi/Informatika/Számítógépház/Számítógépház.bmp', data: tinyBmp },
    { name: 'Krisztián bácsi/Informatika/Fájl és mappa/Fájl és mappa.txt', data: Buffer.from('FM', 'utf8') },
    { name: 'Krisztián bácsi/Billentyűzet/' },
    { name: 'Krisztián bácsi/Egér/Egérműveletek.txt', data: Buffer.from('5 db', 'utf8') },
  ]);
  const evCp852 = await evaluateZipFolderSubmission(cp852Buf, 'Krisztián bácsi.zip', 'Teszt', r501);
  assert.strictEqual(evCp852.score, 32, `Windows CP852 ékezetes ZIP 32/32 kell legyen (kapott: ${evCp852.score})`);

  const zEmpty = new JSZip();
  zEmpty.file('masvalami.txt', 'x');
  const evEmptyZip = await evaluateZipFolderSubmission(await zEmpty.generateAsync({ type: 'nodebuffer' }), 'ures.zip', 'Teszt', r501);
  assert.strictEqual(evEmptyZip.score, 0, `Üres/idegen ZIP 0/32 kell legyen (kapott: ${evEmptyZip.score})`);

  // 2/c. 5-Z05: Két különböző burkolómappa (A/Informatika és B/Informatika + B/Billentyűzet) -> determinisztikus választás + figyelmeztetés, idegen ág nem olvad bele
  const zMultiA = new JSZip();
  zMultiA.file('A_mappa/Informatika/Operációs rendszer.txt', 'A');
  zMultiA.file('B_mappa/Informatika/Monitor/Monitor.bmp', tinyBmp);
  zMultiA.folder('B_mappa/Billentyűzet');
  zMultiA.folder('B_mappa/Egér');
  const zMultiB = new JSZip();
  zMultiB.folder('B_mappa/Egér');
  zMultiB.folder('B_mappa/Billentyűzet');
  zMultiB.file('B_mappa/Informatika/Monitor/Monitor.bmp', tinyBmp);
  zMultiB.file('A_mappa/Informatika/Operációs rendszer.txt', 'A');
  const evMultiA = await evaluateZipFolderSubmission(await zMultiA.generateAsync({ type: 'nodebuffer' }), 'multi.zip', 'Teszt', r501);
  const evMultiB = await evaluateZipFolderSubmission(await zMultiB.generateAsync({ type: 'nodebuffer' }), 'multi.zip', 'Teszt', r501);
  assert.strictEqual(evMultiA.score, evMultiB.score, '5-Z05: ZIP bejegyzéssorrendtől független determinisztikus pontszám');
  assert(evMultiA.warnings.some((w) => w.includes('több „Informatika”')), '5-Z05: több gyökér figyelmeztetése');
  assert.strictEqual(evMultiA.items.find((i) => i.id === 2).score, 0, '5-Z05: idegen burkolómappa (A_mappa) fájlja nem olvad bele a kiválasztott B_mappa gyökérbe');

  // 5-Z05 NFC/NFD névütközés fordított bejegyzéssorrendben: azonos pontszám + ütközésfigyelmeztetés
  const nfcPath = 'Informatika/Operációs rendszer.txt'.normalize('NFC');
  const nfdPath = 'Informatika/Operációs rendszer.txt'.normalize('NFD');
  const zNfc1 = new JSZip();
  zNfc1.file(nfcPath, '');
  zNfc1.file(nfdPath, 'Valós tartalom');
  const zNfc2 = new JSZip();
  zNfc2.file(nfdPath, 'Valós tartalom');
  zNfc2.file(nfcPath, '');
  const evNfc1 = await evaluateZipFolderSubmission(await zNfc1.generateAsync({ type: 'nodebuffer' }), 'nfc1.zip', 'Teszt', r501);
  const evNfc2 = await evaluateZipFolderSubmission(await zNfc2.generateAsync({ type: 'nodebuffer' }), 'nfc2.zip', 'Teszt', r501);
  assert.strictEqual(evNfc1.score, evNfc2.score, `5-Z05: NFC/NFD duplikátum sorrendfüggetlen (${evNfc1.score} vs ${evNfc2.score})`);
  assert(evNfc1.warnings.some((w) => w.includes('Névütközés')), '5-Z05: NFC/NFD névütközés figyelmeztetése megjelenik');

  // 3. 5/02 PowerPoint negatív próba: Készítette: előtag eltávolítása
  const r502 = getRubricById('5_02_ppt_gyakorlat_1');
  const z502 = await JSZip.loadAsync(fs.readFileSync(path.join(ROOT, 'src/etalon/5_02_ppt_gyakorlat_1/Megoldás.pptx')));
  const s1Xml = await z502.file('ppt/slides/slide1.xml').async('string');
  z502.file('ppt/slides/slide1.xml', s1Xml.replace(/Készítette:/gi, ''));
  const ev502NoPrefix = await evaluatePptxDocument(
    await z502.generateAsync({ type: 'nodebuffer' }),
    'Képeket kísérő szövegek.pptx',
    'Teszt',
    r502,
    { skipPreview: true }
  );
  assert(ev502NoPrefix.score < 23, `5/02 Készítette: hiánya pontlevonást kell okozzon (${ev502NoPrefix.score}/23)`);

  // 3/b. 5-P01: 5/02 2. dia háttérképe dián kívülre tolva -> #10 (teljes lefedés) és #8/#9 = 0/1 p
  const z502Off = await JSZip.loadAsync(fs.readFileSync(path.join(ROOT, 'src/etalon/5_02_ppt_gyakorlat_1/Megoldás.pptx')));
  const s2OffXml = await z502Off.file('ppt/slides/slide2.xml').async('string');
  z502Off.file(
    'ppt/slides/slide2.xml',
    s2OffXml.replace(/(<p:pic\b[\s\S]*?<a:off\b[^>]*x=")-?\d+("[^>]*y=")-?\d+(")/i, '$125000000$215000000$3')
  );
  const ev502Off = await evaluatePptxDocument(
    await z502Off.generateAsync({ type: 'nodebuffer' }),
    'Képeket kísérő szövegek.pptx',
    'Teszt',
    r502,
    { skipPreview: true }
  );
  assert.strictEqual(ev502Off.items.find((i) => i.id === 10).score, 0, '5-P01: dián kívüli kép coversSlide = 0/1 p');
  assert(ev502Off.score < 23, `5-P01: dián kívüli kép pontlevonást okoz (${ev502Off.score}/23)`);

  // 5-P01: 90°-kal elforgatott (rot="5400000") 5/02 háttérkép -> #10 (teljes lefedés) = 0/1 p
  const z502Rot = await JSZip.loadAsync(fs.readFileSync(path.join(ROOT, 'src/etalon/5_02_ppt_gyakorlat_1/Megoldás.pptx')));
  const s2RotXml = await z502Rot.file('ppt/slides/slide2.xml').async('string');
  z502Rot.file('ppt/slides/slide2.xml', s2RotXml.replace(/(<p:pic\b[\s\S]*?<a:xfrm)(\s|>)/i, '$1 rot="5400000"$2'));
  const ev502Rot = await evaluatePptxDocument(
    await z502Rot.generateAsync({ type: 'nodebuffer' }),
    'Képeket kísérő szövegek.pptx',
    'Teszt',
    r502,
    { skipPreview: true }
  );
  assert.strictEqual(ev502Rot.items.find((i) => i.id === 10).score, 0, '5-P01: 90°-kal elforgatott háttérkép coversSlide = 0/1 p');

  // 5-P03 & 5-P08: 5/02 feliratok záró írásjellel (23/23), 1 betű elírás fájlnévben (1/2), hosszú idegen fájlnév (0/2)
  const z502Punct = await JSZip.loadAsync(fs.readFileSync(path.join(ROOT, 'src/etalon/5_02_ppt_gyakorlat_1/Megoldás.pptx')));
  z502Punct.file('ppt/slides/slide2.xml', (await z502Punct.file('ppt/slides/slide2.xml').async('string')).replace('Utcai forgalom a naplementében', 'Utcai forgalom a naplementében.'));
  z502Punct.file('ppt/slides/slide3.xml', (await z502Punct.file('ppt/slides/slide3.xml').async('string')).replace('Utcakép egy forgalmas helyen', 'Utcakép egy forgalmas helyen!'));
  const buf502Punct = await z502Punct.generateAsync({ type: 'nodebuffer' });
  const ev502Punct = await evaluatePptxDocument(buf502Punct, 'Képeket kísérő szövegek.pptx', 'Teszt', r502, { skipPreview: true });
  assert.strictEqual(ev502Punct.score, 23, `5-P03: záró pont/felkiáltójel a feliratok végén 23/23 kell legyen (kapott: ${ev502Punct.score})`);
  const ev502TypoFn = await evaluatePptxDocument(buf502Punct, 'Képeket kísérő szövege.pptx', 'Teszt', r502, { skipPreview: true });
  assert.strictEqual(ev502TypoFn.items.find((i) => i.id === 1).score, 1, '5-P08: 1 betű elírás fájlnévben = 1/2 p');
  const ev502LongFn = await evaluatePptxDocument(buf502Punct, 'masolat_2026_Képeket kísérő szövegek_vegleges.pptx', 'Teszt', r502, { skipPreview: true });
  assert.strictEqual(ev502LongFn.items.find((i) => i.id === 1).score, 0, '5-P08: hosszú idegen fájlnév részsztring-egyezéssel = 0/2 p');

  // 5-P04: 5/04 eltérő tanulónév a névsorhoz képest -> előzetes tanári ellenőrzésre jelölve (isProvisional=true)
  const ev504OtherStu = await evaluatePptxDocument(
    fs.readFileSync(path.join(ROOT, 'src/etalon/5_04_ppt_temazaro/Megoldás.pptx')),
    'A szabadság madarai.pptx',
    'Kis Béla',
    getRubricById('5_04_ppt_temazaro'),
    { skipPreview: true }
  );
  assert.strictEqual(ev504OtherStu.isProvisional, true, '5-P04: névsori névtől eltérő készítőnév -> előzetes (tanári ellenőrzésre vár)');
  assert.strictEqual(ev504OtherStu.items.find((i) => i.id === 11).reviewStatus, 'pending', '5-P04: 11. tétel pending állapotban');
  const ev504SameStu = await evaluatePptxDocument(
    fs.readFileSync(path.join(ROOT, 'src/etalon/5_04_ppt_temazaro/Megoldás.pptx')),
    'A szabadság madarai.pptx',
    'Bozsó Krisztián',
    getRubricById('5_04_ppt_temazaro'),
    { skipPreview: true }
  );
  assert.strictEqual(ev504SameStu.isProvisional, false, '5-P04: egyező névsori név -> végleges (isProvisional=false)');

  // 5-P04: Azonos vezetéknév, eltérő keresztnév (Bozsó Tamás vs. Bozsó Krisztián) -> tanári ellenőrzésre jelölve (isProvisional=true)
  const ev504HalfName = await evaluatePptxDocument(
    fs.readFileSync(path.join(ROOT, 'src/etalon/5_04_ppt_temazaro/Megoldás.pptx')),
    'A szabadság madarai.pptx',
    'Bozsó Tamás',
    getRubricById('5_04_ppt_temazaro'),
    { skipPreview: true }
  );
  assert.strictEqual(ev504HalfName.isProvisional, true, '5-P04: azonos vezetéknév + eltérő keresztnév -> előzetes tanári ellenőrzés');

  // 5-P07: 5/02 3. diára idegen Audi.jpg téve -> előzetes tanári téma-ellenőrzésre jelölve (isProvisional=true, #18 pending)
  const z502AudiOnS3 = await JSZip.loadAsync(fs.readFileSync(path.join(ROOT, 'src/etalon/5_02_ppt_gyakorlat_1/Megoldás.pptx')));
  z502AudiOnS3.file('ppt/media/image2.jpg', fs.readFileSync(path.join(ROOT, 'src/etalon/5_03_ppt_gyakorlat_2/Audi.jpg')));
  const ev502AudiOnS3 = await evaluatePptxDocument(
    await z502AudiOnS3.generateAsync({ type: 'nodebuffer' }),
    'Képeket kísérő szövegek.pptx',
    'Teszt',
    r502,
    { skipPreview: true }
  );
  assert.strictEqual(ev502AudiOnS3.isProvisional, true, '5-P07: idegen kép (Audi.jpg) a 3. dián -> előzetes tanári téma-ellenőrzés');
  assert.strictEqual(ev502AudiOnS3.items.find((i) => i.id === 18).reviewStatus, 'pending', '5-P07: 18. tétel pending állapotban');

  // 3/c. 5-P05 & 5-P06: 5/03 Audi-karikák eltérő Y szinten (0/1) és STOP felirat dián kívül (0/1)
  const r503 = getRubricById('5_03_ppt_gyakorlat_2');
  const z503AudiY = await JSZip.loadAsync(fs.readFileSync(path.join(ROOT, 'src/etalon/5_03_ppt_gyakorlat_2/Megoldás.pptx')));
  let s4AudiXml = await z503AudiY.file('ppt/slides/slide4.xml').async('string');
  let ringIdx = 0;
  s4AudiXml = s4AudiXml.replace(/(<p:sp\b[\s\S]*?prst="ellipse"[\s\S]*?<\/p:sp>)/gi, (blk) => {
    const shiftY = (ringIdx++) * 1400000;
    return blk.replace(/(<a:off\b[^>]*y=")(-?\d+)(")/i, (_, p1, yVal, p3) => `${p1}${Number(yVal) + shiftY}${p3}`);
  });
  z503AudiY.file('ppt/slides/slide4.xml', s4AudiXml);
  const ev503AudiY = await evaluatePptxDocument(
    await z503AudiY.generateAsync({ type: 'nodebuffer' }),
    'Gyakorlati feladat.pptx',
    'Teszt',
    r503,
    { skipPreview: true }
  );
  assert.strictEqual(ev503AudiY.items.find((i) => i.id === 29).score, 0, '5-P05: függőlegesen szétválasztott Audi karikák = 0/1 p');

  const z503StopOff = await JSZip.loadAsync(fs.readFileSync(path.join(ROOT, 'src/etalon/5_03_ppt_gyakorlat_2/Megoldás.pptx')));
  let s5StopXml = await z503StopOff.file('ppt/slides/slide5.xml').async('string');
  s5StopXml = s5StopXml
    .split(/(?=<p:sp\b)/i)
    .map((chunk) =>
      />STOP</i.test(chunk)
        ? chunk.replace(/(<a:off\b[^>]*x=")-?\d+("[^>]*y=")-?\d+(")/i, '$125000000$215000000$3')
        : chunk
    )
    .join('');
  z503StopOff.file('ppt/slides/slide5.xml', s5StopXml);
  const ev503StopOff = await evaluatePptxDocument(
    await z503StopOff.generateAsync({ type: 'nodebuffer' }),
    'Gyakorlati feladat.pptx',
    'Teszt',
    r503,
    { skipPreview: true }
  );
  assert.strictEqual(ev503StopOff.items.find((i) => i.id === 41).score, 0, '5-P06: dián kívüli STOP felirat = 0/1 p');

  // 5-P06: karikákra helyezett Audi felirat (#35 = 0/1) és nyolcszög törlése STOP-nál (#39..#44 = 0/1)
  const z503AudiOn = await JSZip.loadAsync(fs.readFileSync(path.join(ROOT, 'src/etalon/5_03_ppt_gyakorlat_2/Megoldás.pptx')));
  let s4AudiOn = await z503AudiOn.file('ppt/slides/slide4.xml').async('string');
  s4AudiOn = s4AudiOn
    .split(/(?=<p:sp\b)/i)
    .map((ch) => (/>Audi</i.test(ch) ? ch.replace(/(<a:off\b[^>]*y=")(-?\d+)(")/i, '$12200000$3') : ch))
    .join('');
  z503AudiOn.file('ppt/slides/slide4.xml', s4AudiOn);
  const ev503AudiOn = await evaluatePptxDocument(
    await z503AudiOn.generateAsync({ type: 'nodebuffer' }),
    'Gyakorlati feladat.pptx',
    'Teszt',
    r503,
    { skipPreview: true }
  );
  assert.strictEqual(ev503AudiOn.items.find((i) => i.id === 35).score, 0, '5-P06: karikákra helyezett Audi felirat = 0/1 p');

  const z503NoOct = await JSZip.loadAsync(fs.readFileSync(path.join(ROOT, 'src/etalon/5_03_ppt_gyakorlat_2/Megoldás.pptx')));
  let s5NoOct = await z503NoOct.file('ppt/slides/slide5.xml').async('string');
  s5NoOct = s5NoOct.replace(/<p:sp\b[\s\S]*?prst="octagon"[\s\S]*?<\/p:sp>/i, '');
  z503NoOct.file('ppt/slides/slide5.xml', s5NoOct);
  const ev503NoOct = await evaluatePptxDocument(
    await z503NoOct.generateAsync({ type: 'nodebuffer' }),
    'Gyakorlati feladat.pptx',
    'Teszt',
    r503,
    { skipPreview: true }
  );
  assert.strictEqual(ev503NoOct.items.find((i) => i.id === 39).score, 0, '5-P06: nyolcszög nélkül az oszlop igazítás = 0/1 p');
  assert.strictEqual(ev503NoOct.items.find((i) => i.id === 41).score, 0, '5-P06: nyolcszög nélkül a STOP felirat = 0/1 p');

  // 4. 5/04 PowerPoint negatív próbák: animáció-időtartam, 5-F02 (felcserélt fecskefotók), 5-F03 (dián kívüli cím/alcím), 5-F04 (címre irányított alcím-animáció)
  const r504 = getRubricById('5_04_ppt_temazaro');
  const buf504Base = fs.readFileSync(path.join(ROOT, 'src/etalon/5_04_ppt_temazaro/Megoldás.pptx'));
  const z504 = await JSZip.loadAsync(buf504Base);
  const s4Xml = await z504.file('ppt/slides/slide4.xml').async('string');
  z504.file('ppt/slides/slide4.xml', s4Xml.replace(/dur="1000"/g, 'dur="250"'));
  const ev504BadAnim = await evaluatePptxDocument(
    await z504.generateAsync({ type: 'nodebuffer' }),
    'A szabadság madarai.pptx',
    'Teszt',
    r504,
    { skipPreview: true }
  );
  assert(ev504BadAnim.score < 62, `5/04 hibás animáció-időtartam pontlevonást kell okozzon (${ev504BadAnim.score}/62)`);

  // 5-F02: 2. és 3. dia fecskefotók felcserélése -> #24 és #32 = 0/1 p (60/62)
  const z504Swap = await JSZip.loadAsync(buf504Base);
  const img2 = await z504Swap.file('ppt/media/image2.png').async('nodebuffer');
  const img3 = await z504Swap.file('ppt/media/image3.png').async('nodebuffer');
  z504Swap.file('ppt/media/image2.png', img3);
  z504Swap.file('ppt/media/image3.png', img2);
  const ev504Swap = await evaluatePptxDocument(
    await z504Swap.generateAsync({ type: 'nodebuffer' }),
    'A szabadság madarai.pptx',
    'Teszt',
    r504,
    { skipPreview: true }
  );
  assert.strictEqual(ev504Swap.items.find((i) => i.id === 24).score, 0, '5-F02: 2. diára cserélt molnárfecske kép = 0/1 p');
  assert.strictEqual(ev504Swap.items.find((i) => i.id === 32).score, 0, '5-F02: 3. diára cserélt füstifecske kép = 0/1 p');

  // 5-F03: 2. dia cím és alcím dián kívülre tolva -> #19..#23 és #48 = 0/1 p
  const z504TextOff = await JSZip.loadAsync(buf504Base);
  let s2TextOff = await z504TextOff.file('ppt/slides/slide2.xml').async('string');
  s2TextOff = s2TextOff.replace(/(<p:sp\b[\s\S]*?<\/p:sp>)/gi, (blk) =>
    blk.replace(/(<a:off\b[^>]*x=")-?\d+("[^>]*y=")-?\d+(")/i, '$125000000$215000000$3')
  );
  z504TextOff.file('ppt/slides/slide2.xml', s2TextOff);
  const ev504TextOff = await evaluatePptxDocument(
    await z504TextOff.generateAsync({ type: 'nodebuffer' }),
    'A szabadság madarai.pptx',
    'Teszt',
    r504,
    { skipPreview: true }
  );
  assert.strictEqual(ev504TextOff.items.find((i) => i.id === 19).score, 0, '5-F03: dián kívüli 2. dia cím = 0/1 p');
  assert.strictEqual(ev504TextOff.items.find((i) => i.id === 23).score, 0, '5-F03: dián kívüli 2. dia leírás = 0/1 p');
  assert.strictEqual(ev504TextOff.items.find((i) => i.id === 48).score, 0, '5-F03: dián kívüli szövegeknél beúszás irány = 0/1 p');

  // 5-F04: 2. dia alcím (spid=7) animációja átirányítva a címre (spid=6) -> #46..#49 = 0/1 p (58/62)
  const z504AnimTarget = await JSZip.loadAsync(buf504Base);
  const s2AnimXml = await z504AnimTarget.file('ppt/slides/slide2.xml').async('string');
  z504AnimTarget.file('ppt/slides/slide2.xml', s2AnimXml.replace(/<p:spTgt\b[^>]*spid="7"/gi, '<p:spTgt spid="6"'));
  const ev504AnimTarget = await evaluatePptxDocument(
    await z504AnimTarget.generateAsync({ type: 'nodebuffer' }),
    'A szabadság madarai.pptx',
    'Teszt',
    r504,
    { skipPreview: true }
  );
  assert.strictEqual(ev504AnimTarget.items.find((i) => i.id === 46).score, 0, '5-F04: címre irányított alcím-animációnál textsFlyIn = 0/1 p');
  assert.strictEqual(ev504AnimTarget.items.find((i) => i.id === 49).score, 0, '5-F04: címre irányított alcím-animációnál sorrend = 0/1 p');
  assert.strictEqual(ev504AnimTarget.score, 58, `5-F04: 4 szöveges animációs tétel bukik (58/62, kapott: ${ev504AnimTarget.score})`);

  // 5-F02 & 5-F05: 889x1000 egyszínű, teljesen fedő RGBA PNG a 2. dián (háttéreltávolítás XML nélkül) -> #24 = 0/1 és #26 = 0/1
  const zlib = require('zlib');
  const makeSolidRgbaPng = (w, h) => {
    const raw = Buffer.alloc(h * (1 + w * 4));
    for (let y = 0; y < h; y++) {
      raw[y * (1 + w * 4)] = 0;
      for (let x = 0; x < w; x++) {
        const o = y * (1 + w * 4) + 1 + x * 4;
        raw[o] = 0x40; raw[o + 1] = 0x80; raw[o + 2] = 0xc0; raw[o + 3] = 0xff;
      }
    }
    const crcTbl = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1); crcTbl[n] = c >>> 0; }
    const crc = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = crcTbl[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
    const mk = (t, d) => { const tb = Buffer.from(t, 'ascii'), lb = Buffer.alloc(4), cb = Buffer.alloc(4); lb.writeUInt32BE(d.length, 0); cb.writeUInt32BE(crc(Buffer.concat([tb, d])), 0); return Buffer.concat([lb, tb, d, cb]); };
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
    return Buffer.concat([Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]), mk('IHDR', ihdr), mk('IDAT', zlib.deflateSync(raw)), mk('IEND', Buffer.alloc(0))]);
  };
  const z504Solid = await JSZip.loadAsync(buf504Base);
  z504Solid.file('ppt/media/image2.png', makeSolidRgbaPng(889, 1000));
  // Idegen WDP melléklettel együtt is 0/1 p legyen az egyszínű PNG
  z504Solid.file('ppt/media/hdphoto1.wdp', await z504Solid.file('ppt/media/hdphoto2.wdp').async('nodebuffer'));
  const s2NoFx = (await z504Solid.file('ppt/slides/slide2.xml').async('string')).replace(/<a14:imgProps[\s\S]*?<\/a14:imgProps>/gi, '');
  z504Solid.file('ppt/slides/slide2.xml', s2NoFx);
  const ev504Solid = await evaluatePptxDocument(
    await z504Solid.generateAsync({ type: 'nodebuffer' }),
    'A szabadság madarai.pptx',
    'Teszt',
    r504,
    { skipPreview: true }
  );
  assert.strictEqual(ev504Solid.items.find((i) => i.id === 24).score, 0, '5-F02: azonos méretű egyszínű hamis PNG = 0/1 p');
  assert.strictEqual(ev504Solid.items.find((i) => i.id === 26).score, 0, '5-F05: teljesen fedő RGBA PNG háttéreltávolítás = 0/1 p');

  // 5-F03: 2. dia alcím a cím kezdőpontjára helyezve (egymásra takarnak) -> #23 = 0/1 p
  const z504Overlap = await JSZip.loadAsync(buf504Base);
  let s2Ovl = await z504Overlap.file('ppt/slides/slide2.xml').async('string');
  s2Ovl = s2Ovl
    .split(/(?=<p:sp\b)/i)
    .map((ch) => (/nyílt vidék madara/i.test(ch) ? ch.replace(/(<a:off\b[^>]*y=")(-?\d+)(")/i, '$1923925$3') : ch))
    .join('');
  z504Overlap.file('ppt/slides/slide2.xml', s2Ovl);
  const ev504Overlap = await evaluatePptxDocument(
    await z504Overlap.generateAsync({ type: 'nodebuffer' }),
    'A szabadság madarai.pptx',
    'Teszt',
    r504,
    { skipPreview: true }
  );
  assert.strictEqual(ev504Overlap.items.find((i) => i.id === 23).score, 0, '5-F03: címre rátett leírás = 0/1 p');

  // 5-F04: alcím animációja külön idegen szövegdobozra (spid=99) átirányítva -> #46..#49 = 0/1 p
  const z504ForeignAnim = await JSZip.loadAsync(buf504Base);
  let s2For = await z504ForeignAnim.file('ppt/slides/slide2.xml').async('string');
  const foreignBox = '<p:sp><p:nvSpPr><p:cNvPr id="99" name="Idegen"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="6234112" y="5500000"/><a:ext cx="2000000" cy="400000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>Idegen doboz</a:t></a:r></a:p></p:txBody></p:sp>';
  s2For = s2For.replace('</p:spTree>', `${foreignBox}</p:spTree>`).replace(/<p:spTgt\b[^>]*spid="7"/gi, '<p:spTgt spid="99"');
  z504ForeignAnim.file('ppt/slides/slide2.xml', s2For);
  const ev504ForeignAnim = await evaluatePptxDocument(
    await z504ForeignAnim.generateAsync({ type: 'nodebuffer' }),
    'A szabadság madarai.pptx',
    'Teszt',
    r504,
    { skipPreview: true }
  );
  assert.strictEqual(ev504ForeignAnim.items.find((i) => i.id === 46).score, 0, '5-F04: idegen dobozra irányított alcím-animáció = 0/1 p');
  assert.strictEqual(ev504ForeignAnim.score, 58, `5-F04: idegen dobozra irányított animáció 58/62 (kapott: ${ev504ForeignAnim.score})`);

  // 5. Üres PPTX stabilitás minden PPTX rubrikán
  const zEmptyPptx = new JSZip();
  zEmptyPptx.file('ppt/presentation.xml', '<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"/>');
  const emptyPptxBuf = await zEmptyPptx.generateAsync({ type: 'nodebuffer' });
  for (const r of getAllRubrics().filter((x) => x.fileType === 'pptx')) {
    const ev = await evaluatePptxDocument(emptyPptxBuf, 'ures.pptx', 'Teszt', getRubricById(r.id), { skipPreview: true });
    assert(Number.isFinite(ev.score) && Number.isFinite(ev.maxScore) && Number.isFinite(ev.percent), `PPTX NaN hiba: ${r.id}`);
    assert.strictEqual(ev.maxScore, r.maxScore, `Üres PPTX maximum elcsúszott: ${r.id}`);
  }

  // 6. Valódi PowerPoint COM dia-előnézet és HTML-riportba beágyazás teszt (5/02 etalon)
  const buf502 = fs.readFileSync(path.join(ROOT, 'src/etalon/5_02_ppt_gyakorlat_1/Megoldás.pptx'));
  const ev502Prev = await evaluatePptxDocument(buf502, 'Képeket kísérő szövegek.pptx', 'Teszt', r502);
  if (Array.isArray(ev502Prev.slidePreviews) && ev502Prev.slidePreviews.length > 0) {
    assert.strictEqual(ev502Prev.slidePreviews.length, 3, '5/02 bemutatóhoz 3 dia-előnézet kell');
    assert(ev502Prev.slidePreviews[0].dataUrl.startsWith('data:image/jpeg;base64,'), 'Dia-előnézet JPG data URL formátumú');
    const html502 = generateStudentHtml(ev502Prev);
    assert(html502.includes('Beküldött diák előnézete') && html502.includes('data:image/jpeg;base64,'), 'HTML-riportba be kell ágyazódnia a diák előnézetének');
  } else {
    assert(typeof ev502Prev.slidePreviewNotice === 'string' && ev502Prev.slidePreviewNotice.length > 0, 'Hiányzó PowerPoint esetén tájékoztató csík szükséges');
  }

  // 7. 5-I01 / 5-I03 / 5-I07: nem írható temp-mappa, kikapcsolt előnézet figyelmeztető csíkja és forrás-címkék a HTML-riportban
  const badTmpRes = await renderPptxSlidePreviews(buf502, { tmpBaseDir: 'Z:\\nem_letezo_utvonal_12345_dolgozatjavito' });
  assert.strictEqual(badTmpRes.available, false, '5-I01: nem írható temp-mappa esetén available = false');
  assert(Array.isArray(badTmpRes.slides) && badTmpRes.slides.length === 0, '5-I01: nem írható temp-mappa esetén nincs dia-előnézet');
  assert(typeof badTmpRes.notice === 'string' && badTmpRes.notice.length > 0, '5-I01: nem írható temp-mappa esetén figyelmeztető szöveg szükséges');

  const ev502Skip = await evaluatePptxDocument(buf502, 'Képeket kísérő szövegek.pptx', 'Teszt', r502, { skipPreview: true });
  assert(typeof ev502Skip.slidePreviewNotice === 'string' && ev502Skip.slidePreviewNotice.length > 0, '5-I01/5-I03: skipPreview esetén slidePreviewNotice jelenjen meg');
  const html502Skip = generateStudentHtml(ev502Skip);
  assert(html502Skip.includes('slide-preview-notice'), '5-I03: a HTML-riportban is meg kell jelennie a dia-előnézet figyelmeztető csíkjának');
  assert(html502Skip.includes('Bemutató:'), '5-I07: PPTX riportban „Bemutató:” címke szerepeljen „Munkalap:” helyett');
  assert(!html502Skip.includes('Munkalap:'), '5-I07: PPTX riportban ne szerepeljen „Munkalap:” címke');

  const html501Zip = generateStudentHtml(evGoodZip);
  assert(html501Zip.includes('Leadás:'), '5-I07: ZIP riportban „Leadás:” címke szerepeljen „Munkalap:” helyett');
  assert(!html501Zip.includes('Munkalap:'), '5-I07: ZIP riportban ne szerepeljen „Munkalap:” címke');

  // 7/b. 5-I03: Részleges dia-előnézetnél (van kép ÉS van notice) mindkettő jelenjen meg a HTML-riportban
  const evPartialPrev = {
    ...ev502Skip,
    slidePreviews: [{ slideNumber: 1, dataUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==' }],
    slidePreviewNotice: 'Részleges dia-előnézet: az összesen 3 diából 1 jelenik meg (az 1,5 MB-os méretkorlát miatt). A hiányzó diák az eredeti PowerPoint bemutatóban tekinthetők meg.',
  };
  const htmlPartialPrev = generateStudentHtml(evPartialPrev);
  assert(htmlPartialPrev.includes('slide-previews-card'), '5-I03: részleges előnézetnél a galéria meg kell jelenjen');
  assert(htmlPartialPrev.includes('slide-preview-notice') && htmlPartialPrev.includes('3 diából 1'), '5-I03: részleges előnézetnél a hiányjelzés és darabszám is meg kell jelenjen a HTML-riportban');

  // 7/c. 5-I01: PPTX feltöltés azonnal mentődik az Office előnézet megvárása nélkül, majd utólag frissíthető a galéria
  const prevClassesForBg = classStore.loadClasses();
  const bgCls = {
    id: 'cls_5bg_test',
    name: '5.bg',
    students: [{ id: 'stu_5bg_1', name: 'Teszt Háttér' }],
  };
  classStore.saveClasses([...prevClassesForBg.filter((c) => c.id !== bgCls.id), bgCls]);
  const bgServer = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  try {
    const bgBase = `http://127.0.0.1:${bgServer.address().port}`;
    const fd = new FormData();
    fd.append('studentId', 'stu_5bg_1');
    fd.append('studentName', 'Teszt Háttér');
    fd.append('schoolYear', '2026-2027');
    fd.append('file', new Blob([buf502], { type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' }), 'Képeket kísérő szövegek.pptx');
    const t0 = Date.now();
    const bgRes = await fetch(`${bgBase}/api/sessions/${encodeURIComponent(bgCls.id)}/5_02_ppt_gyakorlat_1/evaluate-student`, {
      method: 'POST',
      body: fd,
    });
    const elapsedMs = Date.now() - t0;
    assert.strictEqual(bgRes.status, 200, '5-I01: PPTX feltöltés HTTP 200');
    const bgData = await bgRes.json();
    assert.strictEqual(bgData.evaluation.score, 23, '5-I01: azonnali 23/23 pontszám mentve');
    assert(elapsedMs < 3000, `5-I01: a mentés ne várja meg a PowerPoint COM-ot (eltelt: ${elapsedMs} ms)`);
    const savedImmediately = sessionStore.loadSession(bgCls.id, '5_02_ppt_gyakorlat_1', '2026-2027');
    assert(savedImmediately.records['stu_5bg_1'] && savedImmediately.records['stu_5bg_1'].evaluation.score === 23, '5-I01: a pontozás azonnal a munkamenetben van');
    const revBefore = savedImmediately.records['stu_5bg_1'].revision;

    // Utólagos előnézet-frissítés: megőrzi a revíziót, eltérő evaluatedAt esetén nem ír felül
    const ignoredUpdate = sessionStore.updateStudentSlidePreviews(
      bgCls.id, '5_02_ppt_gyakorlat_1', 'stu_5bg_1', '1999-01-01T00:00:00.000Z',
      { slidePreviews: [], slidePreviewNotice: 'hibás', slidePreviewPending: false }, '2026-2027'
    );
    assert.strictEqual(ignoredUpdate, null, '5-I01: eltérő evaluatedAt esetén ne írja felül az újabb értékelést');
    sessionStore.updateStudentSlidePreviews(
      bgCls.id, '5_02_ppt_gyakorlat_1', 'stu_5bg_1', bgData.evaluation.evaluatedAt,
      { slidePreviews: [{ slideNumber: 1, dataUrl: 'data:image/jpeg;base64,/9j/4AAQ' }], slidePreviewNotice: 'Részleges dia-előnézet: az összesen 3 diából 1 jelenik meg.', slidePreviewPending: false },
      '2026-2027'
    );
    const afterBg = sessionStore.loadSession(bgCls.id, '5_02_ppt_gyakorlat_1', '2026-2027');
    assert.strictEqual(afterBg.records['stu_5bg_1'].revision, revBefore, '5-I01: az utólagos előnézet-frissítés ne okozzon revízió-ütközést');
    assert.strictEqual(afterBg.records['stu_5bg_1'].evaluation.slidePreviewPending, false, '5-I01: frissítés után slidePreviewPending = false');
    assert.strictEqual(afterBg.records['stu_5bg_1'].evaluation.slidePreviews.length, 1, '5-I01: utólagos előnézet bekerült a mentésbe');
  } finally {
    await new Promise((resolve) => bgServer.close(resolve));
    classStore.saveClasses(prevClassesForBg);
  }

  // 8. 5-I04: Meglévő 6–8. évfolyamos osztálylista + mentett munkamenet megőrzése „Csak 5.” KRÉTA-importnál
  const prevClassesBackup = classStore.loadClasses();
  try {
    const legacy6a = {
      id: 'cls_6a_legacy',
      name: '6.a',
      students: [{ id: 'stu_6a_legacy_1', name: 'Teszt Hatodikos' }],
    };
    classStore.saveClasses([legacy6a]);
    sessionStore.setStudentEvaluation(
      legacy6a.id,
      '6_01_jegyzettomb',
      'stu_6a_legacy_1',
      { rubricId: '6_01_jegyzettomb', rubricTitle: 'Jegyzettömb', score: 17, maxScore: 17, percent: 100, grade: 5, items: [] },
      '2025/2026'
    );

    const wbKreta5 = new ExcelJS.Workbook();
    const wsKreta5 = wbKreta5.addWorksheet('Tanulók');
    wsKreta5.addRow(['Neve', 'B', 'C', 'D', 'E', 'F', 'Osztály']);
    wsKreta5.addRow(['KISS ANNA', '', '', '', '', '', '5.a']);
    wsKreta5.addRow(['NAGY BENCE', '', '', '', '', '', '6.a']);
    const kretaBuf5 = Buffer.from(await wbKreta5.xlsx.writeBuffer());
    const imported5 = await classStore.parseKretaExportBuffer(kretaBuf5, '5.');
    assert.strictEqual(imported5.length, 1, '5-I04: „5.” szűrővel csak az 5.a importálódjon');
    const preserved68 = classStore.loadClasses().filter((c) => !c.name.toLowerCase().startsWith('5.'));
    const merged = classStore.saveClasses([...preserved68, ...imported5]);
    assert(merged.some((c) => c.name === '5.a'), '5-I04: az új 5.a bekerült a névsorba');
    const kept6a = merged.find((c) => c.id === 'cls_6a_legacy');
    assert(kept6a && kept6a.students[0].id === 'stu_6a_legacy_1', '5-I04: a régi 6.a osztály és tanulóazonosító változatlan maradt');
    const keptSession = sessionStore.loadSession('cls_6a_legacy', '6_01_jegyzettomb', '2025/2026');
    assert(keptSession.records['stu_6a_legacy_1'] && keptSession.records['stu_6a_legacy_1'].evaluation.score === 17, '5-I04: a régi 6.a mentett munkamenet érintetlen maradt');
  } finally {
    classStore.saveClasses(prevClassesBackup);
  }

  // 9. 5. audit-kör: 5-P02, 5-P09, 5-P10, 5-P11, 5-Z07, 5-I06
  // 5-P02: egyetlen jó szó a rosszul formázott feliratban + csak endParaRPr méret -> 0/1 p; téma/elrendezés örökölt betűtípus -> 1/1 p
  const z502MixedRun = await JSZip.loadAsync(buf502);
  let s2Mixed = await z502MixedRun.file('ppt/slides/slide2.xml').async('string');
  s2Mixed = s2Mixed.replace(
    /<a:p\b[\s\S]*?<\/a:p>/i,
    `<a:p><a:r><a:rPr lang="hu-HU" sz="2000"><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:latin typeface="Arial Black"/></a:rPr><a:t xml:space="preserve">Utcai </a:t></a:r><a:r><a:rPr lang="hu-HU" sz="1200"><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill><a:latin typeface="Calibri"/></a:rPr><a:t>forgalom a naplementében</a:t></a:r><a:endParaRPr lang="hu-HU" sz="2000"/></a:p>`
  );
  z502MixedRun.file('ppt/slides/slide2.xml', s2Mixed);
  const ev502MixedRun = await evaluatePptxDocument(
    await z502MixedRun.generateAsync({ type: 'nodebuffer' }),
    'Képeket kísérő szövegek.pptx',
    'Teszt',
    r502,
    { skipPreview: true }
  );
  assert.strictEqual(ev502MixedRun.items.find((i) => i.id === 12).score, 0, '5-P02: részben Arial Black / részben Calibri felirat = 0/1 p');
  assert.strictEqual(ev502MixedRun.items.find((i) => i.id === 13).score, 0, '5-P02: vegyes 20pt/12pt méret (+ endParaRPr 20pt) = 0/1 p');
  assert.strictEqual(ev502MixedRun.items.find((i) => i.id === 14).score, 0, '5-P02: részben fehér / részben piros betűszín = 0/1 p');

  // 5-P02 öröklés: +mn-lt / theme minorFont = Arial Black örökölt betűtípus elfogadása
  const z502Inherit = await JSZip.loadAsync(buf502);
  let theme1 = await z502Inherit.file('ppt/theme/theme1.xml').async('string');
  theme1 = theme1.replace(/(<a:minorFont\b[\s\S]*?<a:latin\b[^>]*typeface=")[^"]+(")/i, '$1Arial Black$2');
  z502Inherit.file('ppt/theme/theme1.xml', theme1);
  let s2Inh = await z502Inherit.file('ppt/slides/slide2.xml').async('string');
  s2Inh = s2Inh.replace(/<a:latin\b[^>]*typeface="Arial Black"[^>]*\/>/gi, '');
  z502Inherit.file('ppt/slides/slide2.xml', s2Inh);
  const ev502Inherit = await evaluatePptxDocument(
    await z502Inherit.generateAsync({ type: 'nodebuffer' }),
    'Képeket kísérő szövegek.pptx',
    'Teszt',
    r502,
    { skipPreview: true }
  );
  assert.strictEqual(ev502Inherit.items.find((i) => i.id === 12).score, 1, '5-P02: témából örökölt Arial Black betűtípus = 1/1 p');

  // 5-P10: átnevezett üres elrendezés (p:cSld@name="Saját sablon"), változatlan blank szerkezettel -> 23/23 p; rejtett dia -> diaszám 0/1 p
  const z502RenamedLayout = await JSZip.loadAsync(buf502);
  for (const lf of Object.keys(z502RenamedLayout.files).filter((f) => /^ppt\/slideLayouts\/slideLayout\d+\.xml$/i.test(f))) {
    const lxml = await z502RenamedLayout.file(lf).async('string');
    if (/type="blank"|name="Üres"|name="Blank"/i.test(lxml)) {
      z502RenamedLayout.file(lf, lxml.replace(/name="[^"]+"/i, 'name="Saját sablon"'));
    }
  }
  const ev502RenLay = await evaluatePptxDocument(
    await z502RenamedLayout.generateAsync({ type: 'nodebuffer' }),
    'Képeket kísérő szövegek.pptx',
    'Teszt',
    r502,
    { skipPreview: true }
  );
  assert.strictEqual(ev502RenLay.score, 23, `5-P10: átnevezett üres elrendezés mellett 23/23 p (kapott: ${ev502RenLay.score})`);

  const z502Hidden = await JSZip.loadAsync(buf502);
  const s3Hid = (await z502Hidden.file('ppt/slides/slide3.xml').async('string')).replace(/<p:sld\b/i, '<p:sld show="0"');
  z502Hidden.file('ppt/slides/slide3.xml', s3Hid);
  const ev502Hidden = await evaluatePptxDocument(
    await z502Hidden.generateAsync({ type: 'nodebuffer' }),
    'Képeket kísérő szövegek.pptx',
    'Teszt',
    r502,
    { skipPreview: true }
  );
  assert.strictEqual(ev502Hidden.items.find((i) => i.id === 2).score, 0, '5-P10: rejtett dia esetén a diaszám tétel = 0/1 p');

  // 5-P09: plusz kis kiegészítő kép beszúrva a 2. dia elejére (pictures[0]) -> a fő kép pontjai megmaradnak (23/23)
  const z502ExtraPic = await JSZip.loadAsync(buf502);
  let s2Extra = await z502ExtraPic.file('ppt/slides/slide2.xml').async('string');
  const tinyPicXml = '<p:pic><p:nvPicPr><p:cNvPr id="999" name="Kis ikon"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId999"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="100000" y="100000"/><a:ext cx="300000" cy="300000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>';
  s2Extra = s2Extra.replace(/(<p:pic\b)/i, `${tinyPicXml}$1`);
  z502ExtraPic.file('ppt/slides/slide2.xml', s2Extra);
  const ev502ExtraPic = await evaluatePptxDocument(
    await z502ExtraPic.generateAsync({ type: 'nodebuffer' }),
    'Képeket kísérő szövegek.pptx',
    'Teszt',
    r502,
    { skipPreview: true }
  );
  assert.strictEqual(ev502ExtraPic.score, 23, `5-P09: plusz kis kép a fő kép előtt nem rontja el a 23/23 pontot (kapott: ${ev502ExtraPic.score})`);

  // 5-P11: 5/04 2. dia háttere azonos színnel, de eltérő átlátszósággal (alpha=50000) -> #27 = 0/1 p; azonos szín RGB vs témaszín -> #27 = 1/1 p
  const z504AlphaBg = await JSZip.loadAsync(buf504Base);
  let s2AlphaBg = await z504AlphaBg.file('ppt/slides/slide2.xml').async('string');
  s2AlphaBg = s2AlphaBg.replace('<a:srgbClr val="FFF4EE"/>', '<a:srgbClr val="FFF4EE"><a:alpha val="50000"/></a:srgbClr>');
  z504AlphaBg.file('ppt/slides/slide2.xml', s2AlphaBg);
  const ev504AlphaBg = await evaluatePptxDocument(
    await z504AlphaBg.generateAsync({ type: 'nodebuffer' }),
    'A szabadság madarai.pptx',
    'Teszt',
    r504,
    { skipPreview: true }
  );
  assert.strictEqual(ev504AlphaBg.items.find((i) => i.id === 27).score, 0, '5-P11: eltérő átlátszóságú háttér nem egyezik az 1. dia hátterével = 0/1 p');

  const z504ThemeBg = await JSZip.loadAsync(buf504Base);
  let th504 = await z504ThemeBg.file('ppt/theme/theme1.xml').async('string');
  th504 = th504.replace(/(<a:lt2\b[^>]*>[\s\S]*?<a:srgbClr\b[^>]*val=")[^"]+(")/i, '$1FFF4EE$2');
  z504ThemeBg.file('ppt/theme/theme1.xml', th504);
  let s2ThemeBg = await z504ThemeBg.file('ppt/slides/slide2.xml').async('string');
  s2ThemeBg = s2ThemeBg.replace('<a:srgbClr val="FFF4EE"/>', '<a:schemeClr val="bg2"/>');
  z504ThemeBg.file('ppt/slides/slide2.xml', s2ThemeBg);
  const ev504ThemeBg = await evaluatePptxDocument(
    await z504ThemeBg.generateAsync({ type: 'nodebuffer' }),
    'A szabadság madarai.pptx',
    'Teszt',
    r504,
    { skipPreview: true }
  );
  assert.strictEqual(ev504ThemeBg.items.find((i) => i.id === 27).score, 1, '5-P11: azonos vizuális háttérszín (RGB vs. témaszín) = 1/1 p');

  // 5-P11 (clrMapOvr): 2. dia saját overrideClrMapping-gal bg2="dk2"-re (#44546A) irányítva -> #27 = 0/1 p
  const z504ClrOvr = await JSZip.loadAsync(await z504ThemeBg.generateAsync({ type: 'nodebuffer' }));
  let s2ClrOvr = await z504ClrOvr.file('ppt/slides/slide2.xml').async('string');
  s2ClrOvr = s2ClrOvr.replace(
    /<p:clrMapOvr\b[\s\S]*?<\/p:clrMapOvr>/i,
    '<p:clrMapOvr><a:overrideClrMapping bg1="lt1" tx1="dk1" bg2="dk2" tx2="lt2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/></p:clrMapOvr>'
  );
  z504ClrOvr.file('ppt/slides/slide2.xml', s2ClrOvr);
  const ev504ClrOvr = await evaluatePptxDocument(
    await z504ClrOvr.generateAsync({ type: 'nodebuffer' }),
    'A szabadság madarai.pptx',
    'Teszt',
    r504,
    { skipPreview: true }
  );
  assert.strictEqual(ev504ClrOvr.items.find((i) => i.id === 27).score, 0, '5-P11: dia saját overrideClrMapping (bg2->dk2) eltérő háttérszín = 0/1 p');

  // 5-P02 (2. téma a slideMaster kapcsolatán át): theme1.xml=Calibri, theme2.xml=Arial Black, slideMaster1->theme2.xml -> #12 = 1/1 p
  const z502Theme2 = await JSZip.loadAsync(buf502);
  const thOrig = await z502Theme2.file('ppt/theme/theme1.xml').async('string');
  z502Theme2.file('ppt/theme/theme2.xml', thOrig.replace(/(<a:minorFont\b[\s\S]*?<a:latin\b[^>]*typeface=")[^"]+(")/i, '$1Arial Black$2'));
  const mRels = await z502Theme2.file('ppt/slideMasters/_rels/slideMaster1.xml.rels').async('string');
  z502Theme2.file('ppt/slideMasters/_rels/slideMaster1.xml.rels', mRels.replace(/theme\/theme1\.xml/gi, 'theme/theme2.xml'));
  const s2Th2 = (await z502Theme2.file('ppt/slides/slide2.xml').async('string')).replace(/<a:latin\b[^>]*typeface="Arial Black"[^>]*\/>/gi, '');
  z502Theme2.file('ppt/slides/slide2.xml', s2Th2);
  const ev502Theme2 = await evaluatePptxDocument(
    await z502Theme2.generateAsync({ type: 'nodebuffer' }),
    'Képeket kísérő szövegek.pptx',
    'Teszt',
    r502,
    { skipPreview: true }
  );
  assert.strictEqual(ev502Theme2.items.find((i) => i.id === 12).score, 1, '5-P02: slideMaster által hivatkozott 2. témából örökölt Arial Black = 1/1 p');

  // 5-P09 (ugyanaz a fő kép + JPEG COM megjegyzés):
  // a) apró 0.5x0.5M EMU-s eredeti fotó + teljes diás idegen háttérkép -> #9 (eredeti kép) = 0/1 p
  const z502SplitPic = await JSZip.loadAsync(buf502);
  let s2Split = await z502SplitPic.file('ppt/slides/slide2.xml').async('string');
  const s2RelsSplit = await z502SplitPic.file('ppt/slides/_rels/slide2.xml.rels').async('string');
  const otherJpg = await z502SplitPic.file('ppt/media/image2.jpeg')?.async('nodebuffer')
    || await z502SplitPic.file('ppt/media/image2.jpg')?.async('nodebuffer')
    || fs.readFileSync(path.join(ROOT, 'src/etalon/5_02_ppt_gyakorlat_1/forgalom 2.jpg'));
  z502SplitPic.file('ppt/media/idegen_bg.jpg', otherJpg);
  z502SplitPic.file(
    'ppt/slides/_rels/slide2.xml.rels',
    s2RelsSplit.replace('</Relationships>', '<Relationship Id="rId988" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/idegen_bg.jpg"/></Relationships>')
  );
  // Az eredeti képet kicsinyítjük (500000x500000), elé/mögé pedig beteszünk egy teljes diás idegen háttérképet
  s2Split = s2Split.replace(/(<p:pic\b[\s\S]*?<a:ext\b[^>]*cx=")\d+("[^>]*cy=")\d+(")/i, '$1500000$2500000$3');
  const bigForeignPic = '<p:pic><p:nvPicPr><p:cNvPr id="988" name="Idegen háttér"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId988"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="12192000" cy="6858000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>';
  s2Split = s2Split.replace(/(<p:pic\b)/i, `${bigForeignPic}$1`);
  z502SplitPic.file('ppt/slides/slide2.xml', s2Split);
  const ev502SplitPic = await evaluatePptxDocument(
    await z502SplitPic.generateAsync({ type: 'nodebuffer' }),
    'Képeket kísérő szövegek.pptx',
    'Teszt',
    r502,
    { skipPreview: true }
  );
  assert.strictEqual(ev502SplitPic.items.find((i) => i.id === 9).score, 0, '5-P09: apró jó fotó + teljes idegen háttérkép esetén #9 = 0/1 p');

  // b) JPEG COM megjegyzéssel bővített eredeti fotó (képadat érintetlen) -> #9 = 1/1 p (23/23)
  const z502ComJpg = await JSZip.loadAsync(buf502);
  const origImgPath = Object.keys(z502ComJpg.files).find((f) => /^ppt\/media\/image1\.(jpg|jpeg)$/i.test(f));
  if (origImgPath) {
    const origJpgBuf = await z502ComJpg.file(origImgPath).async('nodebuffer');
    const comPayload = Buffer.from('Teszt megjegyzés', 'utf8');
    const comSeg = Buffer.concat([Buffer.from([0xff, 0xfe, 0x00, comPayload.length + 2]), comPayload]);
    const jpgWithCom = Buffer.concat([origJpgBuf.slice(0, 2), comSeg, origJpgBuf.slice(2)]);
    z502ComJpg.file(origImgPath, jpgWithCom);
    const ev502ComJpg = await evaluatePptxDocument(
      await z502ComJpg.generateAsync({ type: 'nodebuffer' }),
      'Képeket kísérő szövegek.pptx',
      'Teszt',
      r502,
      { skipPreview: true }
    );
    assert.strictEqual(ev502ComJpg.items.find((i) => i.id === 9).score, 1, '5-P09: JPEG COM megjegyzéssel bővített, azonos képadatú fotó = 1/1 p');

    // c) Újrakódolt/újratömörített, azonos 1280x768 méretű JPEG (eltérő képadat) -> #9 előzetes 1/1 p, tanári jóváhagyásra jelölve
    const z502Recomp = await JSZip.loadAsync(buf502);
    const recompBuf = Buffer.from(origJpgBuf);
    // Módosítunk 1 bájtot a SOS utáni képadat végén, hogy eltérő legyen a pixelHash is, miközben az 1280x768 SOF méret megmarad
    recompBuf[recompBuf.length - 4] ^= 0x55;
    z502Recomp.file(origImgPath, recompBuf);
    const ev502Recomp = await evaluatePptxDocument(
      await z502Recomp.generateAsync({ type: 'nodebuffer' }),
      'Képeket kísérő szövegek.pptx',
      'Teszt',
      r502,
      { skipPreview: true }
    );
    const it9Recomp = ev502Recomp.items.find((i) => i.id === 9);
    assert.strictEqual(it9Recomp.score, 1, '5-P09: újratömörített 1280x768 fotó előzetes 1/1 p');
    assert.strictEqual(it9Recomp.needsReview, true, '5-P09: újratömörített fotó tanári jóváhagyásra kerül (needsReview=true)');
    assert.strictEqual(ev502Recomp.isProvisional, true, '5-P09: újratömörített fotónál az értékelés előzetes (isProvisional=true)');
  }

  // 5-P10 (Blank-re átnevezett, 2 helyőrzős obj elrendezés -> #4 = 0/1 p)
  const z502FakeBlank = await JSZip.loadAsync(buf502);
  for (const lf of Object.keys(z502FakeBlank.files).filter((f) => /^ppt\/slideLayouts\/slideLayout\d+\.xml$/i.test(f))) {
    const lxml = await z502FakeBlank.file(lf).async('string');
    if (/type="blank"/i.test(lxml)) {
      const fakeObj = lxml
        .replace(/type="blank"/i, 'type="obj"')
        .replace(/name="[^"]+"/i, 'name="Blank"')
        .replace('</p:spTree>', '<p:sp><p:nvSpPr><p:cNvPr id="50" name="Title"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr></p:sp><p:sp><p:nvSpPr><p:cNvPr id="51" name="Body"/><p:cNvSpPr/><p:nvPr><p:ph type="body"/></p:nvPr></p:nvSpPr></p:sp></p:spTree>');
      z502FakeBlank.file(lf, fakeObj);
    }
  }
  const ev502FakeBlank = await evaluatePptxDocument(
    await z502FakeBlank.generateAsync({ type: 'nodebuffer' }),
    'Képeket kísérő szövegek.pptx',
    'Teszt',
    r502,
    { skipPreview: true }
  );
  assert.strictEqual(ev502FakeBlank.items.find((i) => i.id === 4).score, 0, '5-P10: Blank névre átnevezett 2 helyőrzős obj elrendezés = 0/1 p');

  // 5-Z07: UTF-16 BE BOM-os .txt dekódolás és 1200 karakter feletti csonkolásjelzés
  const longText = 'Árvíztűrő tükörfúrógép. '.repeat(70); // > 1600 karakter
  const utf16leBuf = Buffer.from(longText, 'utf16le');
  const utf16beBody = Buffer.alloc(utf16leBuf.length);
  for (let i = 0; i + 1 < utf16leBuf.length; i += 2) {
    utf16beBody[i] = utf16leBuf[i + 1];
    utf16beBody[i + 1] = utf16leBuf[i];
  }
  const utf16beBuf = Buffer.concat([Buffer.from([0xfe, 0xff]), utf16beBody]);
  const zUtf16Be = new JSZip();
  zUtf16Be.file('Informatika/Operációs rendszer.txt', utf16beBuf);
  const evUtf16Be = await evaluateZipFolderSubmission(await zUtf16Be.generateAsync({ type: 'nodebuffer' }), 'utf16be.zip', 'Teszt', r501);
  const txtCheck3 = evUtf16Be.items.find((i) => i.id === 3).checks[0];
  assert(txtCheck3.previewText.startsWith('Árvíztűrő tükörfúrógép.'), '5-Z07: UTF-16 BE BOM ékezetes szöveg helyesen dekódolódik');
  assert.strictEqual(txtCheck3.previewTruncated, true, '5-Z07: 1200 karakter felett previewTruncated = true');
  assert(txtCheck3.previewText.includes('Csonkolva:'), '5-Z07: 1200 karakter felett egyértelmű csonkolásjelzés jelenik meg');

  // 5/01 ékezethibás/eltérő nevű mappa és fájl pontos hibaüzenete + figyelmeztetési listája (szigorú 0/1 pontozással)
  const zTypo501 = new JSZip();
  zTypo501.file('Informatika/Számitogépház/Számitogépház.bmp', tinyBmp);
  zTypo501.file('Informatika/csaladi_foto.jpg', tinyBmp);
  zTypo501.file('Egér/Operációs rendszer.txt', 'szöveg');
  zTypo501.file('Informatika/egyeb.bmp', tinyBmp);
  zTypo501.file('Informatika/Monitor/Monitr.bmp', tinyBmp);
  const evTypo501 = await evaluateZipFolderSubmission(await zTypo501.generateAsync({ type: 'nodebuffer' }), 'elirt.zip', 'Teszt', r501);
  const dirItemSzg = evTypo501.items.find((i) => i.id === 11); // Számítógépház mappa
  assert.strictEqual(dirItemSzg.score, 0, 'Ékezethibás Számitogépház mappa = 0/1 p');
  assert(dirItemSzg.checks[0].detail.includes('ékezethibás néven található: „Informatika/Számitogépház”'), 'Ékezethibás mappánál pontos okot ír ki');
  const bmpItemSzg = evTypo501.items.find((i) => i.id === 14); // Számítógépház.bmp
  assert.strictEqual(bmpItemSzg.score, 0, 'Ékezethibás Számitogépház.bmp = 0/1 p');
  assert(bmpItemSzg.checks[0].detail.includes('Informatika/Számitogépház/Számitogépház.bmp'), 'Ékezethibás fájlnál kiírja a talált nevet');
  // Másodlagos helyen lévő egybetűs elírás (Monitr.bmp) előbbre sorolódik, mint a fő helyen lévő egyeb.bmp
  const bmpItemMon = evTypo501.items.find((i) => i.id === 8);
  assert(bmpItemMon.checks[0].detail.includes('elírt néven található: „Informatika/Monitor/Monitr.bmp”'), 'Monitr.bmp elírás megelőzi az egyeb.bmp-t');
  // Közös besorolás: Egér/Operációs rendszer.txt -> Rossz mappában; csaladi_foto.jpg -> Nem várt fájl; Számitogépház.bmp & Monitr.bmp -> Eltérő nevű
  assert(evTypo501.warnings.some((w) => w.startsWith('Rossz mappában lévő fájl(ok):') && w.includes('Egér/Operációs rendszer.txt')), 'Egér/Operációs rendszer.txt rossz mappába sorolódik');
  assert(evTypo501.warnings.some((w) => w.startsWith('Nem várt fájl(ok) a csomagban:') && w.includes('Informatika/csaladi_foto.jpg')), 'csaladi_foto.jpg nem várt fájlba sorolódik');
  assert(
    evTypo501.warnings.some((w) => w.startsWith('Előírttól eltérő nevű fájl(ok):') && w.includes('Informatika/Számitogépház/Számitogépház.bmp') && !w.includes('Egér/Operációs rendszer.txt') && !w.includes('csaladi_foto.jpg')),
    'Előírttól eltérő nevű fájlok kizárólag a valóban elírt/ékezethibás fájlokat tartalmazzák'
  );

  // 5-I06: Élő rubrika-metaadatok (rubricMeta) a getRubricEtalon válaszban
  const et502 = getRubricEtalon('5_02_ppt_gyakorlat_1');
  assert(et502 && et502.rubricMeta, '5-I06: rubricMeta jelen van az etalon válaszban');
  assert.strictEqual(et502.rubricMeta.rubricVersion, '2026.6', '5-I06: rubricMeta.rubricVersion = 2026.6');
  assert.strictEqual(et502.rubricMeta.expectedFilename, 'Képeket kísérő szövegek.pptx', '5-I06: rubricMeta.expectedFilename a rubrikából jön');
  const et501 = getRubricEtalon('5_01_mappa_fajlkezeles');
  assert.strictEqual(et501.rubricMeta.manualReviewItemIds.length, 9, '5-I06: 5/01 9 kézi jóváhagyásos tétel azonosítója a rubrikából jön');

  console.log('PASS [5. évfolyam] ZIP mappa-/fájlkezelés és PowerPoint motorok, előnézetek és negatív próbák rendben.');
}

(async () => {
  try {
    await testGradeThresholdsConsistency();
    await testAllEtalons();
    await testEmptyWordStability();
    await testGrade5ZipAndPptx();
    await testExcelIfBoundaryAndLiterals();
    await testExcelFormulaStructureAndOrder();
    await testTxtStrictness();
    await testRubricVersions();
    await testDuplicateStudentNamesAndSummary();
    await testSchoolYearIsolationAndCorruptionBackup();
    await testWordImagesStylesAndMissingParagraphs();
    await testWordTabsTocPageAndCaptions();
    await testExcelSheetSelectionAndWebExcelComment();
    await testExcelCacheBordersAndNumFmt();
    await testHttpApiAndRevisionConflict();
    console.log('\nMINDEN REGRESSZIÓS TESZT SIKERES!');
  } finally {
    fs.rmSync(TEST_DATA_DIR, { recursive: true, force: true });
  }
})().catch((err) => {
  console.error('TESZT HIBA:', err);
  process.exit(1);
});
