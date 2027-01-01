const fs = require('fs');
const path = require('path');
const { buildThresholds } = require('../evaluator/helpers');

const r5_01 = require('./5_01_mappa_fajlkezeles.json');
const r5_02 = require('./5_02_ppt_gyakorlat_1.json');
const r5_03 = require('./5_03_ppt_gyakorlat_2.json');
const r5_04 = require('./5_04_ppt_temazaro.json');

const r6_01 = require('./6_01_jegyzettomb.json');
const r6_02 = require('./6_02_betu_bekezdes.json');
const r6_03 = require('./6_03_csillagasz.json');
const r6_04 = require('./6_04_ludas_patika.json');

const r7_01 = require('./7_01_word_ismetles.json');
const r7_02 = require('./7_02_tablazatok.json');
const r7_03 = require('./7_03_tablazat_tabulator.json');
const r7_04 = require('./7_04_naprendszer_tz.json');

const r01 = require('./01_arosszehasonlitas.json');
const r02 = require('./02_ki_mit_tud.json');
const r03 = require('./03_szallodai_nyilvantartas.json');
const r04 = require('./04_temazaro.json');

const ETALON_ROOT = path.join(__dirname, '..', 'etalon');
const DEFAULT_RUBRIC_VERSION = '2026.2';

const RUBRICS = [
  r5_01,
  r5_02,
  r5_03,
  r5_04,
  r6_01,
  r6_02,
  r6_03,
  r6_04,
  r7_01,
  r7_02,
  r7_03,
  r7_04,
  { ...r01, gradeLevel: 8, subject: 'Excel', fileType: 'xlsx', exportShortName: 'Gyakorlati jegy 01' },
  { ...r02, gradeLevel: 8, subject: 'Excel', fileType: 'xlsx', exportShortName: 'Gyakorlati jegy 02' },
  { ...r03, gradeLevel: 8, subject: 'Excel', fileType: 'xlsx', exportShortName: 'Gyakorlati jegy 03' },
  { ...r04, gradeLevel: 8, subject: 'Excel', fileType: 'xlsx', exportShortName: 'Témazáró dolgozat' },
].map((r) => ({ ...r, rubricVersion: r.rubricVersion || DEFAULT_RUBRIC_VERSION }));

function computeCheckMax(check) {
  if (!check) return 0;
  switch (check.type) {
    case 'merge':
      return 2;
    case 'row_contents':
    case 'custom_format_cells':
      return Array.isArray(check.cells) ? check.cells.length : 0;
    case 'diagonal_border_cells':
      if (typeof check.points === 'number') return check.points;
      if (Array.isArray(check.cells)) return check.cells.length;
      if (check.range) {
        const parts = check.range.split(':');
        if (parts.length === 2) {
          const c1 = parts[0].charCodeAt(0);
          const c2 = parts[1].charCodeAt(0);
          const r1 = parseInt(parts[0].slice(1), 10);
          const r2 = parseInt(parts[1].slice(1), 10);
          return (Math.abs(c2 - c1) + 1) * (Math.abs(r2 - r1) + 1);
        }
        return 1;
      }
      return 0;
    case 'func_range_rows':
      return (check.items || []).reduce((sum, it) => {
        if (check.pointsPerItem === 1) return sum + 1;
        let p = 2;
        if (it.unit) p += 1;
        if (it.checkBoldCenter) p += 1;
        if (it.checkCenter) p += 1;
        return sum + p;
      }, 0);
    case 'if_formula_rows':
      return (check.items || []).reduce((sum, it) => sum + (it.points || 3), 0);
    case 'arithmetic_rows': {
      const rows = (check.rowEnd - check.rowStart) + 1;
      let perRow = check.op === 'sub_and_mul' ? 2 : 1;
      if (check.op !== 'sub_and_mul' && check.requireAbs) perRow += 1;
      if (check.format === 'nap' || check.format === 'ft_0dec' || check.format === '2dec') perRow += 1;
      if (check.format === 'usd_2dec') perRow += 2;
      return rows * perRow;
    }
    case 'discount_rows_hotel':
    case 'discount_rows_warehouse':
      return ((check.rowEnd - check.rowStart) + 1) * 2;
    case 'word_indent':
    case 'word_spacing':
    case 'word_run_style':
    case 'word_font_size':
      if (check.perParagraph) {
        if (check.paragraphRange) return (check.paragraphRange[1] - check.paragraphRange[0]) + 1;
        if (Array.isArray(check.paragraphsContains)) return check.paragraphsContains.length;
      }
      return typeof check.points === 'number' ? check.points : 0;
    case 'word_substrings_style':
      if (check.allMustMatch && typeof check.points === 'number') return check.points;
      return (check.items || []).reduce((sum, it) => sum + ((check.props || []).length * (it.pointsPerProp || 1)), 0);
    case 'word_symbols_row':
      return (check.expectedCount || 4) * 2 + 1;
    case 'word_image':
    case 'pptx_text_shape':
    case 'pptx_image':
    case 'pptx_audi_logo':
    case 'pptx_stop_sign':
    case 'pptx_animations':
      return (check.parts || []).reduce((sum, p) => sum + (p.points || 0), 0);
    case 'word_table_texts':
      return (check.expectedTexts || []).length;
    case 'word_heading_applied':
      return (check.expectedHeadings || []).length;
    case 'word_table_colors':
      if (check.alternatingOrange) return check.points || 2;
      return Array.isArray(check.blocks) ? check.blocks.length : (check.colors || []).length;
    case 'word_caption':
      return 2;
    case 'word_toc_title_color':
      return check.points || 1;
    default:
      return typeof check.points === 'number' ? check.points : 0;
  }
}

function buildRubricKey(rubric) {
  let totalMax = 0;
  const items = (rubric.items || []).map((item) => {
    const checks = (item.checks || []).map((ch) => {
      const max = computeCheckMax(ch);
      return { label: ch.label || ch.type, points: max };
    });
    const itemMax = checks.reduce((s, c) => s + c.points, 0);
    totalMax += itemMax;
    return {
      id: item.id,
      title: item.title,
      points: itemMax,
      checks,
    };
  });

  return {
    totalMax,
    thresholds: buildThresholds(totalMax),
    items,
  };
}

function getAllRubrics() {
  return RUBRICS.map((r) => {
    const key = buildRubricKey(r);
    return {
      id: r.id,
      rubricVersion: r.rubricVersion,
      gradeLevel: r.gradeLevel,
      subject: r.subject,
      fileType: r.fileType,
      title: r.title,
      shortTitle: r.shortTitle,
      description: r.description,
      itemCount: r.items.length,
      maxScore: key.totalMax,
    };
  });
}

function getRubricById(id) {
  return RUBRICS.find((r) => r.id === id) || null;
}

function getRubricEtalon(id) {
  const rubric = getRubricById(id);
  if (!rubric) return null;

  const dir = path.join(ETALON_ROOT, rubric.id);
  let assignmentText = '';
  const assets = [];

  if (fs.existsSync(dir)) {
    const files = fs.readdirSync(dir);
    for (const file of files) {
      const full = path.join(dir, file);
      if (!fs.statSync(full).isFile()) continue;
      if (file.toLowerCase() === 'feladatkiírás.txt' || file.toLowerCase() === 'feladatkiiras.txt') {
        assignmentText = fs.readFileSync(full, 'utf8');
      } else {
        const isImage = /\.(jpg|jpeg|png|webp|gif)$/i.test(file);
        assets.push({
          filename: file,
          isImage,
          url: `/api/rubrics/${encodeURIComponent(rubric.id)}/asset/${encodeURIComponent(file)}`,
        });
      }
    }
  }

  const rubricKey = buildRubricKey(rubric);
  const fnCheck = (rubric.items || [])
    .flatMap((it) => it.checks || [])
    .find((ch) => ch.type === 'filename_exact' && (ch.expected || (Array.isArray(ch.accepted) && ch.accepted[0])));
  const expectedFilename = fnCheck
    ? `${fnCheck.expected || fnCheck.accepted[0]}.${rubric.fileType || 'pptx'}`
    : null;
  const manualReviewItemIds = (rubric.items || [])
    .filter((it) => (it.checks || []).some((ch) => ch.requireNonEmpty))
    .map((it) => it.id);

  return {
    id: rubric.id,
    rubricVersion: rubric.rubricVersion,
    gradeLevel: rubric.gradeLevel,
    subject: rubric.subject,
    fileType: rubric.fileType,
    title: rubric.title,
    shortTitle: rubric.shortTitle,
    assignmentText,
    rubricKey,
    rubricMeta: {
      rubricVersion: rubric.rubricVersion,
      itemCount: rubric.items.length,
      totalMax: rubricKey.totalMax,
      fileType: rubric.fileType,
      expectedFilename,
      manualReviewItemIds,
    },
    assets,
  };
}

function getRubricAssetPath(id, filename) {
  const rubric = getRubricById(id);
  if (!rubric) return null;
  const safeName = path.basename(String(filename || ''));
  const full = path.join(ETALON_ROOT, rubric.id, safeName);
  if (!fs.existsSync(full) || !fs.statSync(full).isFile()) return null;
  return full;
}

module.exports = {
  getAllRubrics,
  getRubricById,
  getRubricEtalon,
  getRubricAssetPath,
};
