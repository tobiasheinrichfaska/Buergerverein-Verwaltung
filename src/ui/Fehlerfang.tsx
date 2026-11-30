import { Component, type ReactNode } from 'react';

interface Zustand {
  readonly fehler: string | undefined;
}

/**
 * Catches an error while a page is drawn, so one bad value (say a proposal from a file) cannot take
 * the whole app down: the page says so and offers to try again; the rest of the app keeps working.
 */
export class Fehlerfang extends Component<{ children: ReactNode }, Zustand> {
  override state: Zustand = { fehler: undefined };

  static getDerivedStateFromError(e: unknown): Zustand {
    return { fehler: e instanceof Error ? e.message : String(e) };
  }

  override render(): ReactNode {
    if (this.state.fehler === undefined) return this.props.children;
    return (
      <section role="alert" style={{ display: 'grid', gap: 8, padding: 10 }}>
        <strong>Diese Seite konnte nicht angezeigt werden.</strong>
        <span style={{ color: '#57606a' }}>{this.state.fehler}</span>
        <button
          type="button"
          style={{ width: 'fit-content', padding: '6px 12px', font: 'inherit' }}
          onClick={() => this.setState({ fehler: undefined })}
        >
          Erneut versuchen
        </button>
      </section>
    );
  }
}
