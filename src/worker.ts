import type { SourceScope } from './grounding.ts';
import { setTimeout as delay } from 'node:timers/promises';
import { investigate, modelSettings } from './agent.ts';
import { workerRpc } from './rpc.ts';

interface Job {id:string;token:string;kind:'notice'|'evidence';text:string}
async function runOnce() {
  const job = await workerRpc<Job|null>('cw_lease',{});
  if (!job) return;
  try {
    const model=modelSettings();
    const wantsModel = job.kind==='notice' && process.env.MODEL_ENABLED==='true' &&
      Boolean(model.key && model.model);
    const reserved = wantsModel && await workerRpc<boolean>('cw_reserve_model',{
      job:job.id,fence:job.token,daily_limit:Number(process.env.MODEL_MAX_DAILY_RUNS ?? 20),
    });
    const result = reserved
      ? await investigate(job.text,tool=>workerRpc('cw_tool',{job:job.id,fence:job.token,tool}),await workerRpc<SourceScope>('cw_job_scope',{job:job.id,fence:job.token}))
      : {mode:'manual',reason:job.kind==='evidence'?'supervisor_evidence_reviewer_required':wantsModel?'model_budget_or_lease':'model_disabled'};
    const applied = await workerRpc<boolean>('cw_finish',{job:job.id,fence:job.token,payload:result,retry:false});
    console.log(JSON.stringify({event:applied?'job_finished':'job_lease_lost',job:job.id}));
  } catch {
    await workerRpc('cw_finish',{job:job.id,fence:job.token,payload:{},retry:true}).catch(()=>undefined);
  }
}
do {
  let failed=false;
  await runOnce().catch(()=>{failed=true;console.error(JSON.stringify({event:'worker_unavailable'}));});
  if (failed && process.argv.includes('--once')) process.exitCode=1;
  if (process.argv.includes('--once')) break;
  await delay(1000);
} while (true);
