const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');
const pdfToPrinter = require('pdf-to-printer');
const { PDFS_DIR, ensureDirs } = require('./storage');
const { renderCitizenshipFormHtml } = require('./formRenderer');

const execFileAsync = promisify(execFile);

const BROWSER_CANDIDATES = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
];

function findHeadlessBrowser() {
  for (const p of BROWSER_CANDIDATES) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

async function listPrinters() {
  try {
    const printers = await pdfToPrinter.getPrinters();
    const defaultPrinter = await pdfToPrinter.getDefaultPrinter();
    const defaultName = defaultPrinter ? defaultPrinter.name : '';
    return {
      printers: printers.map((p) => ({
        name: p.name,
        isDefault: p.name === defaultName
      })),
      defaultPrinter: defaultName
    };
  } catch (err) {
    // Fallback to PowerShell Get-Printer
    try {
      const { stdout } = await execFileAsync('powershell.exe', [
        '-NoProfile',
        '-Command',
        'Get-CimInstance Win32_Printer | Select-Object Name, Default | ConvertTo-Json -Compress'
      ]);
      const parsed = JSON.parse(stdout || '[]');
      const arr = Array.isArray(parsed) ? parsed : [parsed];
      const def = arr.find((p) => p.Default);
      return {
        printers: arr.map((p) => ({ name: p.Name, isDefault: Boolean(p.Default) })),
        defaultPrinter: def ? def.Name : ''
      };
    } catch {
      return { printers: [], defaultPrinter: '' };
    }
  }
}

async function generatePdfForSubmission(submissionId, formData, suffix = '') {
  ensureDirs();
  const browserPath = findHeadlessBrowser();
  if (!browserPath) {
    throw new Error('Microsoft Edge or Google Chrome is required to render the A4 PDF.');
  }

  const tag = suffix ? `-${suffix}` : '';
  const htmlPath = path.join(PDFS_DIR, `${submissionId}${tag}.html`);
  const pdfPath = path.join(PDFS_DIR, `${submissionId}${tag}.pdf`);
  const html = renderCitizenshipFormHtml(formData);
  fs.writeFileSync(htmlPath, html, 'utf8');

  const fileUrl = 'file:///' + htmlPath.replace(/\\/g, '/');

  await execFileAsync(browserPath, [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--no-pdf-header-footer',
    `--print-to-pdf=${pdfPath}`,
    fileUrl
  ], { timeout: 30000 });

  if (!fs.existsSync(pdfPath)) {
    throw new Error('PDF generation failed: output file was not created.');
  }

  return pdfPath;
}

async function printPdfDirectly(pdfPath, printerName, copies = 1) {
  if (!fs.existsSync(pdfPath)) {
    throw new Error('PDF file does not exist for printing.');
  }
  const options = {};
  const requested = String(printerName || '').trim();
  let usedPrinter = '';
  if (requested) {
    // Check if requested printer actually exists on THIS PC; if not (e.g. different staff PC), auto-fallback to this PC's Default Printer
    const { printers, defaultPrinter } = await listPrinters();
    const existsHere = printers.some((p) => p.name.toLowerCase() === requested.toLowerCase());
    if (existsHere) {
      options.printer = requested;
      usedPrinter = requested;
    } else {
      usedPrinter = defaultPrinter ? `${defaultPrinter} (Auto-Fallback)` : '(System Default Printer)';
    }
  }
  const numCopies = Math.min(5, Math.max(1, parseInt(copies, 10) || 1));
  if (numCopies > 1) {
    options.copies = numCopies;
  }
  await pdfToPrinter.print(pdfPath, options);
  return {
    printed: true,
    copies: numCopies,
    printer: usedPrinter || '(System Default Printer)'
  };
}

module.exports = {
  listPrinters,
  generatePdfForSubmission,
  printPdfDirectly
};
