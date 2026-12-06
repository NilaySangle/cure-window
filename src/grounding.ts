import { createHash } from 'node:crypto';
export interface SourceScope {account:string;caseId:string}
export interface SourceDocument extends SourceScope {kind:'notice'|'contract'|'evidence';id:string;revision:string;text:string}
export interface SourceSpan extends SourceDocument {ref:string;start:number;end:number;digest:string}
export function sourceSpans(document:SourceDocument):SourceSpan[] {
 const digest=createHash('sha256').update(document.text).digest('hex');
 const spans:SourceSpan[]=[];
 // UTF-16 offsets preserve the actual JavaScript source string.
 for(let start=0;start<document.text.length;start+=400){
  const end=Math.min(start+400,document.text.length);
  const ref='span_'+createHash('sha256').update(JSON.stringify([document.account,document.caseId,document.kind,document.id,document.revision,digest,start,end])).digest('hex');
  spans.push({...document,ref,start,end,digest});
 }
 return spans;
}
export function resolveSpan(ref:string,snapshot:SourceSpan[],current:SourceDocument[],scope:SourceScope) {
 const saved=snapshot.find(span=>span.ref===ref);
 if(!saved)throw Error('nonexistent_reference');
 if(saved.account!==scope.account||saved.caseId!==scope.caseId)throw Error('cross_scope_reference');
 const now=current.find(doc=>doc.id===saved.id&&doc.kind===saved.kind&&doc.account===scope.account&&doc.caseId===scope.caseId);
 if(!now)throw Error('unrelated_reference');
 if(now.revision!==saved.revision)throw Error('stale_reference');
 const match=sourceSpans(now).find(span=>span.ref===ref);
 if(!match)throw Error('integrity_reference');
 return {quote:now.text.slice(match.start,match.end),sourceRef:ref,sourceKind:now.kind,sourceRevision:now.revision,
   reviewStatus:'requires_human_review' as const};
}
