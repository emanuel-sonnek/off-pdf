import { PDFContext, PDFDict, PDFDocument, PDFName, PDFPageLeaf, PDFPageTree, PDFParser, PDFRef } from 'pdf-lib';

/**
 * Salvages what can be saved: reads the file object by object (pdf-lib ignores broken cross-references),
 * restores a missing trailer and, if needed, rebuilds the page tree from the pages found.
 */
export async function salvagePdf(bytes: Uint8Array): Promise<{ data: Uint8Array; pages: number; rebuilt: boolean }> {
  // Truncated files: close an open object so the parser gets to the end.
  const tail = new TextEncoder().encode('\nendstream\nendobj\n');
  const input = new Uint8Array(bytes.length + tail.length);
  input.set(bytes);
  input.set(tail, bytes.length);
  const context = await PDFParser.forBytesWithOptions(input, Infinity, false, false).parseDocument();
  // If the trailer is missing (or points nowhere), look for the catalog among the objects.
  // This also finds catalogs inside compressed object streams.
  if (!(context.lookup(context.trailerInfo.Root) instanceof PDFDict)) {
    let root: PDFRef | undefined;
    for (const [ref, obj] of context.enumerateIndirectObjects()) {
      if (obj instanceof PDFDict && obj.get(PDFName.of('Type')) === PDFName.of('Catalog')) root = ref;
    }
    if (!root) return { data: new Uint8Array(), pages: 0, rebuilt: false };
    context.trailerInfo.Root = root;
  }
  context.trailerInfo.Encrypt = undefined;
  // The constructor is private in the typings, but it is the only way to build a document from a context.
  const doc = new (PDFDocument as unknown as new (c: PDFContext, ignoreEncryption: boolean, updateMetadata: boolean) => PDFDocument)(context, true, false);
  let pages = 0;
  try { pages = doc.getPageCount(); } catch { /* page tree broken */ }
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
