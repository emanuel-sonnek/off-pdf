import { degrees, PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import { toUser, visualSize } from './stamp';
import type { Box } from '../shared/box-editor';

export type NewFieldKind = 'text' | 'multiline' | 'check' | 'dropdown';

export interface NewField extends Box {
  kind: NewFieldKind;
  name: string;
  required: boolean;
  /** Einträge bei Auswahllisten */
  options: string[];
}

export const FIELD_KINDS: { id: NewFieldKind; icon: string; label: string; size: [number, number] }[] = [
  { id: 'text', icon: 'textbox', label: 'Textfeld', size: [180, 22] },
  { id: 'multiline', icon: 'lines', label: 'Mehrzeilig', size: [260, 70] },
  { id: 'check', icon: 'checkbox', label: 'Ankreuzfeld', size: [14, 14] },
  { id: 'dropdown', icon: 'listbox', label: 'Auswahlliste', size: [160, 22] },
];

export async function countFields(bytes: Uint8Array): Promise<number> {
  try {
    return (await PDFDocument.load(bytes)).getForm().getFields().length;
  } catch {
    return 0;
  }
}

/** Fügt neue, ausfüllbare Felder ein. Vorhandene Felder bleiben erhalten. */
export async function addFormFields(bytes: Uint8Array, fields: NewField[]): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes);
  const form = doc.getForm();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const taken = new Set(form.getFields().map((f) => f.getName()));
  const unique = (n: string) => {
    const base = n.trim().replace(/\./g, ' ') || 'Feld';
    let k = base;
    for (let i = 2; taken.has(k); i++) k = `${base} ${i}`;
    taken.add(k);
    return k;
  };

  for (const f of fields) {
    const page = doc.getPage(f.page);
    const [W, H] = visualSize(page);
    const p = toUser(page, f.x * W, H - (f.y + f.h) * H);
    const opts = {
      x: p.x, y: p.y, width: f.w * W, height: f.h * H, rotate: degrees(p.angle), font,
      borderColor: rgb(0.55, 0.57, 0.62), borderWidth: 1, backgroundColor: rgb(0.94, 0.96, 1),
    };
    const name = unique(f.name);
    switch (f.kind) {
      case 'text':
      case 'multiline': {
        const tf = form.createTextField(name);
        if (f.kind === 'multiline') tf.enableMultiline();
        if (f.required) tf.enableRequired();
        tf.addToPage(page, opts);
        tf.setFontSize(f.kind === 'multiline' ? 10 : Math.max(6, Math.min(12, f.h * H * 0.6)));
        break;
      }
      case 'check': {
        const cb = form.createCheckBox(name);
        if (f.required) cb.enableRequired();
        cb.addToPage(page, opts);
        break;
      }
      case 'dropdown': {
        const dd = form.createDropdown(name);
        const items = f.options.map((o) => o.trim()).filter(Boolean);
        dd.addOptions(items.length ? items : ['Option 1']);
        if (f.required) dd.enableRequired();
        dd.addToPage(page, opts);
        dd.setFontSize(Math.max(6, Math.min(12, f.h * H * 0.6)));
        break;
      }
    }
  }
  form.updateFieldAppearances(font);
  doc.setProducer('OffPdf');
  return doc.save();
}
