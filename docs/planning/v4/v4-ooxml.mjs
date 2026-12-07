import zlib from 'node:zlib';
import fs from 'node:fs';

// --- Safe XML Utilities ---
export function stripXmlInvalid(str) {
  return String(str ?? '').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');
}

export function escXml(str) {
  return stripXmlInvalid(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

// --- Pure Node.js ZIP Writer (UTF-8 paths, POSIX '/', DEFLATE) ---
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

export function buildZipBuffer(entries) {
  // entries: Array<{ name: string, data: string | Buffer }>
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of entries) {
    const cleanName = entry.name.replace(/\\/g, '/').replace(/^\/+/, '');
    const nameBuf = Buffer.from(cleanName, 'utf8');
    const rawBuf = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(String(entry.data), 'utf8');
    const compBuf = zlib.deflateRawSync(rawBuf, { level: 6 });
    const crc = crc32(rawBuf);

    // Local file header (30 bytes + filename)
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); // signature
    lh.writeUInt16LE(20, 4);         // version needed
    lh.writeUInt16LE(0x0800, 6);     // UTF-8 filename flag
    lh.writeUInt16LE(8, 8);          // compression: deflate
    lh.writeUInt16LE(0, 10);         // mod time
    lh.writeUInt16LE(0x5421, 12);    // mod date
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(compBuf.length, 18);
    lh.writeUInt32LE(rawBuf.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    lh.writeUInt16LE(0, 28);         // extra len

    localParts.push(lh, nameBuf, compBuf);

    // Central directory header (46 bytes + filename)
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);         // version made by
    ch.writeUInt16LE(20, 6);         // version needed
    ch.writeUInt16LE(0x0800, 8);     // UTF-8 filename flag
    ch.writeUInt16LE(8, 10);         // deflate
    ch.writeUInt16LE(0, 12);         // mod time
    ch.writeUInt16LE(0x5421, 14);    // mod date
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(compBuf.length, 20);
    ch.writeUInt32LE(rawBuf.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt16LE(0, 30);         // extra len
    ch.writeUInt16LE(0, 32);         // comment len
    ch.writeUInt16LE(0, 34);         // disk number
    ch.writeUInt16LE(0, 36);         // internal attrs
    ch.writeUInt32LE(0, 38);         // external attrs
    ch.writeUInt32LE(offset, 42);    // relative offset

    centralParts.push(ch, nameBuf);
    offset += lh.length + nameBuf.length + compBuf.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

// --- XLSX OOXML Generator ---
export function colLetter(idx0) {
  let n = idx0 + 1;
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

const XLSX_STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="6">
    <font><sz val="10"/><name val="Segoe UI"/><color rgb="FF1E293B"/></font>
    <font><b/><sz val="10"/><name val="Segoe UI"/><color rgb="FFFFFFFF"/></font>
    <font><b/><sz val="14"/><name val="Segoe UI"/><color rgb="FF0F172A"/></font>
    <font><i/><sz val="10"/><name val="Segoe UI"/><color rgb="FF475569"/></font>
    <font><b/><sz val="10"/><name val="Segoe UI"/><color rgb="FF0F172A"/></font>
    <font><b/><sz val="10"/><name val="Segoe UI"/><color rgb="FF1E3A8A"/></font>
  </fonts>
  <fills count="7">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF1E3A8A"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF8FAFC"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFEEF2FF"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFEF3C7"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFDCFCE7"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFCBD5E1"/></left>
      <right style="thin"><color rgb="FFCBD5E1"/></right>
      <top style="thin"><color rgb="FFCBD5E1"/></top>
      <bottom style="thin"><color rgb="FFCBD5E1"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="9">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="0" applyFont="1" applyAlignment="1"><alignment vertical="center"/></xf>
    <xf numFmtId="0" fontId="3" fillId="0" borderId="0" applyFont="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="3" borderId="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="4" fillId="4" borderId="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="4" fillId="5" borderId="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="4" fillId="6" borderId="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="5" fillId="4" borderId="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
  </cellXfs>
  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

function renderXlsxCell(colIdx, rowNum, cell, defaultStyle) {
  const ref = `${colLetter(colIdx)}${rowNum}`;
  if (cell && typeof cell === 'object' && cell.formula) {
    const s = cell.style ?? defaultStyle;
    const f = escXml(cell.formula.replace(/^=/, ''));
    const v = cell.cached !== undefined ? `<v>${escXml(cell.cached)}</v>` : '';
    return `<c r="${ref}" s="${s}"><f>${f}</f>${v}</c>`;
  }
  const val = cell && typeof cell === 'object' && 'value' in cell ? cell.value : cell;
  const s = (cell && typeof cell === 'object' && cell.style !== undefined) ? cell.style : defaultStyle;
  if (typeof val === 'number' && Number.isFinite(val)) {
    return `<c r="${ref}" s="${s}"><v>${val}</v></c>`;
  }
  const text = stripXmlInvalid(val ?? '');
  return `<c r="${ref}" t="inlineStr" s="${s}"><is><t xml:space="preserve">${escXml(text)}</t></is></c>`;
}

function buildWorksheetXml(sheet) {
  // sheet: { name, title, subtitle, headers, rows, widths, freezeRow }
  const cols = sheet.widths || sheet.headers.map(() => 24);
  const colsXml = `<cols>${cols.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`;
  const freezeRow = sheet.freezeRow ?? 4; // R1 title, R2 subtitle, R3 blank, R4 header
  const sheetView = `<sheetView workbookViewId="0"><pane ySplit="${freezeRow}" topLeftCell="A${freezeRow + 1}" activePane="bottomLeft" state="frozen"/></sheetView>`;

  const xmlRows = [];
  // Row 1: Title
  xmlRows.push(`<row r="1" ht="26" customHeight="1">${renderXlsxCell(0, 1, sheet.title || sheet.name, 2)}</row>`);
  // Row 2: Subtitle
  xmlRows.push(`<row r="2" ht="20" customHeight="1">${renderXlsxCell(0, 2, sheet.subtitle || '', 3)}</row>`);
  // Row 4: Headers
  const hdrCells = sheet.headers.map((h, ci) => renderXlsxCell(ci, 4, h, 1)).join('');
  xmlRows.push(`<row r="4" ht="28" customHeight="1">${hdrCells}</row>`);

  // Data rows starting at R5
  sheet.rows.forEach((row, idx) => {
    const rNum = 5 + idx;
    const baseStyle = idx % 2 === 1 ? 4 : 0;
    const cXml = sheet.headers.map((_, ci) => renderXlsxCell(ci, rNum, row[ci] ?? '', baseStyle)).join('');
    xmlRows.push(`<row r="${rNum}">${cXml}</row>`);
  });

  const lastCol = colLetter(Math.max(0, sheet.headers.length - 1));
  const lastRow = Math.max(4, 4 + sheet.rows.length);
  const autoFilter = sheet.autoFilter === false ? '' : `<autoFilter ref="A4:${lastCol}${lastRow}"/>`;

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews>${sheetView}</sheetViews>
  <sheetFormatPr defaultRowHeight="19"/>
  ${colsXml}
  <sheetData>${xmlRows.join('')}</sheetData>
  ${autoFilter}
</worksheet>`;
}

export function writeXlsxFile(outPath, sheets) {
  const entries = [];
  const sheetOverrides = sheets
    .map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
    .join('');

  entries.push({
    name: '[Content_Types].xml',
    data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  ${sheetOverrides}
</Types>`,
  });

  entries.push({
    name: '_rels/.rels',
    data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`,
  });

  const wbSheets = sheets
    .map((s, i) => `<sheet name="${escXml(s.name.slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
    .join('');

  entries.push({
    name: 'xl/workbook.xml',
    data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <calcPr calcId="191029" fullCalcOnLoad="1"/>
  <sheets>${wbSheets}</sheets>
</workbook>`,
  });

  const wbRels = [
    ...sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`),
    `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`,
  ].join('');

  entries.push({
    name: 'xl/_rels/workbook.xml.rels',
    data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${wbRels}
</Relationships>`,
  });

  entries.push({ name: 'xl/styles.xml', data: XLSX_STYLES_XML });

  sheets.forEach((s, i) => {
    entries.push({
      name: `xl/worksheets/sheet${i + 1}.xml`,
      data: buildWorksheetXml(s),
    });
  });

  fs.writeFileSync(outPath, buildZipBuffer(entries));
}

// --- DOCX OOXML Generator ---
const DOCX_STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault><w:rPr><w:rFonts w:ascii="Segoe UI" w:hAnsi="Segoe UI" w:cs="Segoe UI"/><w:sz w:val="20"/><w:color w:val="1E293B"/></w:rPr></w:rPrDefault>
    <w:pPrDefault><w:pPr><w:spacing w:after="100" w:line="260" w:lineRule="auto"/></w:pPr></w:pPrDefault>
  </w:docDefaults>
  <w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:pPr><w:spacing w:before="120" w:after="140"/></w:pPr><w:rPr><w:b/><w:sz w:val="36"/><w:color w:val="0F172A"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="100"/></w:pPr><w:rPr><w:b/><w:sz w:val="28"/><w:color w:val="1E3A8A"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:pPr><w:keepNext/><w:spacing w:before="180" w:after="80"/></w:pPr><w:rPr><w:b/><w:sz w:val="24"/><w:color w:val="1D4ED8"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:pPr><w:keepNext/><w:spacing w:before="140" w:after="60"/></w:pPr><w:rPr><w:b/><w:sz w:val="21"/><w:color w:val="0F172A"/></w:rPr></w:style>
</w:styles>`;

function docxPara(text, styleId = null, opts = {}) {
  const pStyle = styleId ? `<w:pStyle w:val="${styleId}"/>` : '';
  const indent = opts.bullet ? '<w:ind w:left="360" w:hanging="180"/>' : '';
  const bold = opts.bold ? '<w:b/>' : '';
  const italic = opts.italic ? '<w:i/>' : '';
  const sz = opts.sz ? `<w:sz w:val="${opts.sz}"/>` : '';
  const color = opts.color ? `<w:color w:val="${opts.color}"/>` : '';
  const prefix = opts.bullet ? '• ' : '';
  const rPr = (bold || italic || sz || color) ? `<w:rPr>${bold}${italic}${sz}${color}</w:rPr>` : '';
  return `<w:p><w:pPr>${pStyle}${indent}</w:pPr><w:r>${rPr}<w:t xml:space="preserve">${escXml(prefix + stripXmlInvalid(text))}</w:t></w:r></w:p>`;
}

function docxTable(headers, rows, colWidthsDxa = null) {
  // Landscape A4 printable width ~ 15398 dxa (16838 - 720*2)
  const totalWidth = 15398;
  const widths = colWidthsDxa || headers.map(() => Math.floor(totalWidth / headers.length));
  const tblGrid = `<w:tblGrid>${widths.map(w => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>`;
  const borders = `<w:tblBorders>
    <w:top w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>
    <w:left w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>
    <w:bottom w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>
    <w:right w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>
    <w:insideH w:val="single" w:sz="4" w:space="0" w:color="E2E8F0"/>
    <w:insideV w:val="single" w:sz="4" w:space="0" w:color="E2E8F0"/>
  </w:tblBorders>`;

  const makeRow = (cells, isHeader, idx) => {
    const trPr = isHeader ? '<w:trPr><w:tblHeader/><w:cantSplit/></w:trPr>' : '<w:trPr><w:cantSplit/></w:trPr>';
    const fill = isHeader ? '1E3A8A' : (idx % 2 === 1 ? 'F8FAFC' : 'FFFFFF');
    const txtColor = isHeader ? 'FFFFFF' : '1E293B';
    const bold = isHeader ? '<w:b/>' : '';
    const sz = isHeader ? '18' : '17';
    const cellXml = cells.map((val, ci) => {
      const lines = stripXmlInvalid(val ?? '').split('\n');
      const ps = lines.map(line =>
        `<w:p><w:pPr><w:spacing w:before="20" w:after="20" w:line="220" w:lineRule="auto"/></w:pPr><w:r><w:rPr>${bold}<w:sz w:val="${sz}"/><w:color w:val="${txtColor}"/></w:rPr><w:t xml:space="preserve">${escXml(line)}</w:t></w:r></w:p>`
      ).join('');
      return `<w:tc><w:tcPr><w:tcW w:w="${widths[ci]}" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="${fill}"/><w:tcMar><w:top w:w="70" w:type="dxa"/><w:bottom w:w="70" w:type="dxa"/><w:left w:w="90" w:type="dxa"/><w:right w:w="90" w:type="dxa"/></w:tcMar></w:tcPr>${ps}</w:tc>`;
    }).join('');
    return `<w:tr>${trPr}${cellXml}</w:tr>`;
  };

  const hdrRow = makeRow(headers, true, 0);
  const dataRows = rows.map((r, i) => makeRow(r, false, i)).join('');
  return `<w:tbl><w:tblPr><w:tblW w:w="${totalWidth}" w:type="dxa"/>${borders}</w:tblPr>${tblGrid}${hdrRow}${dataRows}</w:tbl><w:p/>`;
}

export function writeDocxFile(outPath, blocks) {
  // blocks: Array of { type: 'title'|'h1'|'h2'|'h3'|'p'|'bullet'|'table'|'pageBreak', ... }
  const bodyParts = [];
  for (const b of blocks) {
    if (b.type === 'title') bodyParts.push(docxPara(b.text, 'Title'));
    else if (b.type === 'h1') bodyParts.push(docxPara(b.text, 'Heading1'));
    else if (b.type === 'h2') bodyParts.push(docxPara(b.text, 'Heading2'));
    else if (b.type === 'h3') bodyParts.push(docxPara(b.text, 'Heading3'));
    else if (b.type === 'p') bodyParts.push(docxPara(b.text, null, b));
    else if (b.type === 'bullet') bodyParts.push(docxPara(b.text, null, { bullet: true }));
    else if (b.type === 'table') bodyParts.push(docxTable(b.headers, b.rows, b.widths));
    else if (b.type === 'pageBreak') bodyParts.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
  }

  const sectPr = `<w:sectPr><w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/><w:pgMar w:top="720" w:right="720" w:bottom="720" w:left="720"/></w:sectPr>`;

  const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>${bodyParts.join('')}${sectPr}</w:body>
</w:document>`;

  const entries = [
    {
      name: '[Content_Types].xml',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`,
    },
    {
      name: '_rels/.rels',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`,
    },
    {
      name: 'word/_rels/document.xml.rels',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`,
    },
    { name: 'word/styles.xml', data: DOCX_STYLES_XML },
    { name: 'word/document.xml', data: docXml },
  ];

  fs.writeFileSync(outPath, buildZipBuffer(entries));
}
