/** Readiness check: physical keyboard requirement and US QWERTY layout detection. */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { US_QWERTY, expectedCharForCode } from '@homerow/core';
import { Icon } from '../../components/Icon';
import { isMac } from '../../components/Keyboard';

const TEST = 'qwerty asdf zxcv';

export default function Ready() {
  const [typed, setTyped] = useState('');
  const [mismatch, setMismatch] = useState<{ code: string; key: string; expected: string }[]>([]);
  const done = typed.length >= TEST.length;
  const ok = done && mismatch.length === 0 && typed === TEST;
  return (
    <div className="stack lg" style={{ maxWidth: 860 }}>
      <div><h1>Keyboard check</h1><p className="muted">Do this once on each device you use for practice.</p></div>
      <div className="grid g2">
        <div className="card stack">
          <h3 className="row"><Icon name="keyboard" />You need a physical keyboard</h3>
          <p className="muted">Touchscreen-only keyboards are not suitable for touch-typing practice. Use a laptop keyboard or an external USB or Bluetooth keyboard (also on iPad, Android tablets and Chromebooks). The on-screen keyboard in the app is a guide only: you cannot click it.</p>
          <p className="subtle">Browsers cannot reliably tell whether a physical keyboard is connected, so please check this yourself.</p>
        </div>
        <div className="card stack">
          <h3 className="row"><Icon name="settings" />Select the US English layout</h3>
          <ul className="muted" style={{ margin: 0, paddingLeft: 18, fontSize: '.92rem' }}>
            <li><b>Windows:</b> Settings → Time &amp; language → Language &amp; region → add "English (United States)" with the US keyboard. Switch with Win + Space.</li>
            <li><b>macOS:</b> System Settings → Keyboard → Input Sources → add "U.S.". Switch from the menu bar.</li>
            <li><b>ChromeOS:</b> Settings → Device → Keyboard and inputs → Inputs → add "English (US)". Switch with Ctrl + Space.</li>
            <li><b>iPad / iPhone:</b> Settings → General → Keyboard → Hardware Keyboard → choose "U.S.".</li>
            <li><b>Android:</b> Settings → System → Languages &amp; input → Physical keyboard → choose "English (US)".</li>
          </ul>
        </div>
      </div>
      <div className="card stack">
        <h3>Type this exactly: <span className="mono" style={{ background: 'var(--surface-2)', padding: '2px 8px', borderRadius: 6 }}>{TEST}</span></h3>
        <input aria-label="Keyboard test input" className="mono" style={{ fontSize: '1.3rem' }} value={typed} autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
          onChange={(e) => setTyped(e.target.value.slice(0, TEST.length))}
          onKeyDown={(e) => {
            const exp = expectedCharForCode(US_QWERTY, e.code, e.shiftKey);
            if (e.key.length === 1 && exp && exp !== e.key && /[a-z]/i.test(exp)) setMismatch((m) => [...m, { code: e.code, key: e.key, expected: exp }].slice(-5));
          }} />
        <div className="row"><button className="btn sm" onClick={() => { setTyped(''); setMismatch([]); }}>Start again</button><span className="subtle">{isMac ? 'Mac detected: Shift, option and ⌘ labels are shown for your keyboard.' : ''}</span></div>
        {mismatch.length > 0 && (
          <div className="notice warn" role="alert"><Icon name="alert" /><div>Your keyboard produced <b>{mismatch[0].key}</b> where a US keyboard produces <b>{mismatch[0].expected}</b>. Your layout is probably not US English (for example AZERTY, QWERTZ or Arabic). Please switch to US English using the steps above, then try again.</div></div>
        )}
        {ok && <div className="notice ok" role="status"><Icon name="check" /><div>Your keyboard looks ready. <Link to="/learn">Go to your lessons</Link></div></div>}
        {done && !ok && mismatch.length === 0 && <div className="notice warn"><Icon name="info" /><div>The text doesn't match exactly. Check for typing mistakes or autocorrect and try again.</div></div>}
      </div>
    </div>
  );
}
