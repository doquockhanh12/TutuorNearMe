import { crc32, deflateRawSync } from 'node:zlib';
import { PDFDocument, PDFName } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { learningFixtureFormats, validateLearningFixture } from './fixture-learning-document.js';

const signal = new AbortController().signal;
const base = 'http://schemas.openxmlformats.org/';
const rels = base + 'officeDocument/2006/relationships';
const types = 'application/vnd.openxmlformats-officedocument.';
type Member = [string, string];

// Ordinary ZIP writer for tiny in-memory fixture packages. Optional metadata overrides exercise the pre-inflate size guards.
function zip(members: Member[], declaredSizes: number[] = [], flags = 0) {
  const files: Buffer[] = [], directory: Buffer[] = [];
  let offset = 0;
  for (const [index, [name, xml]] of members.entries()) {
    const raw = Buffer.from(xml), body = deflateRawSync(raw), filename = Buffer.from(name), local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50); local.writeUInt16LE(20,4); local.writeUInt16LE(flags,6); local.writeUInt16LE(8,8);
    local.writeUInt32LE(crc32(raw),14); local.writeUInt32LE(body.length,18); local.writeUInt32LE(declaredSizes[index] ?? raw.length,22);
    local.writeUInt16LE(filename.length,26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50); central.writeUInt16LE(20,4); local.copy(central,6,4,30);
    central.writeUInt32LE(offset,42); files.push(local,filename,body); directory.push(central,filename);
    offset += local.length + filename.length + body.length;
  }
  const table = Buffer.concat(directory), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(members.length,8); end.writeUInt16LE(members.length,10);
  end.writeUInt32LE(table.length,12); end.writeUInt32LE(offset,16);
  return Buffer.concat([...files,table,end]);
}

function relationships(type: string, target: string) {
  return '<Relationships xmlns="'+base+'package/2006/relationships"><Relationship Id="r1" Type="'+rels+'/'+type
    +'" Target="'+target+'"/></Relationships>';
}

function parts(format: 'docx' | 'xlsx' | 'pptx'): Member[] {
  const text = format === 'docx', sheet = format === 'xlsx';
  const main = text ? 'word/document.xml' : sheet ? 'xl/workbook.xml' : 'ppt/presentation.xml';
  const mime = text ? 'wordprocessingml.document' : sheet ? 'spreadsheetml.sheet' : 'presentationml.presentation';
  const child = sheet ? 'xl/worksheets/sheet1.xml' : 'ppt/slides/slide1.xml';
  const secondary = text ? '' : '<Override PartName="/'+child+'" ContentType="'+types+(sheet?'spreadsheetml.worksheet':'presentationml.slide')+'+xml"/>';
  const manifest = '<Types xmlns="'+base+'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
    +'<Override PartName="/'+main+'" ContentType="'+types+mime+'.main+xml"/>'+secondary+'</Types>';
  const ns = base+(text?'wordprocessingml':sheet?'spreadsheetml':'presentationml')+'/2006/main';
  const mainBody = text ? '<document xmlns="'+ns+'"><body><p><r><t>Lesson</t></r></p></body></document>'
    : sheet ? '<workbook xmlns="'+ns+'" xmlns:r="'+rels+'"><sheets><sheet name="Class" sheetId="1" r:id="r1"/></sheets></workbook>'
    : '<presentation xmlns="'+ns+'" xmlns:r="'+rels+'"><sldIdLst><sldId id="256" r:id="r1"/></sldIdLst></presentation>';
  const result: Member[] = [['[Content_Types].xml',manifest],['_rels/.rels',relationships('officeDocument',main)],[main,mainBody]];
  if (!text) {
    result.push([sheet?'xl/_rels/workbook.xml.rels':'ppt/_rels/presentation.xml.rels',relationships(sheet?'worksheet':'slide', child.slice(child.indexOf('/')+1))],
      [child,sheet ? '<worksheet xmlns="'+ns+'"><sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData></worksheet>'
        : '<sld xmlns="'+ns+'"><cSld><spTree><nvGrpSpPr><cNvPr id="1" name="group"/><cNvGrpSpPr/><nvPr/></nvGrpSpPr><grpSpPr/></spTree></cSld></sld>']);
  }
  return result;
}

describe('real isolated structural parsers, benign fixture subset', () => {
  it.each(['docx','xlsx','pptx'] as const)('validates a small passive %s package by its contents', async format => {
    expect(await validateLearningFixture(zip(parts(format)),signal)).toEqual(learningFixtureFormats.find(row=>row.format===format));
  }, 20_000);

  it('validates a text PDF created by pdf-lib using a classic cross-reference table', async () => {
    const pdf = await PDFDocument.create({updateMetadata:false});
    pdf.addPage().drawText('Lesson 1');
    expect(await validateLearningFixture(Buffer.from(await pdf.save({useObjectStreams:false})),signal))
      .toEqual(learningFixtureFormats[0]);
  }, 20_000);

  it('rejects a passive PDF carrying an unsupported catalog extension', async () => {
    const pdf = await PDFDocument.create();
    pdf.addPage();
    pdf.catalog.set(PDFName.of('FixtureExtension'), PDFName.of('Example'));
    expect(await validateLearningFixture(Buffer.from(await pdf.save({useObjectStreams:false})),signal)).toBeNull();
  }, 20_000);

  it.each(['unknown part','wrong declared media type','missing relationship target','duplicate part','unsupported XML',
    'encrypted metadata','macro terminology in declared type','unregistered binary part','nested package',
    'member too large','total too large','member count too high'] as const)('rejects %s using benign data', async reason => {
    const files = parts('docx');
    if (reason==='unknown part') files.push(['word/extra.xml','<note>ordinary</note>']);
    if (reason==='wrong declared media type') files[0][1] = files[0][1].replace('document.main','template.main');
    if (reason==='missing relationship target') files[1][1] = files[1][1].replace('word/document.xml','word/unknown.xml');
    if (reason==='duplicate part') files.push([...files[2]]);
    if (reason==='unsupported XML') files[2][1] = '<document>';
    if (reason==='macro terminology in declared type') files[0][1] = files[0][1].replace(types+'wordprocessingml.document.main+xml','application/vnd.ms-word.document.macroEnabled.main+xml');
    if (reason==='unregistered binary part') files.push(['word/embeddings/fixture.bin','plain benign fixture']);
    if (reason==='nested package') files.push(['word/embeddings/fixture.zip','plain benign fixture']);
    if (reason==='total too large') files.push(['word/one.xml','<one/>'],['word/two.xml','<two/>']);
    const declared = reason==='total too large' ? Array<number>(5).fill(16*1024*1024) : reason==='member too large' ? [16*1024*1024+1] : [];
    const bytes = zip(files,declared,reason==='encrypted metadata'?1:0);
    if (reason==='member count too high') {
      bytes.writeUInt16LE(1001,bytes.length-14); bytes.writeUInt16LE(1001,bytes.length-12);
    }
    expect(await validateLearningFixture(bytes,signal)).toBeNull();
  },20_000);

  it('rejects unsupported binary containers, oversize input and cancelled requests before parsing', async () => {
    expect(await validateLearningFixture(Buffer.from('ordinary plain text'),signal)).toBeNull();
    expect(await validateLearningFixture(Buffer.alloc(6*1024*1024+1),signal)).toBeNull();
    expect(await validateLearningFixture(zip(parts('docx')),AbortSignal.abort())).toBeNull();
  });
});
