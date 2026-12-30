import type { DiagnosticReport } from '../diagnostics/SelfTest';

/**
 * Renders a DiagnosticReport (device capabilities + compatibility checks) into the
 * diagnostics panel. Pure DOM rendering — no engine state. The report itself is
 * produced by diagnostics/SelfTest.
 */
export class DiagnosticsPanel {
  private root: HTMLElement;

  constructor(root: HTMLElement) {
    this.root = root;
  }

  render(report: DiagnosticReport): void {
    const tagClass = (s: DiagnosticReport['checks'][number]['status']) =>
      s === 'ok' ? 'tag-ok' : s === 'warn' ? 'tag-warn' : s === 'bad' ? 'tag-bad' : '';

    const rows = report.checks
      .map(
        (c) =>
          `<div class="drow"><span class="dk">${c.label}</span><span class="dv ${tagClass(
            c.status,
          )}">${c.detail}</span></div>`,
      )
      .join('');

    this.root.innerHTML =
      `<div class="panel__title">Diagnóstico do dispositivo</div>` +
      rows +
      `<div class="drow" style="margin-top:6px;border:0"><span class="dk">Resumo</span>` +
      `<span class="dv">${report.summary}</span></div>` +
      `<div class="drow" style="border:0"><span class="dk">Passou</span>` +
      `<span class="dv ${report.failed === 0 ? 'tag-ok' : 'tag-warn'}">${report.passed}/${report.checks.length}</span></div>`;
  }
}
