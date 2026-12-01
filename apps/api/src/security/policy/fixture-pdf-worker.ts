// Conservative passive PDF subset with a single classic xref and independently bounded page content streams.
export const pdfWorker = String.raw`
const { readFileSync } = require('node:fs');
const { inflateSync } = require('node:zlib');
const { PDFDocument, PDFDict, PDFArray, PDFName, PDFRawStream, PDFNumber,
  PDFString, PDFHexString, PDFRef } = require(process.argv[1]);
function check(ok) { if (!ok) throw Error(); }
const key = v => PDFName.of(v);
const allowedKeys = new Set(('Type Pages Kids Count Parent Resources MediaBox CropBox Rotate Contents Font Subtype BaseFont Encoding '+
  'Length Filter XObject ExtGState Annots Producer Creator CreationDate ModDate Title Author Subject Keywords').split(' '));
const names = new Set(('Catalog Pages Page Font Type1 Helvetica Helvetica-Bold Helvetica-Oblique Courier Courier-Bold Times-Roman '+
  'Times-Bold Times-Italic WinAnsiEncoding MacRomanEncoding FlateDecode').split(' '));
const legalToken = /(?:\s+|<[a-fA-F0-9\s]*>|\((?:[^()\\\x00-\x1f]|\\[()\\])*\)|\/[A-Za-z][A-Za-z0-9_.-]*|-?(?:\d+(?:\.\d*)?|\.\d+)|(?:BT|ET|Tf|Td|TD|Tm|T\*|Tj|Tc|Tw|Tz|TL|Tr|Ts|q|Q|cm|rg|RG|g|G|k|K|m|l|h|re|S|s|f\*?|n)(?=\s|$))/y;
function contentStream(raw, budget) {
  const {dict} = raw;
  check(dict.keys().every(k => ['Length','Filter'].includes(k.decodeText())));
  const encoded = Buffer.from(raw.getContents());
  check(dict.get(key('Length'))?.asNumber() === encoded.length);
  const filter = dict.get(key('Filter'));
  let data = encoded;
  if (filter) {
    check(filter instanceof PDFName && filter.decodeText() === 'FlateDecode');
    const result = inflateSync(encoded,{maxOutputLength: Math.min(16*1024*1024,budget.left),info:true});
    check(result.engine.bytesWritten === encoded.length);
    data = result.buffer;
  }
  check(data.length <= 16*1024*1024 && data.length <= budget.left);
  budget.left -= data.length;
  const text = data.toString('latin1');
  for (let pos=0; pos<text.length;) {
    legalToken.lastIndex = pos;
    check(legalToken.exec(text));
    pos = legalToken.lastIndex;
  }
}
async function run() {
  const bytes = readFileSync(0);
  check(bytes.length > 0 && bytes.length <= 6*1024*1024);
  const raw = bytes.toString('latin1');
  const header = /^%PDF-1\.[0-7]\r?\n(?:%[\x80-\xff]{4}\r?\n)?\s*/.exec(raw);
  const end = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(raw);
  check(header && end);
  const xref = Number(end[1]);
  const table = /^xref\r?\n0 (\d+)\r?\n/.exec(raw.slice(xref));
  check(table && xref >= header[0].length && +table[1] <= 10000);
  let cursor = xref+table[0].length;
  const references = [];
  for (let i=0; i<+table[1]; i++) {
    const row = /^(\d{10}) (\d{5}) ([nf]) ?\r?\n/.exec(raw.slice(cursor,cursor+24));
    check(row && (i ? row[3] === 'n' && row[2] === '00000' : row[3] === 'f' && row[2] === '65535' && +row[1] === 0));
    if (i) references.push({ n:i, off:Number(row[1]) });
    cursor += row[0].length;
  }
  const trailer = /^\s*trailer\s*<<\s*((?:\/(?:Size\s+\d+|(?:Root|Info)\s+\d+\s+0\s+R)\s*)+)>>\s*$/.exec(raw.slice(cursor,end.index));
  check(trailer && (trailer[1].match(/\/Root\b/g)||[]).length === 1 && (trailer[1].match(/\/Size\b/g)||[]).length === 1
    && (trailer[1].match(/\/Info\b/g)||[]).length <= 1 && +/\/Size\s+(\d+)/.exec(trailer[1])[1] === references.length+1);
  const doc = await PDFDocument.load(bytes,{ignoreEncryption:false,throwOnInvalidObject:true,updateMetadata:false});
  check(!doc.isEncrypted && doc.getPageCount() > 0 && doc.getPageCount() <= 1000);
  const objects = new Map(doc.context.enumerateIndirectObjects().map(([ref,obj])=>[ref.objectNumber,obj]));
  check(objects.size === references.length);
  references.sort((a,b)=>a.off-b.off);
  check(references[0].off === header[0].length);
  // Accept only a single unambiguous serialization of each indirect object. Unknown bytes and duplicate dictionary keys fail closed.
  for (const [i,{n,off}] of references.entries()) {
    const obj = objects.get(n), prefix = n+' 0 obj\n';
    check(obj instanceof PDFDict || obj instanceof PDFRawStream);
    check(raw.startsWith(prefix,off));
    const size = obj.sizeInBytes(), start = off+prefix.length, next = references[i+1]?.off ?? xref;
    check(size > 0 && start+size <= next);
    const canonical = Buffer.alloc(size);
    check(obj.copyBytesInto(canonical,0) === size && canonical.equals(bytes.subarray(start,start+size)));
    check(/^\s*endobj\s+$/.test(raw.slice(start+size,next)));
  }
  const allowedStreams = new Set();
  for (const page of doc.getPages()) {
    const [w,h] = [page.getWidth(),page.getHeight()];
    check(w>0 && h>0 && Number.isFinite(w) && Number.isFinite(h));
    const contents = page.node.Contents();
    if (contents instanceof PDFArray) for (const child of contents.asArray()) allowedStreams.add(doc.context.lookup(child));
    else if (contents) allowedStreams.add(contents);
  }
  const budget = { left:64*1024*1024 };
  function inspect(obj, depth=0, parent='') {
    check(depth <= 80);
    if (obj instanceof PDFRawStream) { check(allowedStreams.has(obj)); contentStream(obj,budget); return; }
    if (obj instanceof PDFRef) { check(obj.generationNumber===0 && objects.has(obj.objectNumber)); return; }
    if (obj instanceof PDFNumber) { check(Number.isFinite(obj.asNumber())); return; }
    if (obj instanceof PDFName) { check(names.has(obj.decodeText())); return; }
    if (obj instanceof PDFArray) { for (const part of obj.asArray()) inspect(part,depth+1); return; }
    if (obj instanceof PDFString || obj instanceof PDFHexString) {
      check(['Producer','Creator','CreationDate','ModDate','Title','Author','Subject','Keywords'].includes(parent)); return;
    }
    check(obj instanceof PDFDict);
    for (const [k,v] of obj.entries()) {
      const name = k.decodeText();
      if (parent==='Font') { check(/^[A-Za-z][A-Za-z0-9_.-]*$/.test(name) && v instanceof PDFRef); }
      else check(allowedKeys.has(name));
      if (name === 'Annots') check(v instanceof PDFArray && v.size()===0);
      if (name === 'XObject' || name === 'ExtGState') check(v instanceof PDFDict && v.keys().length===0);
      inspect(v,depth+1,name);
    }
  }
  for (const obj of objects.values()) inspect(obj);
  process.stdout.write('pdf');
}
run().catch(()=>{ process.stdout.write('REJECT'); });
`;
