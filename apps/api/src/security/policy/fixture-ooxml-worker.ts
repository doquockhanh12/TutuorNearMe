// Isolated Python standard-library worker. Only passive, internal XML package parts are supported.
export const ooxmlWorker = String.raw`
import io, posixpath, re, stat, struct, sys, zipfile, zlib
from xml.parsers import expat
from xml.etree.ElementTree import TreeBuilder

def check(condition):
    if not condition: raise ValueError('unsupported document')

BASE = 'http://schemas.openxmlformats.org/'
PACKAGE = BASE + 'package/2006/'
OFFICE = BASE + 'officeDocument/2006/relationships'
W = BASE + 'wordprocessingml/2006/main'
S = BASE + 'spreadsheetml/2006/main'
P = BASE + 'presentationml/2006/main'
A = BASE + 'drawingml/2006/main'
CT = PACKAGE + 'content-types'
R = PACKAGE + 'relationships'
OO = 'application/vnd.openxmlformats-officedocument.'
REL_MIME = 'application/vnd.openxmlformats-package.relationships+xml'
# Each allowed part has a fixed media type and a verified root element.
parts = [
    (r'word/document\.xml', OO+'wordprocessingml.document.main+xml', W, 'document', 'docx', 'officeDocument'),
    (r'xl/workbook\.xml', OO+'spreadsheetml.sheet.main+xml', S, 'workbook', 'xlsx', 'officeDocument'),
    (r'ppt/presentation\.xml', OO+'presentationml.presentation.main+xml', P, 'presentation', 'pptx', 'officeDocument'),
    (r'xl/worksheets/sheet[1-9][0-9]*\.xml', OO+'spreadsheetml.worksheet+xml', S, 'worksheet', 'xlsx', 'worksheet'),
    (r'xl/sharedStrings\.xml', OO+'spreadsheetml.sharedStrings+xml', S, 'sst', 'xlsx', 'sharedStrings'),
    (r'ppt/slides/slide[1-9][0-9]*\.xml', OO+'presentationml.slide+xml', P, 'sld', 'pptx', 'slide'),
]

def parse_xml(data):
    check(expat.version_info >= (2, 6, 0))
    builder = TreeBuilder()
    parser = expat.ParserCreate('UTF-8', '|')
    depth = count = 0
    def start(tag, attrs):
        nonlocal depth, count
        depth += 1
        count += 1
        check(depth <= 80 and count <= 150000 and len(attrs) <= 32)
        builder.start(tag, attrs)
    def end(tag):
        nonlocal depth
        depth -= 1
        builder.end(tag)
    def forbidden(*_):
        raise ValueError('unsupported XML feature')
    parser.StartElementHandler, parser.EndElementHandler = start, end
    parser.CharacterDataHandler = builder.data
    parser.StartDoctypeDeclHandler = parser.ProcessingInstructionHandler = forbidden
    parser.ExternalEntityRefHandler = parser.EntityDeclHandler = forbidden
    parser.Parse(data, True)
    return builder.close()

def unpack(data):
    check(data.startswith(b'PK\x03\x04') and data[-22:-18] == b'PK\x05\x06')
    disk, cd_disk, n_disk, n, cd_size, cd, comment = struct.unpack_from('<4H2IH', data, len(data)-18)
    check(disk == cd_disk == comment == 0 and 1 <= n == n_disk <= 1000 and cd + cd_size == len(data)-22)
    result, folded, loc, central = {}, set(), 0, cd
    with zipfile.ZipFile(io.BytesIO(data)) as package:
        infos = package.infolist()
        check(len(infos) == n)
        # Validate the complete declared expansion before touching any member data.
        check(all(0 < member.file_size <= 16*1024*1024 for member in infos))
        check(sum(member.file_size for member in infos) <= 64*1024*1024)
        for member in infos:
            name = member.orig_filename
            check(member.filename == name and re.fullmatch(r'[A-Za-z0-9_./\[\]-]{1,240}', name))
            check(not name.startswith('/') and name == posixpath.normpath(name) and not name.startswith('../'))
            check(name.lower() not in folded and not member.extra and not member.comment and member.volume == 0)
            check(member.flag_bits in (0, 0x800) and member.compress_type in (0,8))
            check(stat.S_IFMT(member.external_attr >> 16) in (0, stat.S_IFREG))
            raw_name = name.encode('ascii')
            check(data[central:central+4] == b'PK\x01\x02')
            check(struct.unpack_from('<HHH', data, central+28) == (len(raw_name),0,0))
            check(data[central+46:central+46+len(raw_name)] == raw_name)
            central += 46 + len(raw_name)
            check(loc == member.header_offset and data[loc:loc+4] == b'PK\x03\x04')
            _, flags, method, _, _, crc, size, expanded, namelen, extralen = struct.unpack_from('<5H3I2H', data, loc+4)
            check((flags,method,crc,size,expanded) == (member.flag_bits,member.compress_type,member.CRC,member.compress_size,member.file_size))
            check(namelen == len(raw_name) and extralen == 0 and data[loc+30:loc+30+namelen] == raw_name)
            loc += 30 + namelen
            check(loc + size <= cd)
            compressed = data[loc:loc+size]
            loc += size
            if method == 8:
                dec = zlib.decompressobj(-15)
                buf = dec.decompress(compressed, expanded+1)
                check(dec.eof and not dec.unused_data and not dec.unconsumed_tail)
            else:
                buf = compressed
            check(len(buf) == expanded and zlib.crc32(buf) == crc)
            # Only XML is admitted. Nested ZIP, OLE, media, embedded binaries and unknown parts fail here.
            result[name] = parse_xml(buf)
            folded.add(name.lower())
    check(loc == cd and central == len(data)-22)
    return result

tags = {
 W: set('document body p r t br tab tbl tblPr tblGrid gridCol tr tc pPr rPr b i u jc sectPr pgSz pgMar'.split()),
 S: set('workbook sheets sheet worksheet sheetData row c v is t sst si r dimension sheetViews sheetView selection sheetFormatPr'.split()),
 P: set('presentation sldIdLst sldId sldSz notesSz sld cSld spTree nvGrpSpPr cNvPr cNvGrpSpPr nvPr grpSpPr sp nvSpPr cNvSpPr spPr txBody clrMapOvr'.split()),
 A: set('xfrm off ext chOff chExt prstGeom avLst bodyPr lstStyle p pPr r rPr t endParaRPr masterClrMapping'.split()),
}
attributes = set('val w h top right bottom left header footer gutter orient name sheetId r t spans s ref count uniqueCount workbookViewId activeCell sqref defaultRowHeight id cx cy x y type prst lang sz b i'.split())

def validate(data):
    members = unpack(data)
    manifest = members['[Content_Types].xml']
    check(manifest.tag == CT+'|Types' and not manifest.attrib)
    overrides, defaults = {}, {}
    for node in manifest:
        check(not len(node))
        if node.tag == CT+'|Override':
            check(set(node.attrib) == {'PartName','ContentType'})
            path = node.attrib['PartName']
            check(path.startswith('/') and path[1:] in members and path[1:] not in overrides)
            overrides[path[1:]] = node.attrib['ContentType']
        else:
            check(node.tag == CT+'|Default' and set(node.attrib) == {'Extension','ContentType'})
            ext, typ = node.attrib['Extension'], node.attrib['ContentType']
            check((ext,typ) in (('xml','application/xml'),('rels',REL_MIME)) and ext not in defaults)
            defaults[ext] = typ
    kinds, families, links, ref_ids, declared_ids = {}, set(), {}, {}, {}
    for name, root in members.items():
        if name == '[Content_Types].xml': continue
        mime = overrides.get(name, defaults.get(name.rsplit('.',1)[-1]))
        if name.endswith('.rels'):
            check(mime == REL_MIME and root.tag == R+'|Relationships' and not root.attrib)
            if name == '_rels/.rels': owner = ''
            else:
                match = re.fullmatch(r'(.+/)?_rels/([^/]+)\.rels', name)
                check(match)
                owner = (match[1] or '')+match[2]
                check(owner in members and not owner.endswith('.rels') and owner != '[Content_Types].xml')
            ids = {}
            links[owner] = []
            for rel in root:
                check(rel.tag == R+'|Relationship' and not len(rel) and set(rel.attrib) == {'Id','Type','Target'})
                rid, typ, target = (rel.attrib[k] for k in ('Id','Type','Target'))
                check(re.fullmatch(r'[A-Za-z_][A-Za-z0-9_.-]*',rid) and rid not in ids)
                check(typ.startswith(OFFICE+'/') and re.fullmatch(r'[A-Za-z0-9_./-]+',target) and not target.startswith('/'))
                dest = posixpath.normpath(posixpath.join(posixpath.dirname(owner),target))
                check(not dest.startswith('../') and dest in members)
                ids[rid] = typ[len(OFFICE)+1:]
                links[owner].append((typ[len(OFFICE)+1:],dest))
            declared_ids[owner] = ids
            continue
        part = next((p for p in parts if re.fullmatch(p[0],name)), None)
        check(part and mime == part[1] and root.tag == part[2]+'|'+part[3])
        kinds[name] = part[5]
        families.add(part[4])
        for element in root.iter():
            ns, tag = element.tag.split('|')
            check(ns in ({P,A} if part[2] == P else {part[2]}) and tag in tags[ns])
            for key, value in element.attrib.items():
                if key == OFFICE+'|id':
                    check((ns,tag) in ((P,'sldId'),(S,'sheet')))
                    ref_ids.setdefault(name,set()).add(value)
                elif key == 'http://www.w3.org/XML/1998/namespace|space': check(value in ('default','preserve'))
                else:
                    if '|' in key:
                        ans,key = key.split('|')
                        check(ans == W and ns == W)
                    check(key in attributes and len(value) <= 4096)
        direct = {child.tag for child in root}
        if part[3] == 'document': check(W+'|body' in direct)
        if part[3] == 'workbook': check(S+'|sheets' in direct and ref_ids.get(name))
        if part[3] == 'presentation': check(P+'|sldIdLst' in direct and ref_ids.get(name))
        if part[3] == 'worksheet': check(S+'|sheetData' in direct)
        if part[3] == 'sld': check(P+'|cSld' in direct)
    check(len(families) == 1 and len(links.get('',[])) == 1 and links[''][0][0] == 'officeDocument')
    main = links[''][0][1]
    for owner, outgoing in links.items():
        for typ, dest in outgoing:
            check(kinds.get(dest) == typ and ((owner == '' and typ == 'officeDocument') or
                (owner == main and typ in ('worksheet','sharedStrings','slide'))))
    check({dest for outgoing in links.values() for _, dest in outgoing} == set(kinds))
    for owner, ids in ref_ids.items():
        expected = 'worksheet' if owner == 'xl/workbook.xml' else 'slide'
        check(all(declared_ids.get(owner,{}).get(i) == expected for i in ids))
    return families.pop()

try:
    data = sys.stdin.buffer.read(6*1024*1024+1)
    check(0 < len(data) <= 6*1024*1024)
    sys.stdout.write(validate(data))
except MemoryError: raise
except Exception: sys.stdout.write('REJECT')
`;
