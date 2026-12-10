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
  /** File handed over to another tool (e.g. for unlocking). */
  readonly handoff = signal<File | null>(null);
  /** Last error while loading a file, also shown in the drop zone. */
  readonly fileError = signal<string | null>(null);
  private router = inject(Router);
  private seq = 0;
  private fileErrorTimer?: ReturnType<typeof setTimeout>;

  /** Remembers a load error for the drop zone (cleared after 10 s or on a new selection). */
  fileProblem(text: string | null): void {
    clearTimeout(this.fileErrorTimer);
    this.fileError.set(text);
    if (text) this.fileErrorTimer = setTimeout(() => this.fileError.set(null), 10000);
  }

  /** Opens a tool and hands it a file. */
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

  /** Runs a task with a loading overlay and reports errors in a friendly way. */
  async run<T>(label: string, fn: () => Promise<T>): Promise<T | undefined> {
    this.busy.set(label);
    await new Promise((r) => setTimeout(r, 30)); // paint the overlay first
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
