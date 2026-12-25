import React, { useState } from 'react';

import { useFeedback } from '@/components/feedback';
import { Btn, Card, Row, Sheet, Toggle, Txt } from '@/components/ui';
import type { ExportBundle } from '@/data/export';
import { parseBackup, previewRestore, restoreBackup, type RestoreSummary } from '@/data/restore';
import { localDateOf } from '@/domain/time';
import { formatDate, t, type StringKey } from '@/i18n';
import { useApp } from '@/state/app';
import { pickBackupText } from '@/state/export-share';
import { errorText } from '@/state/hooks';
import { notificationPermission, requestNotificationPermission } from '@/state/reminders';

/** Listed by name in the preview; the rest is counted together. */
const SHOWN = ['sessions', 'programs', 'food_logs', 'foods', 'recipes', 'water_logs', 'sleep_logs', 'measurements', 'checkins', 'reminders'] as const;

/** Choose a file, see exactly what it would add, then restore. */
export function RestoreBackup({ firstRun, onDone }: { firstRun?: boolean; onDone?: () => Promise<void> | void }) {
  const app = useApp();
  const { toast } = useFeedback();
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<{ bundle: ExportBundle; summary: RestoreSummary } | null>(null);
  const [settings, setSettings] = useState(!!firstRun);

  const guard = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      toast({ message: errorText(e), tone: 'error' });
    } finally {
      setBusy(false);
    }
  };
  const pick = () => guard(async () => {
    const text = await pickBackupText();
    if (text == null) return;
    const bundle = parseBackup(text);
    setFound({ bundle, summary: await previewRestore(app.store, bundle, app.today) });
  });
  const restore = () => guard(async () => {
    if (!found) return;
    const done = await restoreBackup(app.store, found.bundle, { today: app.today, settings });
    setFound(null);
    toast({ message: t('restore.done', { count: done.total }) });
    // Reminders came along, so this is the moment they need the permission.
    if (done.added.reminders && (await notificationPermission()) === 'undetermined') await requestNotificationPermission();
    await onDone?.();
  });

  const s = found?.summary;
  const other = s ? s.total - SHOWN.reduce((a, k) => a + (s.added[k] ?? 0), 0) : 0;
  const exported = s ? new Date(s.exportedAt).getTime() : NaN;
  return (
    <>
      <Btn testID="restore-pick" variant={firstRun ? 'ghost' : 'primary'} icon="cloud-upload-outline" title={t(firstRun ? 'restore.firstRun' : 'restore.pick')} loading={busy && !found} onPress={() => void pick()} />
      <Sheet visible={!!found} onClose={() => { if (!busy) setFound(null); }} title={t('restore.pick')} testID="restore-sheet">
        {s ? (
          <>
            {Number.isFinite(exported) ? <Txt tone="textMuted">{t('restore.from', { date: formatDate(localDateOf(exported, app.tz), { day: 'numeric', month: 'long', year: 'numeric' }) })}</Txt> : null}
            {s.total > 0 ? (
              <Card testID="restore-adds">
                <Txt variant="overline" tone="textMuted">{t('restore.adds')}</Txt>
                {SHOWN.filter((k) => s.added[k]).map((k) => <Count key={k} label={t(`export.table.${k}` as StringKey)} n={s.added[k] ?? 0} />)}
                {other > 0 ? <Count label={t('restore.other')} n={other} /> : null}
              </Card>
            ) : <Txt testID="restore-nothing">{t('restore.nothing')}</Txt>}
            {s.kept > 0 && s.total > 0 ? <Txt variant="caption" tone="textMuted">{t('restore.kept', { count: s.kept })}</Txt> : null}
            <Toggle testID="restore-settings" label={t('restore.settings')} hint={t('restore.settings.hint')} value={settings} onChange={setSettings} />
            <Btn testID="restore-confirm" title={t('restore.cta')} loading={busy} disabled={s.total === 0 && !settings} onPress={() => void restore()} />
          </>
        ) : null}
      </Sheet>
    </>
  );
}

function Count({ label, n }: { label: string; n: number }) {
  return (
    <Row>
      <Txt style={{ flex: 1 }}>{label}</Txt>
      <Txt variant="num">{n}</Txt>
    </Row>
  );
}
