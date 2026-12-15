import { Component, type ReactNode } from 'react';

/**
 * Catches rendering errors so students never see a blank page.
 * Special case: after a new version is deployed, an open page may try to load a file
 * from the previous version that no longer exists ("chunk load error"). We reload once,
 * which fetches the new version transparently.
 */
const isChunkError = (e: unknown) => /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|ChunkLoadError|Loading chunk/i.test(String((e as any)?.message ?? e));

export class ErrorBoundary extends Component<{ children: ReactNode }, { error: unknown }> {
  state = { error: null as unknown };
  static getDerivedStateFromError(error: unknown) { return { error }; }
  componentDidCatch(error: unknown) {
    if (isChunkError(error)) {
      const key = 'hr_reloaded_for_update';
      if (!sessionStorage.getItem(key)) { sessionStorage.setItem(key, '1'); window.location.reload(); }
    }
  }
  render() {
    if (!this.state.error) return this.props.children;
    const update = isChunkError(this.state.error);
    return (
      <div className="center" role="alert">
        <div className="card pad-lg stack" style={{ maxWidth: 520, textAlign: 'center', alignItems: 'center' }}>
          <h2>{update ? 'HomeRow has been updated' : 'Something went wrong'}</h2>
          <p className="muted">{update ? 'A newer version is available. Reload the page to continue. Your progress is saved.' : 'Please reload the page. Your saved progress is safe.'}</p>
          <button className="btn primary" onClick={() => { sessionStorage.removeItem('hr_reloaded_for_update'); window.location.reload(); }}>Reload</button>
        </div>
      </div>
    );
  }
}
