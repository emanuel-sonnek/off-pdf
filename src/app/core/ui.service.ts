import { inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';

export interface Toast {
  id: number;
  kind: 'ok' | 'error' | 'info';
  text: string;
  action?: { label: string; run: () => void };
}

@Injectable({ providedIn: 'root' })
export class UiService {
  readonly toasts = signal<Toast[]>([]);
  readonly busy = signal<string | null>(null);
  /** Datei, die an ein anderes Werkzeug übergeben wird (z. B. zum Entsperren). */
  readonly handoff = signal<File | null>(null);
  /** Letzter Fehler beim Laden einer Datei, wird zusätzlich in der Ablagefläche gezeigt. */
  readonly fileError = signal<string | null>(null);
  private router = inject(Router);
  private seq = 0;
  private fileErrorTimer?: ReturnType<typeof setTimeout>;

  /** Merkt sich einen Ladefehler für die Ablagefläche (verschwindet nach 10 s oder bei neuer Auswahl). */
  fileProblem(text: string | null): void {
    clearTimeout(this.fileErrorTimer);
    this.fileError.set(text);
    if (text) this.fileErrorTimer = setTimeout(() => this.fileError.set(null), 10000);
  }

  /** Öffnet ein Werkzeug und übergibt ihm eine Datei. */
  openWith(path: string, file: File): void {
    this.handoff.set(file);
    this.router.navigateByUrl(path);
  }

  takeHandoff(): File | null {
    const f = this.handoff();
    this.handoff.set(null);
    return f;
  }

  toast(kind: Toast['kind'], text: string, action?: Toast['action'], ms = 4500): void {
    const t: Toast = { id: ++this.seq, kind, text, action };
    this.toasts.update((l) => [...l.slice(-2), t]);
    setTimeout(() => this.dismiss(t.id), ms);
  }

  clear(): void {
    this.toasts.set([]);
  }

  dismiss(id: number): void {
    this.toasts.update((l) => l.filter((t) => t.id !== id));
  }

  /** Führt eine Aufgabe mit Lade-Overlay aus und meldet Fehler freundlich. */
  async run<T>(label: string, fn: () => Promise<T>): Promise<T | undefined> {
    this.busy.set(label);
    await new Promise((r) => setTimeout(r, 30)); // Overlay zuerst zeichnen
    try {
      return await fn();
    } catch (e) {
      console.error(e);
      this.toast('error', e instanceof Error ? e.message : 'Unbekannter Fehler');
      return undefined;
    } finally {
      this.busy.set(null);
    }
  }
}
