import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { entersFigures, Me, TRAINING } from '../lib/api';
import { Icon } from './Icon';

/** D-160: a one-time note about the new My day features, shown once per person on each device until the end of December. */
const KEY = 'crux-whatsnew-d159';
let shownThisSession = false;
const seen = (id: string) => { try { return localStorage.getItem(`${KEY}:${id}`) === '1'; } catch { return shownThisSession; } };
const markSeen = (id: string) => { shownThisSession = true; try { localStorage.setItem(`${KEY}:${id}`, '1'); } catch { /* private mode: once per session */ } };

export function WhatsNew({ me }: { me: Me }) {
  const nav = useNavigate();
  const relevant = !TRAINING && (entersFigures(me) || me.manages_operations) && me.today <= '2026-12-31';
  const [open, setOpen] = useState(() => relevant && !seen(me.person_id));
  if (!open) return null;
  const close = (go?: boolean) => { markSeen(me.person_id); setOpen(false); if (go) nav('/productivity'); };
  return (
    <div className="modal-back" onClick={() => close()}>
      <div className="modal stack whatsnew" role="dialog" aria-modal="true" aria-labelledby="wn-h" onClick={(e) => e.stopPropagation()}>
        <div className="row"><h2 id="wn-h" style={{ margin: 0 }}>New in My day</h2><span className="spacer" /><button className="btn sm ghost" aria-label="Close" onClick={() => close()}><Icon name="close" size={16} /></button></div>
        <ul className="wn-list">
          <li><Icon name="file" size={20} /><div><b>Fill from the portal file.</b> Download the Point MIS from the client portal and choose it in My day. Received, Entry, Closed, Cancelled and pending by age are worked out for you — check them, change anything, then send. The file stays on your phone. Collections and BOM MSME are still typed in.</div></li>
          <li><Icon name="check" size={20} /><div><b>You always know where you stand.</b> A “Saved” note after every save, and <b>Show what is left</b> lists exactly which boxes are still empty.</div></li>
          <li><Icon name="send" size={20} /><div><b>Your WhatsApp message, ready.</b> After you send, the message with all your numbers — pending by age, month to date and collections — opens with a Copy button.</div></li>
          <li><Icon name="history" size={20} /><div><b>1, 2 and 3 December are open again</b> until Monday 7 December, 10:00 AM, for anyone who could not send. Open those dates in My day, complete them and send.</div></li>
        </ul>
        <div className="row"><button className="btn primary" onClick={() => close(true)}>Open My day</button><button className="btn" onClick={() => close()}>Got it</button></div>
      </div>
    </div>
  );
}
