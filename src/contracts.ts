export type CaseState = 'intake' | 'open' | 'review' | 'released';
export type JobState = 'queued' | 'leased' | 'done' | 'dead';
export interface CaseSummary {
  id: string;
  account: string;
  site: string;
  notice_at: string;
  rule: string | null;
  cutoff: string | null;
  revision: number;
  state: CaseState;
  proposal: number | null;
}
export interface EvidenceExcerpt {
  id: string;
  receipt: string;
  excerpt: string;
}
export interface FinanceReceipt {
  id: string;
  case_id: string;
  revision: number;
  rule: string;
  cutoff: string;
  pence: number;
  approver: string;
  evidence: EvidenceExcerpt[];
  supersedes: string | null;
}
export interface CaseDetail extends CaseSummary {
  evidence: EvidenceExcerpt[];
  receipts: FinanceReceipt[];
}
export interface CaseActivity {
  jobs: { id: number; job: string; case_id: string; state: JobState; attempt: number; observed_at: string }[];
  whatsapp: { receivedAt: string; providerTime: string }[];
  overdueEvidence: number;
}
export type ApiResult<T> = { requestId: string; result: T } | { requestId: string; error: string };
