import type {CaseDetail,CaseSummary,Diagnostics,CaseActivity,Role,ClaudeSuccess,FinanceReceipt} from '../../docs/frontend/contracts';
export type {CaseDetail,CaseSummary,Diagnostics,CaseActivity,Role,ClaudeSuccess,FinanceReceipt};
export interface Workspace {demo?:{id:string;expiresAt:string;role:Role;active:boolean}|null;memberships:{account:string;site:string;role:Role}[];rules:{id:string;account:string;site:string;minutes:number;pence:number}[]}
export interface Communications {source:string;notice:string;noticeAt:string;whatsapp:{receivedAt:string;providerTime:string;text:string}[]}
export class ApiFailure extends Error{readonly status:number;readonly requestId:string;constructor(status:number,requestId:string){super((status===401?'Your session has ended. Sign in again.':status===403?'This action is not authorized for your account and role.':status===409?'The record changed or this action is not available in its current state. Refresh and review it again.':status===400?'Check the form and the business requirements.':status===429?'A request or resource limit was reached. Wait or end the sandbox before trying again.':'The service is unavailable. Your input has been preserved.')+' Reference: '+requestId);this.status=status;this.requestId=requestId;}}
export async function request<T>(path:string,input:unknown):Promise<T>{const res=await fetch(path,{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'content-type':'application/json'},body:JSON.stringify(input)});const data=await res.json().catch(()=>({requestId:'transport'}));if(!res.ok||'error'in data)throw new ApiFailure(res.status,data.requestId??'transport');return data.result as T;}
export const studio=<T,>(input:unknown)=>request<T>('/api/studio',input);
export function aiResult(d:Diagnostics|null):ClaudeSuccess|null{
 for(const job of [...(d?.jobs??[])].reverse()){
  const stored=job.result;if(!stored||typeof stored!=='object'||Array.isArray(stored))continue;
  // Authorized historical diagnostic runs preserve the earlier result in a wrapper.
  // Read the latest approved diagnostic, never an arbitrary previous attempt.
  const r=stored.approvedDiagnostic??stored;
  if(r&&typeof r==='object'&&!Array.isArray(r)&&r.mode==='live'&&r.provider==='anthropic'&&r.proposal&&r.grounding&&Array.isArray(r.turns))return r as unknown as ClaudeSuccess;
 }
 return null;
}
// Dated test evidence is intentionally separate from live backend records/health.
export const verification=[{name:'Outlook',icon:'mail',className:'outlook',detail:'Delta & replay',status:'Previously verified',health:'Not polled; operator-managed connector.'},{name:'Claude',icon:'spark',className:'claude',detail:'Grounded proposal',status:'Previously verified',health:'No live investigation requested.'},{name:'WhatsApp',icon:'chat',className:'whatsapp',detail:'Inbound test · tunnel closed',status:'Tunnel closed',health:'Temporary callback is offline.'}];
export const navigation=[['overview','Overview','grid'],['cases','Cases','cases'],['case','Case detail','clock'],['ai','Intelligence','spark'],['communications','Inbox','mail'],['contracts','Contracts','doc'],['supervisor','Supervisor','users'],['customer','Customer portal','check'],['finance','Finance','wallet'],['integrations','Integrations','plug'],['reliability','Reliability','pulse'],['security','Security','shield'],['settings','Settings','settings']] as const;
