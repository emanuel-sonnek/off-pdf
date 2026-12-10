import { PDFContext, PDFDict, PDFDocument, PDFName, PDFPageLeaf, PDFPageTree, PDFParser, PDFRef } from 'pdf-lib';

/**
 * Rettet, was zu retten ist: liest die Datei Objekt für Objekt (pdf-lib ignoriert dabei kaputte Querverweise),
 * ergänzt einen fehlenden Trailer und baut bei Bedarf den Seitenbaum aus den gefundenen Seiten neu auf.
 */
export async function salvagePdf(bytes: Uint8Array): Promise<{ data: Uint8Array; pages: number; rebuilt: boolean }> {
  // Abgeschnittene Dateien: ein offenes Objekt schließen, damit der Leser bis zum Ende kommt.
  const tail = new TextEncoder().encode('\nendstream\nendobj\n');
  const input = new Uint8Array(bytes.length + tail.length);
  input.set(bytes);
  input.set(tail, bytes.length);
  const context = await PDFParser.forBytesWithOptions(input, Infinity, false, false).parseDocument();
  // Fehlt der Trailer (oder zeigt er ins Leere), den Katalog unter den Objekten suchen.
  // So werden auch Kataloge in komprimierten Objektströmen gefunden.
  if (!(context.lookup(context.trailerInfo.Root) instanceof PDFDict)) {
    let root: PDFRef | undefined;
    for (const [ref, obj] of context.enumerateIndirectObjects()) {
      if (obj instanceof PDFDict && obj.get(PDFName.of('Type')) === PDFName.of('Catalog')) root = ref;
    }
    if (!root) return { data: new Uint8Array(), pages: 0, rebuilt: false };
    context.trailerInfo.Root = root;
  }
  context.trailerInfo.Encrypt = undefined;
  // Der Konstruktor ist in den Typen privat, aber der einzige Weg, ein Dokument aus einem Kontext zu bauen.
  const doc = new (PDFDocument as unknown as new (c: PDFContext, ignoreEncryption: boolean, updateMetadata: boolean) => PDFDocument)(context, true, false);
  let pages = 0;
  try { pages = doc.getPageCount(); } catch { /* Seitenbaum kaputt */ }
  let rebuilt = false;
  if (!pages) {
    const found: PDFRef[] = [];
    for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
      if (obj instanceof PDFPageLeaf || (obj instanceof PDFDict && obj.get(PDFName.of('Type')) === PDFName.of('Page'))) found.push(ref);
    }
    if (!found.length) return { data: new Uint8Array(), pages: 0, rebuilt };
    found.sort((a, b) => a.objectNumber - b.objectNumber);
    const tree = PDFPageTree.withContext(doc.context);
    const treeRef = doc.context.register(tree);
    for (const ref of found) {
      tree.pushLeafNode(ref);
      (doc.context.lookup(ref) as PDFDict).set(PDFName.of('Parent'), treeRef);
    }
    doc.catalog.set(PDFName.of('Pages'), treeRef);
    pages = found.length;
    rebuilt = true;
  }
  doc.setProducer('OffPdf');
  return { data: await doc.save(), pages, rebuilt };
}
