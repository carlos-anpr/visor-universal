import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { build } from 'esbuild';
import JSZip from 'jszip';

const compiled = await build({ stdin: { contents: "export * from './src/doc-properties'; export * from './src/doc-pictures'; export * from './src/doc-binary'; export * from './src/legacy-model'; export * from './src/rtf-word';", resolveDir: process.cwd() },
  bundle: true, write: false, platform: 'browser', format: 'esm' });
globalThis.XMLSerializer ??= class {};
const { charProps, paragraphProps, fontsFrom, styleSheet, pictures, listKinds, parseBinaryWord, makeDocx, parseRtf } =
  await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].contents).toString('base64'));

const args = (op, bytes) => [op & 255, op >> 8, ...bytes];
const color = charProps(Uint8Array.from([
  ...args(0x6870,[14,65,148,0]), ...args(0x4a43,[20,0]), ...args(0x4a4f,[1,0]),
  ...args(0x083a,[1]), ...args(0x2a0c,[7]),
]), ['Arial','Calibri']);
assert.equal(color.color,'0E4194');
assert.equal(color.size,20);
assert.equal(color.font,'Calibri');
assert.equal(color.smallCaps,true);
assert.equal(color.highlight,'yellow');
const makeFont=name=>{
  const label=Buffer.from(name+'\0','utf16le');
  const bytes=Buffer.alloc(40+label.length);
  bytes[0]=bytes.length-1;
  label.copy(bytes,40);
  return bytes;
};
const fonts=fontsFrom(Buffer.concat([Buffer.from([2,0,0,0]),makeFont('Arial'),makeFont('Calibri')]));
assert.deepEqual(fonts,['Arial','Calibri']);
const baseHeader=Buffer.alloc(20);
baseHeader.writeUInt16LE(18,0);baseHeader.writeUInt16LE(2,2);baseHeader.writeUInt16LE(10,4);
const std=(base, p, c)=>{
  const fixed=Buffer.alloc(10);
  fixed.writeUInt16LE((base<<4)|1,2);
  fixed.writeUInt16LE(2,4);
  const upx=bytes=>Buffer.from([bytes.length,0,...bytes,...(bytes.length%2?[0]:[])]);
  const payload=Buffer.concat([fixed,Buffer.from([1,0,65,0,0,0]),upx(p),upx(c)]);
  const prefix=Buffer.alloc(2);prefix.writeUInt16LE(payload.length,0);
  return Buffer.concat([prefix,payload]);
};
const styles=styleSheet(Buffer.concat([baseHeader,
  std(0xfff,[0,0,...args(0x2461,[2])],[...args(0x4a4f,[1,0]),...args(0x4a43,[24,0])]),
  std(0,[0,0,...args(0xa413,[40,0])],args(0x0836,[1])),
]),fonts,new Uint8Array());
assert.equal(styles.get(1).paragraph.align,'right');
assert.equal(styles.get(1).paragraph.spacing.before,40);
assert.equal(styles.get(1).char.font,'Calibri');
assert.equal(styles.get(1).char.size,24);
assert.equal(styles.get(1).char.italic,true);
const lstf=Buffer.alloc(30);
lstf.writeUInt16LE(1,0);lstf.writeUInt32LE(42,2);lstf[28]=1;
const lvl=Buffer.alloc(28);
lvl.writeInt32LE(1,0);lvl[4]=23;
const listPapx=Buffer.from([...args(0x845e,[0xd0,2]),...args(0x8460,[0x10,0xff])]);
lvl[25]=listPapx.length;
const lfo=Buffer.alloc(20);lfo.writeUInt32LE(1,0);lfo.writeUInt32LE(42,4);
const list=listKinds(Buffer.concat([lstf,lvl,listPapx,Buffer.from([1,0,0xb7,0xf0])]),lfo).get(1)[0];
assert.deepEqual(list,{format:'bullet',label:'•',start:1,left:720,first:-240});
const spacing=paragraphProps(Uint8Array.from([
  ...args(0x2407,[1]),...args(0x245b,[1]),...args(0x245c,[0]),...args(0xa413,[0,0]),
  ...args(0xa414,[40,0]),...args(0x6412,[0xd8,0xff,0,0]),...args(0xc60d,[5,0,1,0xd0,2,2]),
  ...args(0xd632,[6,0,1,5,3,40,0]),
]),new Uint8Array());
assert.equal(spacing.pageBreakBefore,true);
assert.deepEqual(spacing.spacing,{beforeAuto:true,afterAuto:false,before:0,after:40,line:40,rule:'exact'});
assert.deepEqual(spacing.tabs,[{at:720,type:'right',leader:'none'}]);
assert.deepEqual(spacing.format.cells[0].margins,{top:40,bottom:40});

const rowDefinition=Buffer.alloc(47);
rowDefinition[0]=2;
rowDefinition.writeInt16LE(1750,3);
rowDefinition.writeInt16LE(9000,5);
const fmt=paragraphProps(Uint8Array.from([
  ...args(0x2461,[2]), ...args(0x460b,[3,0]),
  ...args(0xd608,[48,0,...rowDefinition]),
  ...args(0xd62f,[11,0,1,1,14,65,148,0,12,1,0,0]),
  ...args(0xd670,[10,0,0,0,255,14,65,148,0,0,0]),
]),new Uint8Array());
assert.equal(fmt.align,'right');
assert.equal(fmt.list,'bullet');
assert.deepEqual(fmt.format.widths,[1750,7250]);
assert.deepEqual(fmt.format.cells[0].borders.top,{style:'single',size:12,color:'0E4194'});
assert.equal(fmt.format.cells[0].shading,'0E4194');

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jLxQAAAAASUVORK5CYII=','base64');
const data=Buffer.alloc(68+png.length);
data.writeUInt32LE(data.length,0); data.writeUInt16LE(68,4);
data.writeInt16LE(240,28); data.writeInt16LE(120,30);
data.writeUInt16LE(1250,32); data.writeUInt16LE(1000,34);
png.copy(data,68);
const image=pictures(data,new Uint8Array(),new Uint8Array()).inline(0);
assert.deepEqual(Buffer.from(image.bytes),png);
assert.equal(image.width,190500);
assert.equal(image.height,76200);
function art(type,payload,head=0){
  const header=Buffer.alloc(8);
  header.writeUInt16LE(head,0);header.writeUInt16LE(type,2);header.writeUInt32LE(payload.length,4);
  return Buffer.concat([header,payload]);
}
const fbse=Buffer.alloc(36);
fbse.writeUInt32LE(0xffffffff,28);
const officeArt=art(0xf001,art(0xf007,Buffer.concat([fbse,png])),15);
const fopt=art(0xf00b,Buffer.from([4,1,1,0,0,0]),16);
const shape=art(0xf004,fopt,15);
const linked=Buffer.concat([Buffer.from(data.subarray(0,68)),shape]);
linked.writeUInt32LE(linked.length,0);
assert.deepEqual(Buffer.from(pictures(linked,new Uint8Array(),officeArt).inline(0).bytes),png);
const p=(text)=>({kind:'paragraph',runs:[{text}]});
const document=await JSZip.loadAsync(await makeDocx([
  {...p('Elemento'),list:'bullet',align:'right'},
  {kind:'table',rows:[[[p('A')],[p('B')]]],formats:[fmt.format]},
], {header:[{kind:'paragraph',runs:[{text:'Cabecera'},{text:'',image}]}]}));
const xml=await document.file('word/document.xml').async('string');
assert.match(xml,/<w:top w:val="none"\/>/);
assert.match(xml,/<w:top w:val="single" w:sz="12" w:color="0E4194"\/>/);
assert.match(xml,/w:fill="0E4194"/);
assert.match(xml,/<w:gridCol w:w="1750"\/><w:gridCol w:w="7250"\/>/);
assert.match(xml,/<w:jc w:val="right"\/>/);
assert.match(await document.file('word/numbering.xml').async('string'),/w:numFmt w:val="bullet"/);
assert.match(await document.file('word/header1.xml').async('string'),/<w:drawing>/);
assert.ok(document.file('word/_rels/header1.xml.rels'));
assert.deepEqual(await document.file('word/media/image1.png').async('nodebuffer'),png);
const richRtf=parseRtf(String.raw`{\rtf1{\colortbl;\red14\green65\blue148;}\cf1\fs22 Color\par
\trowd\clbrdrt\brdrs\brdrw30\brdrcf1\cellx1750\cellx9000\intbl A\cell B\cell\row}`);
assert.equal(richRtf[0].runs[0].color,'0e4194');
assert.equal(richRtf[0].runs[0].size,22);
assert.deepEqual(richRtf[1].formats[0].widths,[1750,7250]);
assert.deepEqual(richRtf[1].formats[0].cells[0].borders.top,{style:'single',size:12,color:'0e4194'});
console.log('MS-DOC y RTF: formato de carácter, párrafo, tabla, numeración, cabecera e imagen PNG verificados.');

if(process.env.UVDOCX_FIDELITY_DOC){
  // Read only with the normal shared Windows read handle. Emit counts, never document text.
  const source=await readFile(process.env.UVDOCX_FIDELITY_DOC);
  const {blocks,layout}=parseBinaryWord(source);
  const zip=await JSZip.loadAsync(await makeDocx(blocks,layout));
  const parts=await Promise.all(Object.keys(zip.files).filter(name=>/^word\/(?:document|header1|footer1|numbering)\.xml$/.test(name))
    .map(name=>zip.file(name).async('string')));
  const x=parts.join('');
  const count=(regex)=>[...x.matchAll(regex)].length;
  const metrics={
    coloredRuns:count(/<w:color w:val="(?!000000)[0-9A-F]{6}"/gi),
    rightAlignment:count(/<w:jc w:val="right"/g),
    unequalGrid:[...x.matchAll(/<w:tblGrid>(.*?)<\/w:tblGrid>/g)].filter(m=>new Set([...m[1].matchAll(/w:w="(\d+)"/g)].map(n=>n[1])).size>1).length,
    borderless:count(/<w:(?:top|bottom|left|right|insideH|insideV) w:val="none"/g),
    coloredBorders:count(/<w:(?:top|bottom|left|right|insideH|insideV) [^>]+w:color="(?!000000)[0-9A-F]{6}"/gi),
    shading:count(/w:fill="(?!FFFFFF)[0-9A-F]{6}"/gi),
    pageDimensions:count(/<w:pgSz w:w="\d+" w:h="\d+"/g),
    lists:count(/<w:numPr>/g),
    header:!!zip.file('word/header1.xml'),
    media:Object.keys(zip.files).filter(name=>/^word\/media\/image/.test(name)).length,
  };
  console.log('Validación confidencial (solo métricas):',JSON.stringify(metrics));
  for(const key of ['coloredRuns','rightAlignment','unequalGrid','borderless','coloredBorders','lists','header','media','pageDimensions'])
    assert.ok(metrics[key], 'Falta la propiedad de fidelidad: '+key);
}



