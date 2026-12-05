import JSZip from 'jszip';
import type { Presentation, Slide } from './pptx-parser';
import { imageType, notesBody, slideRoot, treeStart, treeEnd } from './pptx-parser';
import { writeText } from './pptx-edit';
import { attr, child, children, element, emptyRelationships, ns, relationships, relPath, serialize, xml } from './xml';
import { link } from './xml';

const contentBase = 'application/vnd.openxmlformats-officedocument.presentationml.';
const types = {
  pptx: contentBase + 'presentation.main+xml',
  ppsx: contentBase + 'slideshow.main+xml',
  potx: contentBase + 'template.main+xml',
};
const colorMap = '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>';
const notesShape = '<p:sp><p:nvSpPr><p:cNvPr id="2" name="Notas del orador"/><p:cNvSpPr/><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p/></p:txBody></p:sp>';
const makeNotes = () => xml(slideRoot('notes') + treeStart + notesShape + treeEnd +
  '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>');

function relationshipAttribute(node: Element, id: string) {
  node.setAttributeNS(node.lookupNamespaceURI('r') ?? ns.r, 'r:id', id);
}

export async function savePresentation(deck: Presentation, extension: keyof typeof types): Promise<Uint8Array> {
  const snapshot = deck.slides.map(slide => ({
    // Text edits are already expressed as DrawingML paragraphs, runs and breaks.
    ...slide, doc: slide.doc.cloneNode(true) as Document, rels: slide.rels.cloneNode(true) as Document,
  }));
  const images = new Map(deck.addedImages);
  const manifest = deck.zip.file('[Content_Types].xml');
  if (!manifest) throw new Error('Faltan los tipos de contenido del archivo.');
  const content = xml(await manifest.async('string'));
  const zip = new JSZip();
  zip.files = Object.assign(Object.create(null), deck.zip.files);
  const originalZip = deck.zip as JSZip & { comment?: string };
  const doc = xml(serialize(deck.doc));
  const rels = xml(serialize(deck.rels));
  const folder = deck.main.slice(0, deck.main.lastIndexOf('/'));
  const originalList = child(doc.documentElement, 'sldIdLst')!;
  const originalSlides = new Map(children(originalList, 'sldId').map(node => [attr(node, 'id'), node]));
  for (const node of originalSlides.values()) node.remove();
  const override = (path: string, type: string) => {
    const root = content.documentElement;
    const node = children(root, 'Override').find(item => attr(item, 'PartName') === '/' + path) ??
      element(root, 'Override', { PartName: '/' + path });
    node.setAttribute('ContentType', type);
  };
  const write = (path: string, part: Document) => zip.file(path, serialize(part));
  const available = (stem: string) => {
    let path = stem + '.xml';
    let suffix = 2;
    while (zip.file(path)) path = stem + '-' + suffix++ + '.xml';
    return path;
  };
  let master = relationships(rels, deck.main).find(rel => rel.type === 'notesMaster')?.target;
  function notesMaster(slide: Slide) {
    if (master) return master;
    master = available(folder + '/notesMasters/notesMasterVisor');
    const masterDoc = xml(slideRoot('notesMaster') + treeStart + notesShape + treeEnd + colorMap + '</p:notesMaster>');
    write(master, masterDoc);
    override(master, contentBase + 'notesMaster+xml');
    if (slide.theme && zip.file(slide.theme)) {
      const masterRels = emptyRelationships();
      link(masterRels, 'theme', slide.theme);
      write(relPath(master), masterRels);
    }
    const root = doc.documentElement;
    const list = child(root, 'notesMasterIdLst') ?? element(root, 'p:notesMasterIdLst');
    const after = children(root).find(item => !['sldMasterIdLst', 'notesMasterIdLst'].includes(item.localName));
    if (after) root.insertBefore(list, after);
    relationshipAttribute(element(list, 'p:notesMasterId'), link(rels, 'notesMaster', master));
    return master;
  }

  for (const slide of snapshot) {
    const node = originalSlides.get(slide.id) ?? element(originalList, 'p:sldId', { id: slide.id });
    originalList.append(node);
    relationshipAttribute(node, slide.rid ?? link(rels, 'slide', slide.path));

    const originalNotes = slide.notesPath ? deck.parts.get(slide.notesPath) : undefined;
    const copyNotes = slide.path !== slide.source && !!originalNotes;
    const changeNotes = slide.notes !== slide.notesOriginal;
    if (copyNotes || changeNotes) {
      const notes = originalNotes ? xml(serialize(originalNotes)) : makeNotes();
      if (changeNotes) {
        let body = notesBody(notes);
        if (!body) {
          const fresh = makeNotes();
          const sourceTree = child(child(fresh.documentElement, 'cSld'), 'spTree')!;
          const tree = child(child(notes.documentElement, 'cSld'), 'spTree')!;
          const clone = notes.importNode(child(sourceTree, 'sp')!, true);
          const ids = Array.from(tree.getElementsByTagNameNS('*', 'cNvPr')).map(item => Number(attr(item, 'id')) || 0);
          clone.getElementsByTagNameNS('*', 'cNvPr')[0].setAttribute('id', String(Math.max(1, ...ids) + 1));
          const extension = child(tree, 'extLst') ?? null;
          tree.insertBefore(clone, extension);
          body = child(clone, 'txBody')!;
        }
        writeText(body, slide.notes);
      }
      const existing = slide.path === slide.source && !!originalNotes;
      const path = existing ? slide.notesPath! :
        available(folder + '/notesSlides/notesVisor' + slide.id);
      if (!existing) {
        for (const rel of children(slide.rels.documentElement)) {
          if (attr(rel, 'Type').endsWith('/notesSlide')) rel.remove();
        }
        link(slide.rels, 'notesSlide', path);
        const prior = slide.notesPath && deck.zip.file(relPath(slide.notesPath));
        const notesRels = prior ? xml(await prior.async('string')) : emptyRelationships();
        // Keep optional notes relationships valid even when taking a copy into another directory.
        if (slide.notesPath) {
          const resolved = relationships(notesRels, slide.notesPath);
          for (const rel of children(notesRels.documentElement)) {
            const target = resolved.find(item => item.id === attr(rel, 'Id'))?.target;
            if (target) rel.setAttribute('Target', '/' + target);
          }
        }
        for (const rel of children(notesRels.documentElement)) if (attr(rel, 'Type').endsWith('/slide')) rel.remove();
        link(notesRels, 'slide', slide.path);
        if (!relationships(notesRels, path).some(rel => rel.type === 'notesMaster')) {
          link(notesRels, 'notesMaster', notesMaster(slide));
        }
        write(relPath(path), notesRels);
        override(path, contentBase + 'notesSlide+xml');
      }
      write(path, notes);
    }
    if (slide.modified || !slide.source) write(slide.path, slide.doc);
    const relationshipsPath = relPath(slide.path);
    const originalRelationships = deck.parts.get(relationshipsPath);
    if (children(slide.rels.documentElement).length &&
        (!originalRelationships || serialize(originalRelationships) !== serialize(slide.rels))) {
      write(relationshipsPath, slide.rels);
    }
    if (slide.path !== slide.source) override(slide.path, contentBase + 'slide+xml');
  }

  // Retain original parts so internal hyperlinks and custom shows keep their relationships.
  const usedMedia = new Set(snapshot.flatMap(slide => relationships(slide.rels, slide.path)
    .filter(rel => rel.type === 'image').map(rel => rel.target)));
  for (const [path, bytes] of images) {
    if (!usedMedia.has(path)) continue;
    zip.file(path, bytes);
    override(path, imageType(path));
  }
  override(deck.main, types[extension]);
  write(deck.main, doc);
  write(relPath(deck.main), rels);
  write('[Content_Types].xml', content);
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', comment: originalZip.comment });
}
