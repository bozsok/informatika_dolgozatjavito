const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const NO_POWERPOINT_NOTICE =
  'A gépen nem található telepített Microsoft PowerPoint (vagy a dia-előnézet nem volt elkészíthető), ezért a diák képi előnézete nem tölthető be. A pontozás ettől függetlenül teljes értékű.';
const PREVIEW_DISABLED_NOTICE =
  'A diák képi előnézete jelenleg ki van kapcsolva; a vizuális ellenőrzéshez az eredeti PowerPoint bemutató nyitható meg.';
const PREVIEW_PENDING_NOTICE =
  'A diák képi előnézetének elkészítése folyamatban van a háttérben; néhány másodperc múlva automatikusan frissül.';

const MAX_TOTAL_PREVIEW_BYTES = 1.5 * 1024 * 1024;
const MAX_PENDING_QUEUE = 4;

/**
 * Windows PowerPoint COM alapú diánkénti JPG előnézet generálása.
 * Ha a gépen nincs PowerPoint vagy bármilyen hiba történik, hibát nem dob,
 * hanem { available: false, slides: [], notice } értékkel tér vissza.
 */
// Sorbaállítási lánc: egy időben csak egy PowerPoint COM export futhat (versenyhelyzet ellen)
let previewQueue = Promise.resolve();
let pendingPreviewCount = 0;

async function renderPptxSlidePreviews(buffer, options = {}) {
  if (options.skipPreview || process.env.SKIP_PPTX_PREVIEW === '1') {
    return { available: false, slides: [], notice: options.silentSkip ? '' : PREVIEW_DISABLED_NOTICE };
  }
  if (process.platform !== 'win32') {
    return { available: false, slides: [], notice: NO_POWERPOINT_NOTICE };
  }
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    return { available: false, slides: [], notice: '' };
  }
  if (pendingPreviewCount >= MAX_PENDING_QUEUE) {
    return { available: false, slides: [], notice: NO_POWERPOINT_NOTICE };
  }

  pendingPreviewCount += 1;
  const run = previewQueue
    .then(() => renderPptxSlidePreviewsSerialized(buffer, options))
    .finally(() => {
      pendingPreviewCount = Math.max(0, pendingPreviewCount - 1);
    });
  previewQueue = run.catch(() => {});
  return run;
}

async function renderPptxSlidePreviewsSerialized(buffer, options = {}) {
  const maxWidth = Number(options.maxWidth) || 720;
  const maxSlides = Number(options.maxSlides) || 20;
  const timeoutMs = Number(options.timeoutMs) || 15000;
  const baseTmpDir = options.tmpBaseDir || os.tmpdir();

  let tmpDir = '';

  const psScript = `
param([string]$InFile, [string]$OutDir, [int]$MaxW, [int]$MaxSlides)
$ErrorActionPreference = 'Stop'
$ppt = $null
$pres = $null
$hadExisting = $false
$origSec = $null
try {
  try {
    $existing = [Runtime.InteropServices.Marshal]::GetActiveObject('PowerPoint.Application')
    if ($existing) { $hadExisting = $true }
  } catch {}
  $ppt = New-Object -ComObject PowerPoint.Application
  $origSec = $ppt.AutomationSecurity
  $ppt.AutomationSecurity = 3 # msoAutomationSecurityForceDisable (makrók kényszerített tiltása)
  if ([int]$ppt.AutomationSecurity -ne 3) {
    throw "A PowerPoint makrótiltás (AutomationSecurity=3) nem állítható be."
  }
  $pres = $ppt.Presentations.Open($InFile, $true, $true, $false)
  $totalSlides = [int]$pres.Slides.Count
  $swW = [double]$pres.PageSetup.SlideWidth
  $swH = [double]$pres.PageSetup.SlideHeight
  if ($swW -le 0 -or $swH -le 0) { $swW = 16; $swH = 9 }
  $outW = $MaxW
  $outH = [int][Math]::Round($outW * ($swH / $swW))
  $idx = 0
  foreach ($s in $pres.Slides) {
    $idx++
    if ($idx -gt $MaxSlides) { break }
    $outJpg = Join-Path $OutDir ("slide_" + $idx.ToString("000") + ".jpg")
    $s.Export($outJpg, "JPG", $outW, $outH)
  }
  Write-Output ("OK:" + $totalSlides)
} catch {
  Write-Error $_.Exception.Message
  exit 1
} finally {
  if ($pres) { try { $pres.Close() } catch {} }
  if ($ppt -and $hadExisting -and ($null -ne $origSec)) {
    try { $ppt.AutomationSecurity = $origSec } catch {}
  }
  if ($ppt -and (-not $hadExisting)) {
    try {
      if ($ppt.Presentations.Count -eq 0) { $ppt.Quit() }
    } catch {}
  }
}
`;

  try {
    tmpDir = fs.mkdtempSync(path.join(baseTmpDir, 'pptx-prev-'));
    const inPath = path.join(tmpDir, 'input.pptx');
    const scriptPath = path.join(tmpDir, 'export.ps1');
    fs.writeFileSync(inPath, buffer);
    fs.writeFileSync(scriptPath, psScript, 'utf8');

    const okStdout = await new Promise((resolve, reject) => {
      execFile(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-ExecutionPolicy',
          'Bypass',
          '-File',
          scriptPath,
          '-InFile',
          inPath,
          '-OutDir',
          tmpDir,
          '-MaxW',
          String(maxWidth),
          '-MaxSlides',
          String(maxSlides),
        ],
        { timeout: timeoutMs, windowsHide: true },
        (err, stdout) => {
          if (err) return reject(err);
          const outStr = String(stdout || '');
          if (!outStr.includes('OK:')) return reject(new Error('PowerPoint export nem adott OK választ'));
          resolve(outStr);
        }
      );
    });

    const okMatch = okStdout.match(/OK:(\d+)/);
    const reportedTotal = okMatch ? parseInt(okMatch[1], 10) : 0;

    const files = fs
      .readdirSync(tmpDir)
      .filter((f) => /^slide_\d+\.jpg$/i.test(f))
      .sort();

    if (files.length === 0) {
      return { available: false, slides: [], notice: NO_POWERPOINT_NOTICE };
    }

    const totalSlides = Math.max(files.length, reportedTotal || 0, Number(options.expectedSlideCount) || 0);
    const slides = [];
    let totalBytes = 0;
    let truncatedBySize = false;
    for (let i = 0; i < files.length; i++) {
      const imgBuf = fs.readFileSync(path.join(tmpDir, files[i]));
      totalBytes += imgBuf.length;
      if (totalBytes > MAX_TOTAL_PREVIEW_BYTES) {
        truncatedBySize = true;
        break;
      }
      slides.push({
        slideNumber: i + 1,
        dataUrl: `data:image/jpeg;base64,${imgBuf.toString('base64')}`,
      });
    }

    if (slides.length === 0) {
      const zeroNotice = truncatedBySize
        ? `A diák képi előnézete az 1,5 MB-os méretkorlát miatt nem menthető el (összesen ${totalSlides} dia). A bemutató az eredeti PowerPoint fájlban tekinthető meg.`
        : NO_POWERPOINT_NOTICE;
      return { available: false, slides: [], notice: zeroNotice };
    }
    if (slides.length < totalSlides) {
      const reason = truncatedBySize
        ? 'az 1,5 MB-os méretkorlát miatt'
        : `a legfeljebb ${maxSlides} diás előnézeti korlát miatt`;
      return {
        available: true,
        slides,
        notice: `Részleges dia-előnézet: az összesen ${totalSlides} diából ${slides.length} jelenik meg (${reason}). A hiányzó diák az eredeti PowerPoint bemutatóban tekinthetők meg.`,
      };
    }
    return { available: true, slides, notice: '' };
  } catch {
    return { available: false, slides: [], notice: NO_POWERPOINT_NOTICE };
  } finally {
    if (tmpDir) {
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      } catch {
        // takarítási hiba nem akadályozza a választ
      }
    }
  }
}

module.exports = {
  renderPptxSlidePreviews,
  NO_POWERPOINT_NOTICE,
  PREVIEW_DISABLED_NOTICE,
  PREVIEW_PENDING_NOTICE,
};
