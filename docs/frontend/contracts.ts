/** Frozen documentation types; no runtime changes. Routes and SQL remain authoritative.
 * UUID/ISO aliases describe validated strings, not compile-time validation.
 */
export type UUID = string;
export type ISODateTime = string;
export type Role = 'manager'|'supervisor'|'customer'|'finance';
export type CaseState = 'intake'|'open'|'review'|'released';
export type JobState = 'queued'|'leased'|'done'|'dead';
export type Json = null|boolean|number|string|Json[]|{[key:string]:Json};
export type ApiResult<T> = {requestId:UUID;result:T}|{requestId:UUID;error:string};
export interface CaseSummary {id:UUID;account:UUID;site:UUID;notice_at:ISODateTime;rule:UUID|null;cutoff:ISODateTime|null;revision:number;state:CaseState;proposal:number|null}
export interface EvidenceExcerpt {id:UUID;receipt:ISODateTime;excerpt:string}
export interface FinanceReceipt {id:UUID;case_id:UUID;revision:number;rule:UUID;cutoff:ISODateTime;pence:number;approver:UUID;evidence:EvidenceExcerpt[];supersedes:UUID|null}
export interface CaseDetail extends CaseSummary {evidence:EvidenceExcerpt[];receipts:FinanceReceipt[]}
export interface EvidenceRecord {id:UUID;case_id:UUID;actor:UUID;idem:UUID;receipt:ISODateTime;raw:string;state:'pending'|'processed'|'verified'|'rejected';excerpt:string|null}
export interface Proposal {facts:{quote:string;classification:'failure'|'rectification'|'context'}[];conflict:string;missing:string;ruleId:UUID|null;next:'confirm_notice'|'request_evidence'|'review_conflict'}
export interface GroundedFact {quote:string;sourceRef:string;sourceKind:'notice'|'contract'|'evidence';sourceRevision:string;reviewStatus:'requires_human_review';classification:'failure'|'rectification'|'context'}
export interface AgentTurn {turn:number;requestId:string|null;stopReason:string;blockTypes:string[];input:number;output:number;status:number}
export interface ClaudeSuccess {mode:'live';provider:'anthropic';model:string;trace:{tool:'rules'|'cases'|'evidence';count:number}[];turns:AgentTurn[];usage:{input:number;output:number}[];estimatedUsd:number;providerRequest:string;grounding:{facts:GroundedFact[];reviewStatus:'requires_human_review';relevance:string};proposal:Proposal}
export interface ManualAgentResult {mode:'manual';reason:string;stage?:string;detail?:string;schemaErrors?:{path:string;code:string}[];turns?:AgentTurn[];usage?:{input:number;output:number}[];trace?:{tool:'rules'|'cases'|'evidence';count:number}[];estimatedUsd?:number}
export interface LegacyLiveResult {mode:'live';model:string;trace:{tool:'rules'|'cases'|'evidence';count:number}[];providerRequest?:string;proposal:Proposal}
export type KnownAgentResult = ClaudeSuccess|ManualAgentResult|LegacyLiveResult;
// Job result also permits disabled-model, budget, evidence-review and legacy provider results.
// Treat unknown JSON as an unsupported result, never as an approved finding.
export interface JobRecord {id:UUID;evidence:UUID|null;case_id:UUID;kind:'notice'|'evidence';state:JobState;attempts:number;available:ISODateTime;expires:ISODateTime;lease_until:ISODateTime|null;result:Json}
export interface AuditRecord {id:number;case_id:UUID;actor:UUID|null;action:string;detail:string|null;at:ISODateTime}
export interface Diagnostics {notice:string;evidence:EvidenceRecord[]|null;jobs:JobRecord[]|null;audit:AuditRecord[]|null}
export interface CaseActivity {jobs:{id:number;job:UUID;case_id:UUID;state:JobState;attempt:number;observed_at:ISODateTime}[];whatsapp:{receivedAt:ISODateTime;providerTime:ISODateTime}[];overdueEvidence:number}
export interface CommandMap {
 intake:{input:{account:UUID;site:UUID;source:string;noticeAt:ISODateTime;text:string};result:{id:UUID;duplicate?:true}};
 read:{input:{caseId:UUID};result:CaseDetail};
 diagnostics:{input:{caseId:UUID};result:Diagnostics};
 confirm:{input:{caseId:UUID;ruleId:UUID};result:{id:UUID}};
 submit:{input:{caseId:UUID;key:UUID;text:string};result:{id:UUID;receipt:ISODateTime;duplicate?:true}};
 verify:{input:{caseId:UUID;evidenceId:UUID;decision:'verify'|'reject';reason?:string;excerpt?:string};result:{id:UUID}};
 publish:{input:{caseId:UUID};result:{id:UUID}};
 decide:{input:{caseId:UUID;revision:number;decision:'accept'|'correct';reason?:string};result:FinanceReceipt|{state:'open'}};
 reopen:{input:{caseId:UUID;reason:string};result:{id:UUID}};
}
export type CommandAction=keyof CommandMap;
export type Command<A extends CommandAction=CommandAction> = A extends CommandAction ? {action:A}&CommandMap[A]['input'] : never;
export type CommandResult<A extends CommandAction> = ApiResult<CommandMap[A]['result']>;
