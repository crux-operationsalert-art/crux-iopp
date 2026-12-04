import { useEffect, useState } from 'react';

/** D-160: a newer version of the app is published — one tap to update (the phone app keeps what it loaded until then). */
export async function updateNow() {
  try { const reg = await navigator.serviceWorker?.getRegistration(); await reg?.update(); } catch { /* reload anyway */ }
  location.reload();
}
export function UpdateBar() {
  const [ready, setReady] = useState(() => !!(window as any).__cruxUpdate);
  const [busy, setBusy] = useState(false);
  useEffect(() => { const on = () => setReady(true); window.addEventListener('crux-update', on); return () => window.removeEventListener('crux-update', on); }, []);
  if (!ready) return null;
  return (
    <div className="banner info row update-bar" role="status">
      <span><b>A new version of CRUX is ready.</b> Finish what you are typing, then tap Update to get the latest screens.</span><span className="spacer" />
      <button className="btn sm primary" disabled={busy} onClick={() => { setBusy(true); updateNow(); }}>{busy ? 'Updating…' : 'Update now'}</button>
    </div>
  );
}
