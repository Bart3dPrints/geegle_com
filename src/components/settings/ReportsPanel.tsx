// Server reporting and the scoped management console.
//
// Reports never change routing or replace a server. The manager console is only
// rendered after the database confirms the grant; every action is re-checked and
// audited server-side. Ordinary interfaces never use the words Admin/Moderator.

import { useCallback, useEffect, useState } from 'react';
import { Loader2, ShieldCheck } from 'lucide-react';
import { PROXY_SERVICES } from '../../data/proxies';
import {
  amManager,
  clearRestriction,
  deleteAccountAsManager,
  loadManagerReports,
  loadMyServerReports,
  reportServer,
  resolveServerReport,
  restrictAccount,
  searchManagedAccounts,
  type ManagedAccount,
  type ManagerReports,
  type ServerReport,
} from '../../lib/safety';

function useManager(): boolean {
  const [manager, setManager] = useState(false);
  useEffect(() => {
    void amManager().then(setManager);
  }, []);
  return manager;
}

export function ReportsPanel({ userId }: { userId: string | null }) {
  const manager = useManager();
  if (!userId) {
    return <p className="text-sm text-[var(--geegle-muted)]">Sign in to report a server.</p>;
  }
  return (
    <div className="space-y-6" data-tutorial="server-reports">
      <ServerReportForm />
      <MyReports />
      {manager && <ManagerConsole />}
    </div>
  );
}

function ServerReportForm() {
  const [serviceId, setServiceId] = useState(PROXY_SERVICES[0]?.id ?? '');
  const [server, setServer] = useState(0);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const submit = async () => {
    if (busy || reason.trim().length < 3) return;
    setBusy(true);
    setError(null);
    const result = await reportServer(serviceId, server, reason);
    if (result.ok) {
      setNotice('Report sent. Thank you.');
      setReason('');
    } else {
      setError(result.error ?? 'That report could not be sent.');
    }
    setBusy(false);
  };

  return (
    <section aria-labelledby="report-server" data-server-report>
      <h3 id="report-server" className="mb-1 text-sm font-medium">Report a server</h3>
      <p className="mb-2 text-xs text-[var(--geegle-muted)]">
        Reports are reviewed by the site owner. They never change routing automatically.
      </p>
      <label className="label" htmlFor="report-service">Service</label>
      <select
        id="report-service"
        className="input mb-2"
        value={serviceId}
        onChange={(event) => setServiceId(event.target.value)}
      >
        {PROXY_SERVICES.map((service) => (
          <option key={service.id} value={service.id}>{service.name}</option>
        ))}
      </select>
      <label className="label" htmlFor="report-server-index">Server number</label>
      <input
        id="report-server-index"
        className="input mb-2"
        type="number"
        min={0}
        value={server}
        onChange={(event) => setServer(Math.max(0, Number(event.target.value) || 0))}
      />
      <label className="label" htmlFor="report-reason">What went wrong?</label>
      <textarea
        id="report-reason"
        className="input mb-2"
        rows={3}
        maxLength={500}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
      <button
        className="btn-primary w-full"
        disabled={busy || reason.trim().length < 3}
        onClick={() => void submit()}
        data-send-report
      >
        {busy ? <Loader2 size={15} className="animate-spin" /> : 'Send report'}
      </button>
      {notice && <p className="mt-2 text-xs text-emerald-700 dark:text-emerald-400" role="status">{notice}</p>}
      {error && <p className="mt-2 text-xs text-red-600 dark:text-red-400" role="alert">{error}</p>}
    </section>
  );
}

function MyReports() {
  const [reports, setReports] = useState<ServerReport[]>([]);
  useEffect(() => {
    void loadMyServerReports().then(setReports);
  }, []);
  if (reports.length === 0) return null;
  return (
    <section aria-labelledby="my-reports">
      <h3 id="my-reports" className="mb-1 text-sm font-medium">Your reports</h3>
      <ul className="space-y-1 text-xs">
        {reports.map((report) => (
          <li key={report.id} className="flex justify-between gap-2 rounded border border-neutral-200 px-2 py-1 dark:border-[var(--geegle-border)]">
            <span className="truncate">{report.serviceId} · server {report.server}</span>
            <span className="shrink-0 uppercase tracking-wide text-[var(--geegle-muted)]">{report.status}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ManagerConsole() {
  const [reports, setReports] = useState<ManagerReports | null>(null);
  const [query, setQuery] = useState('');
  const [accounts, setAccounts] = useState<ManagedAccount[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [minutes, setMinutes] = useState(60);
  const [reason, setReason] = useState('');

  const refresh = useCallback(async () => {
    const result = await loadManagerReports();
    if (result.ok && result.data) setReports(result.data);
    else setError(result.error ?? null);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const search = async () => {
    setAccounts(await searchManagedAccounts(query));
  };

  const act = async (tag: string, action: () => Promise<{ ok: boolean; error?: string }>) => {
    setBusy(tag);
    setError(null);
    const result = await action();
    if (result.ok) setNotice('Done.');
    else setError(result.error ?? 'That action did not complete.');
    setBusy(null);
    await search();
    await refresh();
  };

  return (
    <section aria-labelledby="management" className="space-y-4" data-management>
      <h3 id="management" className="flex items-center gap-2 text-sm font-medium">
        <ShieldCheck size={15} /> Account safety
      </h3>
      <p className="text-xs text-[var(--geegle-muted)]">
        Authorized accounts only. Every action is recorded in the audit trail.
      </p>

      <div>
        <label className="label" htmlFor="manager-search">Find an account</label>
        <div className="flex gap-2">
          <input
            id="manager-search"
            className="input flex-1"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void search();
            }}
            placeholder="Username or display name"
          />
          <button className="btn-secondary" onClick={() => void search()}>Search</button>
        </div>
        <div className="mt-2 space-y-1.5" data-managed-accounts>
          {accounts.map((account) => (
            <div key={account.userId} className="rounded border border-neutral-200 p-2 text-xs dark:border-[var(--geegle-border)]">
              <p className="font-medium">
                {account.alias ?? account.username}{' '}
                <span className="text-[var(--geegle-muted)]">@{account.username}</span>
              </p>
              {account.restriction && (
                <p className="text-[var(--geegle-muted)]">
                  {account.restriction} restriction
                  {account.restrictedUntil ? ` until ${new Date(account.restrictedUntil).toLocaleString()}` : ' (indefinite)'}
                </p>
              )}
              <div className="mt-1.5 flex flex-wrap items-end gap-1.5">
                <label className="text-[10px]">
                  Minutes
                  <input
                    type="number"
                    min={0}
                    className="input ml-1 w-20 px-1 py-0.5 text-xs"
                    value={minutes}
                    onChange={(event) => setMinutes(Math.max(0, Number(event.target.value) || 0))}
                  />
                </label>
                <input
                  className="input min-w-0 flex-1 px-1 py-0.5 text-xs"
                  placeholder="Reason"
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                />
                <button
                  className="btn-secondary px-2 py-0.5 text-[11px]"
                  disabled={Boolean(busy) || reason.trim().length < 3}
                  onClick={() =>
                    void act(account.userId, () =>
                      restrictAccount(account.userId, 'social', minutes, reason),
                    )
                  }
                >
                  Pause social
                </button>
                <button
                  className="btn-secondary px-2 py-0.5 text-[11px]"
                  disabled={Boolean(busy) || reason.trim().length < 3}
                  onClick={() =>
                    void act(account.userId, () =>
                      restrictAccount(account.userId, 'full', minutes, reason),
                    )
                  }
                >
                  Hold account
                </button>
                {account.restriction && (
                  <button
                    className="btn-secondary px-2 py-0.5 text-[11px]"
                    disabled={Boolean(busy)}
                    onClick={() => void act(account.userId, () => clearRestriction(account.userId))}
                  >
                    Restore
                  </button>
                )}
                <button
                  className="text-[11px] text-red-600 underline underline-offset-2"
                  disabled={Boolean(busy)}
                  onClick={() => {
                    const confirm = window.prompt(
                      `Type @${account.username} to delete this account permanently.`,
                    );
                    if (confirm === null) return;
                    void act(account.userId, () =>
                      deleteAccountAsManager(account.userId, confirm),
                    );
                  }}
                >
                  Delete account
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div>
        <p className="mb-1 text-xs font-medium">Open server reports</p>
        <ul className="space-y-1 text-xs" data-server-report-queue>
          {(reports?.servers ?? []).length === 0 ? (
            <li className="text-[var(--geegle-muted)]">Nothing open.</li>
          ) : (
            (reports?.servers ?? []).map((report) => (
              <li key={report.id} className="rounded border border-neutral-200 p-2 dark:border-[var(--geegle-border)]">
                <p>{report.serviceId} · server {report.server} · {report.reporter}</p>
                <p className="text-[var(--geegle-muted)]">{report.reason}</p>
                <div className="mt-1 flex gap-1">
                  <button
                    className="btn-secondary px-2 py-0.5 text-[11px]"
                    onClick={() => void act(report.id, () => resolveServerReport(report.id, 'resolved'))}
                  >
                    Resolve
                  </button>
                  <button
                    className="btn-secondary px-2 py-0.5 text-[11px]"
                    onClick={() => void act(report.id, () => resolveServerReport(report.id, 'dismissed'))}
                  >
                    Dismiss
                  </button>
                </div>
              </li>
            ))
          )}
        </ul>
      </div>

      <div>
        <p className="mb-1 text-xs font-medium">Account reports</p>
        <ul className="space-y-1 text-xs">
          {(reports?.users ?? []).length === 0 ? (
            <li className="text-[var(--geegle-muted)]">Nothing reported.</li>
          ) : (
            (reports?.users ?? []).map((report) => (
              <li key={report.id}>{report.reportedName}: {report.reason}</li>
            ))
          )}
        </ul>
      </div>

      {notice && <p className="text-xs text-emerald-700 dark:text-emerald-400" role="status">{notice}</p>}
      {error && <p className="text-xs text-red-600 dark:text-red-400" role="alert">{error}</p>}
    </section>
  );
}
