import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFObject, PDFRawStream, PDFRef, PDFStream } from 'pdf-lib';
import { unzlibSync } from 'fflate';

export type Level = 'lossless' | 'balanced' | 'strong';

export interface CompressResult {
  data: Uint8Array;
  imagesTotal: number;
  imagesReduced: number;
}

/** Bildeinstellungen je Stufe: maximale Kantenlänge in Pixel und JPEG-Qualität. */
export const LEVELS: Record<Level, { maxPx: number; quality: number } | null> = {
  lossless: null,
  balanced: { maxPx: 2000, quality: 0.75 },
  strong: { maxPx: 1200, quality: 0.55 },
};

const N = (s: string) => PDFName.of(s);

function components(doc: PDFDocument, cs: PDFObject | undefined): number | null {
  if (cs instanceof PDFRef) cs = doc.context.lookup(cs);
  if (cs === N('DeviceRGB') || cs === N('CalRGB')) return 3;
  if (cs === N('DeviceGray') || cs === N('CalGray')) return 1;
  if (cs instanceof PDFArray && cs.size() > 1 && cs.get(0) === N('ICCBased')) {
    const icc = doc.context.lookup(cs.get(1));
    const n = icc instanceof PDFStream ? icc.dict.lookup(N('N')) : undefined;
    return n instanceof PDFNumber && (n.asNumber() === 1 || n.asNumber() === 3) ? n.asNumber() : null;
  }
  return null; // CMYK, Indexed, Separation … lieber unverändert lassen
}

async function toJpeg(source: CanvasImageSource, w: number, h: number, maxPx: number, quality: number): Promise<{ bytes: Uint8Array; w: number; h: number }> {
  const k = Math.min(1, maxPx / Math.max(w, h));
  const tw = Math.max(1, Math.round(w * k)), th = Math.max(1, Math.round(h * k));
  const canvas = new OffscreenCanvas(tw, th);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, tw, th);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, tw, th);
  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality });
  return { bytes: new Uint8Array(await blob.arrayBuffer()), w: tw, h: th };
}

/**
 * Verkleinert eingebettete Bilder (JPEG und unkomprimierte RGB/Graustufen-Bilder)
 * und speichert mit Objekt-Streams. Text und Vektorgrafik bleiben unverändert.
 */
export async function compressPdf(bytes: Uint8Array, level: Level, onProgress?: (done: number, total: number) => void): Promise<CompressResult> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const settings = LEVELS[level];
  let total = 0, reduced = 0;

  if (settings) {
    const objects = doc.context.enumerateIndirectObjects();
    // Masken nicht anfassen: sie müssen Graustufen bleiben
    const masks = new Set<string>();
    for (const [, obj] of objects) {
      if (obj instanceof PDFStream) {
        const sm = obj.dict.get(N('SMask'));
        if (sm instanceof PDFRef) masks.add(sm.toString());
      }
    }
    const images = objects.filter(([ref, obj]) =>
      obj instanceof PDFRawStream && obj.dict.get(N('Subtype')) === N('Image') && !masks.has(ref.toString()));
    total = images.length;

    for (const [i, [ref, obj]] of images.entries()) {
      onProgress?.(i, total);
      const s = obj as PDFRawStream;
      const d = s.dict;
      try {
        if (d.get(N('ImageMask')) || d.get(N('Decode'))) continue;
        const w = (d.lookup(N('Width')) as PDFNumber).asNumber();
        const h = (d.lookup(N('Height')) as PDFNumber).asNumber();
        if (w * h < 128 * 128) continue;
        const bpc = d.lookup(N('BitsPerComponent'));
        const comps = components(doc, d.get(N('ColorSpace')));
        const filter = d.lookup(N('Filter'));
        const f = filter instanceof PDFArray && filter.size() === 1 ? filter.get(0) : filter;
        let out: { bytes: Uint8Array; w: number; h: number } | null = null;

        if (f === N('DCTDecode') && comps) {
          const bmp = await createImageBitmap(new Blob([s.contents as BlobPart], { type: 'image/jpeg' }));
          out = await toJpeg(bmp, bmp.width, bmp.height, settings.maxPx, settings.quality);
          bmp.close();
        } else if (f === N('FlateDecode') && comps && bpc instanceof PDFNumber && bpc.asNumber() === 8 && !d.get(N('DecodeParms'))) {
          const raw = unzlibSync(s.contents);
          if (raw.length < w * h * comps) continue;
          const rgba = new Uint8ClampedArray(w * h * 4);
          for (let p = 0, q = 0; p < w * h; p++, q += comps) {
            rgba[p * 4] = raw[q];
            rgba[p * 4 + 1] = raw[comps === 3 ? q + 1 : q];
            rgba[p * 4 + 2] = raw[comps === 3 ? q + 2 : q];
            rgba[p * 4 + 3] = 255;
          }
          const bmp = await createImageBitmap(new ImageData(rgba, w, h));
          out = await toJpeg(bmp, w, h, settings.maxPx, settings.quality);
          bmp.close();
        }

        if (!out || out.bytes.length > s.contents.length * 0.9) continue;
        const nd = d.clone(doc.context) as PDFDict;
        nd.set(N('Width'), PDFNumber.of(out.w));
        nd.set(N('Height'), PDFNumber.of(out.h));
        nd.set(N('Filter'), N('DCTDecode'));
        nd.set(N('ColorSpace'), N('DeviceRGB'));
        nd.set(N('BitsPerComponent'), PDFNumber.of(8));
        nd.delete(N('DecodeParms'));
        doc.context.assign(ref, PDFRawStream.of(nd, out.bytes));
        reduced++;
      } catch (e) {
        console.warn('Bild übersprungen', ref.toString(), e);
      }
    }
    onProgress?.(total, total);
  }

  const data = await doc.save({ useObjectStreams: true });
  return { data, imagesTotal: total, imagesReduced: reduced };
}
