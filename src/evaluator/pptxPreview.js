const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const NO_POWERPOINT_NOTICE =
  'A gépen nem található telepített Microsoft PowerPoint (vagy a dia-előnézet nem volt elkészíthető), ezért a diák képi előnézete nem tölthető be. A pontozás ettől függetlenül teljes értékű.';

/**
 * Windows PowerPoint COM alapú diánkénti JPG előnézet generálása.
 * Ha a gépen nincs PowerPoint vagy bármilyen hiba történik, hibát nem dob,
 * hanem { available: false, slides: [], notice } értékkel tér vissza.
 */
// Sorbaállítási lánc: egy időben csak egy PowerPoint COM export futhat (versenyhelyzet ellen)
let previewQueue = Promise.resolve();

async function renderPptxSlidePreviews(buffer, options = {}) {
  if (options.skipPreview || process.env.SKIP_PPTX_PREVIEW === '1') {
    return { available: false, slides: [], notice: '' };
  }
  if (process.platform !== 'win32') {
    return { available: false, slides: [], notice: NO_POWERPOINT_NOTICE };
  }
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    return { available: false, slides: [], notice: '' };
  }

  const run = previewQueue.then(() => renderPptxSlidePreviewsSerialized(buffer, options));
  previewQueue = run.catch(() => {});
  return run;
}

async function renderPptxSlidePreviewsSerialized(buffer, options = {}) {

  const maxWidth = Number(options.maxWidth) || 720;
  const maxSlides = Number(options.maxSlides) || 20;
  const timeoutMs = Number(options.timeoutMs) || 15000;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pptx-prev-'));
  const inPath = path.join(tmpDir, 'input.pptx');
  const scriptPath = path.join(tmpDir, 'export.ps1');

  const psScript = `
param([string]$InFile, [string]$OutDir, [int]$MaxW, [int]$MaxSlides)
$ErrorActionPreference = 'Stop'
$ppt = $null
$pres = $null
$hadExisting = $false
try {
  try {
    $existing = [Runtime.InteropServices.Marshal]::GetActiveObject('PowerPoint.Application')
    if ($existing) { $hadExisting = $true }
  } catch {}
  $ppt = New-Object -ComObject PowerPoint.Application
  $pres = $ppt.Presentations.Open($InFile, $true, $true, $false)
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
  Write-Output ("OK:" + $idx)
} catch {
  Write-Error $_.Exception.Message
  exit 1
} finally {
  if ($pres) { try { $pres.Close() } catch {} }
  if ($ppt -and (-not $hadExisting)) {
    try {
      if ($ppt.Presentations.Count -eq 0) { $ppt.Quit() }
    } catch {}
  }
}
`;

  try {
    fs.writeFileSync(inPath, buffer);
    fs.writeFileSync(scriptPath, psScript, 'utf8');

    await new Promise((resolve, reject) => {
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
          if (!String(stdout || '').includes('OK:')) return reject(new Error('PowerPoint export nem adott OK választ'));
          resolve();
        }
      );
    });

    const files = fs
      .readdirSync(tmpDir)
      .filter((f) => /^slide_\d+\.jpg$/i.test(f))
      .sort();

    if (files.length === 0) {
      return { available: false, slides: [], notice: NO_POWERPOINT_NOTICE };
    }

    const slides = files.map((f, i) => {
      const imgBuf = fs.readFileSync(path.join(tmpDir, f));
      return {
        slideNumber: i + 1,
        dataUrl: `data:image/jpeg;base64,${imgBuf.toString('base64')}`,
      };
    });

    return { available: true, slides, notice: '' };
  } catch {
    return { available: false, slides: [], notice: NO_POWERPOINT_NOTICE };
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // takarítási hiba nem akadályozza a választ
    }
  }
}

module.exports = {
  renderPptxSlidePreviews,
  NO_POWERPOINT_NOTICE,
};
