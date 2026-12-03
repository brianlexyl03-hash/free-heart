export function downloadPercent(task) {
  if (task?.status === 'done') return 100;
  const total = Number(task?.total);
  const received = Number(task?.received) || 0;
  if (!Number.isFinite(total) || total <= 0) return null;
  return Math.min(99, Math.max(0, Math.floor((received / total) * 100)));
}

export function knownDownloadTotal({ status, contentRange = '', contentLength = '' } = {}) {
  if (Number(status) === 206) {
    const total = Number(String(contentRange).split('/')[1]);
    return Number.isFinite(total) && total > 0 ? total : 0;
  }
  const length = Number(contentLength);
  return Number.isFinite(length) && length > 0 ? length : 0;
}

export function downloadPercentLabel(task) {
  if (task?.status === 'done') return '✓';
  if (task?.status === 'queued') return '—';
  if (task?.status === 'resolving') return '…';
  if (task?.status === 'error') return '!';
  const percent = downloadPercent(task);
  return percent === null ? '—' : `${percent}%`;
}

export function aggregateDownloadProgress(tasks) {
  const active = (tasks || []).filter((task) => task?.status === 'downloading');
  const received = active.reduce((sum, task) => sum + Math.max(0, Number(task.received) || 0), 0);
  const unknownCount = active.filter((task) => !Number.isFinite(Number(task.total)) || Number(task.total) <= 0).length;
  if (!active.length || unknownCount) return { percent: null, received, total: null, unknownCount };
  const total = active.reduce((sum, task) => sum + Number(task.total), 0);
  const percent = total > 0 ? Math.min(99, Math.floor((received / total) * 100)) : null;
  return { percent, received, total, unknownCount: 0 };
}

export function groupDownloadPercent(tasks) {
  const list = tasks || [];
  if (!list.length) return null;
  if (list.some((task) => task?.status === 'downloading' && downloadPercent(task) === null)) return null;
  return Math.round(list.reduce((sum, task) => sum + (task?.status === 'done' ? 100 : downloadPercent(task) ?? 0), 0) / list.length);
}
