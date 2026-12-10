import { dropDanglingAnnots } from './content';
import { PDFCheckBox, PDFDocument, PDFDropdown, PDFField, PDFOptionList, PDFRadioGroup, PDFRef, PDFTextField } from 'pdf-lib';

export type FieldKind = 'text' | 'checkbox' | 'radio' | 'dropdown' | 'list';

export interface FormWidget {
  page: number;
  /** Lage auf der sichtbaren Seite als Anteil (0..1), Ursprung oben links; null bei gedrehten Seiten */
  x: number; y: number; w: number; h: number;
  /** Höhe als Anteil der Seitenbreite, für die Schriftgröße */
  hRel: number;
  /** Exportwert bei Optionsfeldern */
  option?: string;
}

export interface FormField {
  name: string;
  label: string;
  kind: FieldKind;
  multiline: boolean;
  readOnly: boolean;
  options: string[];
  value: string | boolean | string[];
  widgets: FormWidget[];
}

export async function readForm(bytes: Uint8Array): Promise<FormField[]> {
  const doc = await PDFDocument.load(bytes);
  const form = doc.getForm();
  const pages = doc.getPages();
  // Annotation-Referenz → Seitenindex
  const pageOf = new Map<string, number>();
  pages.forEach((p, i) => p.node.Annots()?.asArray().forEach((a) => a instanceof PDFRef && pageOf.set(a.toString(), i)));

  const out: FormField[] = [];
  for (const f of form.getFields()) {
    const kind = kindOf(f);
    if (!kind) continue;
    const widgets: FormWidget[] = [];
    const radioOpts = f instanceof PDFRadioGroup ? f.getOptions() : [];
    for (const [wi, wdg] of f.acroField.getWidgets().entries()) {
      const ref = doc.context.getObjectRef(wdg.dict);
      let page = ref ? pageOf.get(ref.toString()) : undefined;
      if (page === undefined) {
        const pref = wdg.P();
        page = pref ? pages.findIndex((p) => p.ref === pref) : -1;
      }
      if (page === undefined || page < 0) continue;
      const pg = pages[page];
      if (pg.getRotation().angle % 360 !== 0) continue; // Overlay nur für ungedrehte Seiten
      const box = pg.getCropBox();
      const r = wdg.getRectangle();
      widgets.push({
        page,
        x: (r.x - box.x) / box.width,
        y: 1 - (r.y + r.height - box.y) / box.height,
        w: r.width / box.width,
        h: r.height / box.height,
        hRel: r.height / box.width,
        option: kind === 'radio' ? (radioOpts[wi] ?? wdg.getOnValue()?.decodeText()) : undefined,
      });
    }
    const name = f.getName();
    out.push({
      name,
      label: name.split('.').pop()!.replace(/[_-]+/g, ' ').trim(),
      kind,
      multiline: f instanceof PDFTextField && f.isMultiline(),
      readOnly: f.isReadOnly(),
      options: f instanceof PDFDropdown || f instanceof PDFOptionList || f instanceof PDFRadioGroup ? f.getOptions() : [],
      value: valueOf(f),
      widgets,
    });
  }
  return out;
}

function kindOf(f: PDFField): FieldKind | null {
  if (f instanceof PDFTextField) return 'text';
  if (f instanceof PDFCheckBox) return 'checkbox';
  if (f instanceof PDFRadioGroup) return 'radio';
  if (f instanceof PDFDropdown) return 'dropdown';
  if (f instanceof PDFOptionList) return 'list';
  return null;
}

function valueOf(f: PDFField): FormField['value'] {
  if (f instanceof PDFTextField) return f.getText() ?? '';
  if (f instanceof PDFCheckBox) return f.isChecked();
  if (f instanceof PDFRadioGroup) return f.getSelected() ?? '';
  if (f instanceof PDFDropdown) return f.getSelected()[0] ?? '';
  if (f instanceof PDFOptionList) return f.getSelected();
  return '';
}

export async function fillForm(bytes: Uint8Array, values: Record<string, FormField['value']>, flatten: boolean): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes);
  const form = doc.getForm();
  for (const f of form.getFields()) {
    const v = values[f.getName()];
    if (v === undefined || f.isReadOnly()) continue;
    if (f instanceof PDFTextField) {
      // automatische Schriftgröße ist bei mehrzeiligen Feldern in pdf-lib viel zu groß
      if (f.isMultiline()) {
        const size = Number(/([\d.]+)\s+Tf/.exec(f.acroField.getDefaultAppearance() ?? '')?.[1] ?? 0);
        if (!size || size > 14) f.setFontSize(10);
      }
      f.setText(String(v) || undefined);
    }
    else if (f instanceof PDFCheckBox) (v ? f.check() : f.uncheck());
    else if (f instanceof PDFRadioGroup) (v ? f.select(String(v)) : f.clear());
    else if (f instanceof PDFDropdown) (v ? f.select(String(v)) : f.clear());
    else if (f instanceof PDFOptionList) (Array.isArray(v) && v.length ? f.select(v) : f.clear());
  }
  try {
    if (flatten) { form.flatten(); dropDanglingAnnots(doc); }
    doc.setProducer('OffPdf');
    return await doc.save();
  } catch (e) {
    if (String(e).includes('WinAnsi')) throw new Error('Ein Feld enthält Zeichen, die die Standardschrift nicht kann (z. B. Emojis).');
    throw e;
  }
}
