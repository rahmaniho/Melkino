import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { AlertTriangle, Check, Download, FolderArchive, HardDrive, RefreshCw, ShieldAlert, Upload } from 'lucide-react';
import { LOCAL_CUSTOMER_KEY, LOCAL_FOLLOW_UP_KEY, LOCAL_PROPERTY_KEY, LOCAL_USER_ID, readLocalCustomers, readLocalFollowUps, readLocalProperties } from '../domain/local-workspace';
import { LOCAL_FINANCE_KEY, LOCAL_TRANSACTIONS_KEY, MAX_BACKUP_BYTES, createLocalWorkspaceBackup, parseLocalWorkspaceBackup } from '../domain/local-backup';
import { listLocalDocuments, replaceLocalDocuments } from '../lib/local-documents';

const number = (value: number) => new Intl.NumberFormat('fa-IR').format(value);
const backupStorageKeys = (userId: string) => [LOCAL_PROPERTY_KEY, LOCAL_CUSTOMER_KEY, LOCAL_FOLLOW_UP_KEY, LOCAL_TRANSACTIONS_KEY(userId), LOCAL_FINANCE_KEY(userId)];

export function WorkspaceSettingsPage({ userId, onRestored }: { userId: string; onRestored: () => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [counts, setCounts] = useState({ properties: 0, customers: 0, followUps: 0, deals: 0, commissions: 0, documents: 0, documentBytes: 0 });

  const refreshCounts = async () => {
    try {
      const documents = await listLocalDocuments(userId);
      setCounts({
        properties: readLocalProperties(window.localStorage).length,
        customers: readLocalCustomers(window.localStorage).length,
        followUps: readLocalFollowUps(window.localStorage).length,
        deals: JSON.parse(window.localStorage.getItem(LOCAL_TRANSACTIONS_KEY(userId)) || '[]').length,
        commissions: JSON.parse(window.localStorage.getItem(LOCAL_FINANCE_KEY(userId)) || '[]').length,
        documents: documents.length,
        documentBytes: documents.reduce((sum, item) => sum + item.size, 0),
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'خواندن وضعیت فضای محلی ناموفق بود.');
    }
  };
  useEffect(() => { void refreshCounts(); }, [userId]);

  const exportBackup = async () => {
    setBusy(true); setError(''); setNotice('');
    try {
      const documents = await listLocalDocuments(userId);
      const backup = await createLocalWorkspaceBackup(window.localStorage, documents, userId);
      const json = JSON.stringify(backup);
      const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `melkino-backup-${new Date().toISOString().slice(0, 10)}.json`;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      setNotice(`پشتیبان ${number(backup.data.properties.length)} فایل، ${number(backup.data.customers.length)} مشتری و ${number(backup.data.documents.length)} سند آماده شد.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'ساخت فایل پشتیبان ناموفق بود.');
    } finally { setBusy(false); await refreshCounts(); }
  };

  const importBackup = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBusy(true); setError(''); setNotice('');
    try {
      if (file.size > 120 * 1024 * 1024) throw new Error('حجم فایل پشتیبان نباید بیشتر از ۱۲۰ مگابایت باشد.');
      const parsed: unknown = JSON.parse(await file.text());
      const restored = parseLocalWorkspaceBackup(parsed, userId);
      const accepted = window.confirm(
        `بازیابی این نسخه اطلاعات فعلی این مرورگر را جایگزین می‌کند.\n\n` +
        `${number(restored.properties.length)} فایل · ${number(restored.customers.length)} مشتری · ` +
        `${number(restored.followUps.length)} پیگیری · ${number(restored.transactions.length)} معامله · ` +
        `${number(restored.commissions.length)} کمیسیون · ${number(restored.documents.length)} سند\n\n` +
        'فقط وقتی ادامه دهید که فایل پشتیبان را می‌شناسید. این کار را نمی‌توان خودکار برگرداند.'
      );
      if (!accepted) return;

      const keys = backupStorageKeys(userId);
      const oldValues = new Map(keys.map((key) => [key, window.localStorage.getItem(key)]));
      const replacements = new Map<string, string>([
        [LOCAL_PROPERTY_KEY, JSON.stringify(restored.properties)],
        [LOCAL_CUSTOMER_KEY, JSON.stringify(restored.customers)],
        [LOCAL_FOLLOW_UP_KEY, JSON.stringify(restored.followUps)],
        [LOCAL_TRANSACTIONS_KEY(userId), JSON.stringify(restored.transactions)],
        [LOCAL_FINANCE_KEY(userId), JSON.stringify(restored.commissions)],
      ]);
      try {
        for (const [key, value] of replacements) window.localStorage.setItem(key, value);
        await replaceLocalDocuments(userId, restored.documents);
      } catch (cause) {
        for (const [key, value] of oldValues) {
          if (value === null) window.localStorage.removeItem(key);
          else window.localStorage.setItem(key, value);
        }
        throw cause;
      }
      onRestored();
      setNotice('بازیابی کامل شد. داده‌های فایل پشتیبان در فضای محلی این مرورگر جایگزین شدند.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'بازیابی فایل پشتیبان ناموفق بود.');
    } finally { setBusy(false); await refreshCounts(); }
  };

  const fileSize = (bytes: number) => bytes < 1024 * 1024
    ? `${number(Math.round(bytes / 1024))} کیلوبایت`
    : `${new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 1 }).format(bytes / (1024 * 1024))} مگابایت`;

  return <>
    <div className="module-title-row"><div><div className="eyebrow"><span className="live-dot"/> مدیریت فضای کاری</div><h1>تنظیمات و پشتیبان‌گیری</h1><p>وضعیت داده‌های محلی را ببینید، یا نسخه‌ای برای انتقال دستی به دستگاه دیگر بسازید.</p></div></div>
    <div className="local-storage-warning" role="note"><ShieldAlert size={18}/><div><b>این پشتیبان رمزنگاری نمی‌شود</b><span>فایل خروجی می‌تواند شامل اطلاعات تماس، مبالغ و محتوای کامل اسناد باشد. آن را در محل امن نگه دارید، برای دیگران نفرستید و روی فضای عمومی بارگذاری نکنید. بازیابی، اطلاعات فعلی مرورگر را جایگزین می‌کند.</span></div></div>
    <section className="workspace-settings-grid">
      <article className="panel workspace-backup-card glass-surface"><span className="workspace-settings-icon"><FolderArchive size={22}/></span><div><h2>پشتیبان کامل فضای کاری</h2><p>یک فایل JSON از فایل‌های ملک، مشتریان، پیگیری‌ها، معاملات، کمیسیون‌ها و محتوای اسناد می‌سازد. برای انتقال دستی، آن را در دستگاه دیگر بازیابی کنید.</p></div><div className="workspace-actions"><button className="btn-primary" type="button" onClick={()=>void exportBackup()} disabled={busy}><Download size={16}/>{busy?'در حال آماده‌سازی…':'دریافت پشتیبان'}</button><button className="btn-secondary" type="button" onClick={()=>inputRef.current?.click()} disabled={busy}><Upload size={16}/>بازیابی از فایل</button><input ref={inputRef} type="file" accept="application/json,.json" hidden onChange={event=>void importBackup(event)}/></div></article>
      <article className="panel workspace-storage-card glass-surface"><div className="workspace-storage-head"><span className="workspace-settings-icon"><HardDrive size={22}/></span><div><h2>آنچه در این مرورگر است</h2><p>این شمارنده‌ها فقط فضای کاری فعلی را می‌خوانند.</p></div><button className="icon-button" type="button" title="بازخوانی شمارنده‌ها" aria-label="بازخوانی شمارنده‌ها" onClick={()=>void refreshCounts()}><RefreshCw size={16}/></button></div><div className="workspace-count-grid"><div><b>{number(counts.properties)}</b><span>فایل ملک</span></div><div><b>{number(counts.customers)}</b><span>مشتری</span></div><div><b>{number(counts.followUps)}</b><span>پیگیری</span></div><div><b>{number(counts.deals)}</b><span>معامله</span></div><div><b>{number(counts.commissions)}</b><span>کمیسیون</span></div><div><b>{number(counts.documents)}</b><span>سند · {fileSize(counts.documentBytes)}</span></div></div></article>
    </section>
    {notice&&<div className="workspace-result workspace-success" role="status"><Check size={17}/>{notice}</div>}
    {error&&<div className="backend-error" role="alert">{error}</div>}
    <section className="panel workspace-usage-note glass-surface"><h2>نکته‌های استفاده</h2><ul><li>پشتیبان‌گیری خودکار یا ابری وجود ندارد؛ خودتان مرتب فایل پشتیبان بگیرید.</li><li>برای انتقال به مرورگر دیگر، در مرورگر مقصد «بازیابی از فایل» را انتخاب کنید.</li><li>فضای مرورگر و فایل پشتیبان رمزنگاری ویژه یا کنترل دسترسی ندارند؛ اطلاعات بسیار حساس را نگه ندارید.</li><li>بازیابی جایگزین کامل است، ادغام نمی‌کند و قابل برگشت خودکار نیست.</li></ul></section>
  </>;
}
