#!/usr/bin/env node
/** Create a Word document from Amazon product data JSON using docx-js.
 *
 * Requires: npm install -g docx
 *
 * Usage:
 *   node create_docx.cjs --input <data.json> --output <output.docx>
 *
 * JSON structure expected:
 * { "asin": "...", "product_url": "...", "title": "...",
 *   "bullet_points": ["..."], "description": "...", "features": ["..."],
 *   "specifications": {"key": "value"}, "images_dir": "/path/to/images" }
 */
const path = require("path");
const fs = require("fs");
const { execSync } = require("child_process");

// ---- Resolve docx module --------------------------------------------------
function resolveDocx() {
  const candidates = [
    path.join(process.env.APPDATA, "..", "Roaming", "npm", "node_modules", "docx"),
    path.join(__dirname, "..", "node_modules", "docx"),
    "/usr/local/lib/node_modules/docx",
    path.join(process.env.HOME || "~", ".npm", "node_modules", "docx"),
  ];
  for (const p of candidates) {
    const resolved = path.resolve(p);
    try { if (fs.statSync(resolved)) return require(resolved); } catch (_) {}
  }
  return null;
}

let docx = resolveDocx();
if (!docx) {
  console.log("docx module not found. Installing...");
  try { execSync("npm install -g docx", { stdio: "inherit" }); docx = resolveDocx(); }
  catch (e) { console.error("Install manually: npm install -g docx"); process.exit(1); }
}
if (!docx) { console.error("Could not resolve docx module."); process.exit(1); }

const {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell,
  AlignmentType, LevelFormat, HeadingLevel, BorderStyle, WidthType,
  ShadingType, PageBreak, ImageRun,
} = docx;

// ---- Constants ------------------------------------------------------------
const PW = 12240, PH = 15840, MG = 1440, CW = PW - MG * 2; // US Letter DXA
const bdr = { style: BorderStyle.SINGLE, size: 1, color: "CCCCCC" };
const bdrs = { top: bdr, bottom: bdr, left: bdr, right: bdr };
const cMg = { top: 80, bottom: 80, left: 120, right: 120 };

// ---- Helpers --------------------------------------------------------------
const h1 = (t) => new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun({ text: t, bold: true, font: "Calibri", size: 32, color: "000000" })], spacing: { before: 240, after: 120 } });
const h2 = (t) => new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun({ text: t, bold: true, font: "Calibri", size: 26, color: "000000" })], spacing: { before: 200, after: 100 } });
const np = (t) => new Paragraph({ children: [new TextRun({ text: t, font: "Calibri", size: 22 })], spacing: { after: 80 } });

// ---- Build document -------------------------------------------------------
function buildDocument(data) {
  const children = [];
  const numbering = {
    config: [{
      reference: "b",
      levels: [{ level: 0, format: LevelFormat.BULLET, text: "\u2022", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 720, hanging: 360 } } } }],
    }],
  };
  const bp_style = (t) => new Paragraph({ numbering: { reference: "b", level: 0 }, children: [new TextRun({ text: t, font: "Calibri", size: 22 })], spacing: { after: 60 } });

  // Title
  children.push(new Paragraph({ children: [new TextRun({ text: data.title || "N/A", bold: true, font: "Calibri", size: 36, color: "000000" })], spacing: { after: 120 } }));
  children.push(np("ASIN: " + (data.asin || "N/A")));
  if (data.product_url) children.push(np("URL: " + data.product_url));
  children.push(new Paragraph({ children: [], spacing: { after: 120 } }));

  // Bullet Points
  const bullets = data.bullet_points || data.bulletPoints || [];
  if (bullets.length > 0) {
    children.push(h1("Bullet Points"));
    bullets.forEach((b) => children.push(bp_style(b)));
  }

  // Description
  if (data.description) { children.push(h1("Description")); children.push(np(data.description)); }

  // Features
  const features = data.features || [];
  if (features.length > 0) {
    children.push(h1("Features"));
    features.forEach((f) => children.push(bp_style(f)));
  }

  // Specifications
  const specs = data.specifications || data.specs || {};
  const specKeys = Object.keys(specs);
  if (specKeys.length > 0) {
    children.push(h1("Specifications"));
    const cw = Math.floor(CW / 2);
    const hdr = (t, i) => new TableCell({ borders: bdrs, width: { size: cw, type: WidthType.DXA }, shading: { fill: "D5E8F0", type: ShadingType.CLEAR }, margins: cMg, children: [new Paragraph({ children: [new TextRun({ text: t, bold: true, font: "Calibri", size: 22 })] })] });
    const cel = (t) => new TableCell({ borders: bdrs, width: { size: cw, type: WidthType.DXA }, margins: cMg, children: [new Paragraph({ children: [new TextRun({ text: t, font: "Calibri", size: 22 })] })] });
    const rows = [
      new TableRow({ children: [hdr("Attribute",0), hdr("Value",1)] }),
      ...specKeys.map((k) => new TableRow({ children: [cel(k), cel(String(specs[k]))] })),
    ];
    children.push(new Table({ width: { size: CW, type: WidthType.DXA }, columnWidths: [cw, cw], rows }));
  }

  // Images
  const imgDir = data.images_dir || "";
  if (imgDir && fs.existsSync(imgDir)) {
    const exts = new Set([".jpg", ".jpeg", ".png", ".webp", ".gif"]);
    const files = fs.readdirSync(imgDir).filter((f) => exts.has(path.extname(f).toLowerCase())).sort();
    if (files.length > 0) {
      children.push(h1("Product Images"));
      files.forEach((f) => {
        const fp = path.join(imgDir, f);
        try {
          const ext = path.extname(f).replace(".","") || "png";
          children.push(new Paragraph({ children: [new ImageRun({ type: ext === "jpg" ? "jpeg" : ext, data: fs.readFileSync(fp), transformation: { width: 400, height: 300 }, altText: { title: f, description: f, name: f } })], alignment: AlignmentType.CENTER, spacing: { after: 40 } }));
          children.push(new Paragraph({ children: [new TextRun({ text: f, font: "Calibri", size: 18, italics: true })], alignment: AlignmentType.CENTER, spacing: { after: 160 } }));
        } catch (e) { children.push(np("[Could not embed " + f + ": " + e.message + "]")); }
      });
    }
  }

  return new Document({
    styles: { default: { document: { run: { font: "Calibri", size: 22 } } } },
    numbering,
    sections: [{ properties: { page: { size: { width: PW, height: PH }, margin: { top: MG, right: MG, bottom: MG, left: MG } } }, children }],
  });
}

// ---- CLI ------------------------------------------------------------------
function main() {
  const args = process.argv.slice(2);
  let iPath, oPath;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--input" && i + 1 < args.length) iPath = args[i + 1];
    if (args[i] === "--output" && i + 1 < args.length) oPath = args[i + 1];
  }
  if (!iPath || !oPath) { console.error("Usage: node create_docx.cjs --input <data.json> --output <output.docx>"); process.exit(1); }

  const data = JSON.parse(fs.readFileSync(iPath, "utf-8"));
  Packer.toBuffer(buildDocument(data)).then((buf) => {
    const outDir = path.dirname(path.resolve(oPath));
    if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(oPath, buf);
    console.log("Word document saved: " + path.resolve(oPath));
  });
}
main();
