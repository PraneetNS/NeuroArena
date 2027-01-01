/** Opens an account and keeps one save online. Used on the title screen and in the rankings. */
import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { OnlineAccount, OnlineError, OnlineSaveInfo, createAccount, deleteAccount, leaveAccount, loadAccount, loadOnline, onAccountChange, onlineSave, openAccount, rename, saveOnline } from './onlineClient.js';
import { formatBytes } from '../landing/dataSafety.js';

let known: { raw: string; account: OnlineAccount | null } = { raw: 'unread', account: null };
/** The same object until the account changes, as React requires. */
const snapshot = (): OnlineAccount | null => {
  const account = loadAccount();
  const raw = JSON.stringify(account);
  if (raw !== known.raw) known = { raw, account };
  return known.account;
};
export const useAccount = (): OnlineAccount | null => useSyncExternalStore(onAccountChange, snapshot);

export const reasonOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));
const small = (kind: 'primary' | 'secondary' | 'danger'): string => `na-button na-button--${kind} na-button--sm`;

export interface AccountPanelProps {
  /** The online save replaced the one in this browser. */
  onLoaded: () => void;
}

export const AccountPanel: React.FC<AccountPanelProps> = ({ onLoaded }) => {
  const account = useAccount();
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [save, setSave] = useState<OnlineSaveInfo | null | undefined>(undefined);
  const [showCode, setShowCode] = useState(false);
  const [ask, setAsk] = useState<'load' | 'replace' | 'delete' | 'leave' | null>(null);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const token = account?.token;

  const look = (): Promise<void> => onlineSave().then(setSave, (err) => setStatus(reasonOf(err)));
  useEffect(() => {
    setSave(undefined);
    setAsk(null);
    if (token) void look();
  }, [token]);

  const run = async (what: () => Promise<string>): Promise<void> => {
    setBusy(true);
    setAsk(null);
    setStatus('One moment…');
    try {
      setStatus(await what());
    } catch (err) {
      setStatus(reasonOf(err));
      if (err instanceof OnlineError && err.status === 409) setAsk('replace');
    }
    setBusy(false);
  };
  const upload = (replace: boolean) => run(async () => {
    const leftOut = await saveOnline(replace);
    await look();
    return leftOut === 0 ? 'Saved online.' : `Saved online, without your ${leftOut === 1 ? 'oldest model, which does' : `${leftOut} oldest models, which do`} not fit. Download a save file to keep everything.`;
  });

  if (!account) {
    return (
      <div className="na-online">
        <p>An account keeps your save online and lets you enter the rankings. It needs only a name, which everyone can see. There is no email and no password: you get a recovery code instead.</p>
        <form className="na-online-row" onSubmit={(e) => { e.preventDefault(); void run(async () => { await createAccount(name); setShowCode(true); return 'Write the recovery code down. It is the only way back into this account from another computer.'; }); }}>
          <input className="na-lab-input" aria-label="Your name in the rankings" placeholder="Your name" value={name} maxLength={24} autoComplete="off" onChange={(e) => setName(e.target.value)} />
          <button className={small('primary')} disabled={busy || name.trim().length < 2}>Create account</button>
        </form>
        <form className="na-online-row" onSubmit={(e) => { e.preventDefault(); void run(async () => { const found = await openAccount(code); setCode(''); return found ? 'Welcome back. Load your online save to continue where you left off.' : 'Welcome back. Nothing is saved online yet.'; }); }}>
          <input className="na-lab-input" aria-label="Recovery code" placeholder="Recovery code" value={code} autoComplete="off" spellCheck={false} onChange={(e) => setCode(e.target.value)} />
          <button className={small('secondary')} disabled={busy || code.trim() === ''}>Open account</button>
        </form>
        <span role="status">{status}</span>
      </div>
    );
  }

  const newer = save && save.revision > account.revision;
  return (
    <div className="na-online">
      <p>
        Signed in as <b>{account.name}</b>.{' '}
        {save === null && 'Nothing is saved online yet.'}
        {save && `Online save from ${new Date(save.savedAt).toLocaleString()} (${formatBytes(save.bytes)})${newer ? ', made on another computer.' : '.'}`}
      </p>
      <div className="na-online-row">
        <button className={small('primary')} disabled={busy} onClick={() => void upload(false)}>Save online now</button>
        <button className={small('secondary')} disabled={busy || !save} onClick={() => setAsk('load')}>Load online save</button>
        <button className={small('secondary')} aria-expanded={showCode} onClick={() => setShowCode(!showCode)}>{showCode ? 'Hide recovery code' : 'Recovery code'}</button>
        <button className={small('secondary')} disabled={busy} onClick={() => setAsk('leave')}>Sign out</button>
        <button className={small('danger')} disabled={busy} onClick={() => setAsk('delete')}>Delete account</button>
      </div>
      {showCode && (
        <div className="na-online-code">
          <code data-testid="recovery-code">{account.token.match(/.{8}/g)!.join(' ')}</code>
          <span>Anyone with this code has your account. Save files do not contain it.</span>
          <form className="na-online-row" onSubmit={(e) => { e.preventDefault(); void run(async () => { await rename(name); setName(''); return 'Renamed.'; }); }}>
            <input className="na-lab-input" aria-label="New name" placeholder="New name" value={name} maxLength={24} autoComplete="off" onChange={(e) => setName(e.target.value)} />
            <button className={small('secondary')} disabled={busy || name.trim().length < 2}>Rename</button>
          </form>
        </div>
      )}
      <span role="status">{status}</span>
      {ask && (
        <div className="na-online-row" role="group" aria-label="Confirm">
          <span>
            {ask === 'load' && 'This replaces the pages and progress in this browser. Models here are kept.'}
            {ask === 'replace' && 'Replace the online save with this one, or load it first?'}
            {ask === 'leave' && 'Without the recovery code you cannot come back to this account. Have you written it down?'}
            {ask === 'delete' && 'This removes your name, your online save and your rankings for good. The save in this browser stays.'}
          </span>
          {ask === 'load' && <button className={small('primary')} onClick={() => void run(async () => { await loadOnline(); onLoaded(); return 'Loaded. Everything is up to date.'; })}>Load it</button>}
          {ask === 'replace' && <><button className={small('danger')} onClick={() => void upload(true)}>Replace it</button><button className={small('secondary')} onClick={() => setAsk('load')}>Load it instead</button></>}
          {ask === 'leave' && <button className={small('primary')} onClick={() => { leaveAccount(); setAsk(null); setShowCode(false); setStatus('Signed out. Your save in this browser stays.'); }}>Sign out</button>}
          {ask === 'delete' && <button className={small('danger')} onClick={() => void run(async () => { await deleteAccount(); return 'Your account and everything it kept online are deleted.'; })}>Delete for good</button>}
          <button className={small('secondary')} onClick={() => setAsk(null)}>Cancel</button>
        </div>
      )}
    </div>
  );
};
