const assert = require('assert');
const fs = require('fs');
const path = require('path');
const JSZip = require('jszip');
const ExcelJS = require('exceljs');

const { getAllRubrics, getRubricById } = require('../src/rubrics');
const { calculateGrade, buildThresholds } = require('../src/evaluator/helpers');
const { evaluateTxtDocument } = require('../src/evaluator/txtEngine');
const { evaluateWordDocument } = require('../src/evaluator/wordEngine');
const { evaluateWorkbook } = require('../src/evaluator/engine');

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

async function testTxtStrictness() {
  const r601 = getRubricById('6_01_jegyzettomb');
  const perfect = fs.readFileSync(path.join(ROOT, 'src/etalon/6_01_jegyzettomb/Megoldás.txt'), 'utf8');
  const evExtra = await evaluateTxtDocument(Buffer.from("Dob'bele, itt van a motorcsónak,\r\n" + perfect, 'utf8'), 'Szövegszerkesztés teszt.txt', 'Teszt', r601);
  assert.strictEqual(evExtra.score, 15, '4x beillesztésnél levonás (15/17)');
  const evAccent = await evaluateTxtDocument(Buffer.from(perfect.replace(/motorcsónak/g, 'motorcsonak'), 'utf8'), 'Szövegszerkesztés teszt.txt', 'Teszt', r601);
  assert.strictEqual(evAccent.score, 11, 'ékezethibás motorcsonak szigorú elutasítás (11/17)');
  console.log('PASS [TXT] 6/01 szigorúsági és levonási tesztek rendben.');
}

(async () => {
  await testGradeThresholdsConsistency();
  await testAllEtalons();
  await testEmptyWordStability();
  await testExcelIfBoundaryAndLiterals();
  await testTxtStrictness();
  console.log('\nMINDEN REGRESSZIÓS TESZT SIKERES!');
})().catch((err) => {
  console.error('TESZT HIBA:', err);
  process.exit(1);
});
