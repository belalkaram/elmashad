import React, { useEffect, useMemo, useState } from 'react';
import { Activity, ShieldCheck } from 'lucide-react';
import { api, AuditLogEntry } from '../../services/api';

const AuditLogs: React.FC = () => {
  const [query, setQuery] = useState('');
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const load = () => {
      api.auditLogs.list(200)
        .then(data => { if (active) setLogs(data); })
        .catch(() => {})
        .finally(() => { if (active) setLoading(false); });
    };
    load();
    const interval = window.setInterval(load, 10000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, []);

  const filteredLogs = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter(log =>
      (log.username || '').toLowerCase().includes(q) ||
      log.action.toLowerCase().includes(q) ||
      (log.entityType || '').toLowerCase().includes(q) ||
      (log.entityId || '').toLowerCase().includes(q)
    );
  }, [logs, query]);

  return (
    <div className="space-y-6 font-cairo">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-black text-textPrimary">سجل المراقبة</h2>
          <p className="text-secondary text-xs font-bold mt-1">تتبع عمليات الدخول، البيع، الإلغاء، المخزون، والتعديلات الحساسة</p>
        </div>
        <input
          className="px-4 py-2.5 bg-surface border border-cardAccent rounded-xl text-sm font-bold text-textPrimary outline-none"
          placeholder="بحث بالمستخدم أو العملية..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      <div className="bg-surface border border-cardAccent rounded-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-cardAccent flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Activity size={16} className="text-primary" />
            <h3 className="font-black text-textPrimary">السجل الرسمي ({filteredLogs.length})</h3>
          </div>
          <span className="text-xs text-secondary font-bold flex items-center gap-1"><ShieldCheck size={14} className="text-accentGreen" /> من قاعدة البيانات</span>
        </div>
        <div className="max-h-[540px] overflow-y-auto">
          {loading ? (
            <p className="p-6 text-secondary text-sm font-bold">جاري التحميل...</p>
          ) : filteredLogs.length === 0 ? (
            <p className="p-6 text-secondary text-sm font-bold">لا توجد سجلات مطابقة</p>
          ) : (
            filteredLogs.map(log => (
              <div key={log.id} className="px-4 py-3 border-b border-cardAccent/50 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-black text-textPrimary text-sm">
                    {log.action}
                    {log.entityType ? <span className="text-xs text-secondary font-bold mr-2">({log.entityType}{log.entityId ? ` #${log.entityId.slice(0, 12)}` : ''})</span> : null}
                  </p>
                  <p className="text-secondary text-[11px] font-bold">
                    المستخدم: {log.username || 'system'} ({log.role || '-'})
                    {log.details && Object.keys(log.details).length > 0 ? ` • ${JSON.stringify(log.details)}` : ''}
                  </p>
                </div>
                <p className="text-[11px] text-secondary font-bold">{new Date(log.createdAt).toLocaleString('ar-EG')}</p>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

export default AuditLogs;
