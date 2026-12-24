export type Outcome = { status: string; runStartedAt?: string; recordedAt?: string; message?: string; error?: string | null };
export function countOutcomes(rows: Outcome[]) {
  const count = (status: string) => rows.filter(row => row.status === status).length;
  return {
    success: count('SUCCESS'), alreadyLiked: count('ALREADY_LIKED'), skipped: count('SKIPPED'),
    failed: count('FAILED') + count('ERROR') + count('NO_BUTTON'), unverified: count('UNVERIFIED'),
  };
}

export function splitRuns<T extends Outcome>(rows: T[], start?: string) {
  const current = rows.filter(row => !!start && row.runStartedAt === start);
  const previous = rows.filter(row => !start || row.runStartedAt !== start);
  return { current, previous, counts: countOutcomes(current), old: countOutcomes(previous) };
}

export function outcomeLabel(row: Outcome) {
  switch (row.status) {
    case 'SUCCESS': return 'Thành công';
    case 'ALREADY_LIKED': return 'Đã thích trước';
    case 'SKIPPED': return 'Bỏ qua';
    case 'UNVERIFIED': return 'Chưa xác minh';
    case 'ERROR': case 'FAILED': case 'NO_BUTTON': return 'Lỗi';
    default: return row.status || 'Chưa rõ';
  }
}
