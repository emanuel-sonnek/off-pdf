import { SourceDoc } from '../core/models';
import { DamagedFileError, EncryptedFileError, PdfService } from '../core/pdf.service';
import { UiService } from '../core/ui.service';

/** Lädt mehrere Dateien; fehlerhafte werden übersprungen und gemeldet. */
export async function loadFiles(files: File[], pdf: PdfService, ui: UiService): Promise<SourceDoc[]> {
  const out: SourceDoc[] = [];
  await ui.run(files.length > 1 ? `Lese ${files.length} Dateien …` : 'Lese Datei …', async () => {
    for (const f of files) {
      try {
        out.push(await pdf.load(f));
      } catch (e) {
        if (e instanceof EncryptedFileError) {
          ui.fileProblem(e.message);
          ui.toast('error', `${e.message} Erst entsperren?`, { label: 'Entsperren', run: () => ui.openWith('/schuetzen', e.file) }, 9000);
          continue;
        }
        if (e instanceof DamagedFileError) {
          ui.fileProblem(e.message);
          ui.toast('error', e.message, { label: 'Reparieren', run: () => ui.openWith('/reparieren', e.file) }, 9000);
          continue;
        }
        const msg = e instanceof Error ? e.message : String(e);
        ui.fileProblem(msg);
        ui.toast('error', msg, undefined, 7000);
      }
    }
  });
  return out;
}
