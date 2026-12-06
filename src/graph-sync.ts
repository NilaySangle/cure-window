import { mkdir, open, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { folderFromDelta, graphPage } from './graph.ts';
import { retryGraphThrottle } from './graph-retry.ts';
import { z } from 'zod';
import { config, graphToken } from './graph-auth.ts';

async function sync() {
  const { GRAPH_DELTA_URL, GRAPH_MAILBOX_NAMESPACE, GRAPH_ACCOUNT, GRAPH_SITE,
    GRAPH_CHECKPOINT_FILE, GRAPH_MANAGER_JWT, GRAPH_ACCESS_TOKEN, GRAPH_ALLOWED_SENDER, GRAPH_SUBJECT_MARKER }=process.env;
  if (!GRAPH_DELTA_URL || !GRAPH_MAILBOX_NAMESPACE || !GRAPH_ACCOUNT ||
      !GRAPH_SITE || !GRAPH_ALLOWED_SENDER || !GRAPH_SUBJECT_MARKER || !GRAPH_CHECKPOINT_FILE || !GRAPH_MANAGER_JWT) throw Error('graph_configuration');
  await mkdir(dirname(GRAPH_CHECKPOINT_FILE),{recursive:true,mode:0o700});
  const lockFile=GRAPH_CHECKPOINT_FILE+'.lock';
  const handle=await open(lockFile,'wx',0o600);
  try {
    const oauth=GRAPH_ACCESS_TOKEN ? undefined : config();
    let access=GRAPH_ACCESS_TOKEN ?? await graphToken(oauth!);
    let initial=GRAPH_DELTA_URL;
    let expected=folderFromDelta(initial);
    if(expected.toLowerCase()==='inbox') {
      const inbox=await fetch('https://graph.microsoft.com/v1.0/me/mailFolders/inbox?$select=id',{
        redirect:'error',signal:AbortSignal.timeout(5000),headers:{authorization:'Bearer '+access},
      });
      if(!inbox.ok) throw Error('folder_resolution');
      expected=z.object({id:z.string()}).parse(await inbox.json()).id;
      initial='https://graph.microsoft.com/v1.0/me/mailFolders/'+encodeURIComponent(expected)+'/messages/delta'+new URL(initial).search;
    }
    let link=await readFile(GRAPH_CHECKPOINT_FILE,'utf8').catch((error:NodeJS.ErrnoException)=>{
      if(error.code==='ENOENT') return initial;
      throw error;
    });
    let refreshed=false;
    let reset=false;
    const ingress={account:GRAPH_ACCOUNT,site:GRAPH_SITE,bearer:GRAPH_MANAGER_JWT,sourceNamespace:GRAPH_MAILBOX_NAMESPACE,sender:GRAPH_ALLOWED_SENDER,marker:GRAPH_SUBJECT_MARKER,expectedFolder:expected};
    for(let page=0;page<20;page++) {
      if (folderFromDelta(link)!==expected) throw Error('checkpoint_scope');
      const result=await retryGraphThrottle(()=>graphPage(link,access,ingress));
      if(result.state==='reauthorise'&&!refreshed&&oauth) {
        refreshed=true;
        access=await graphToken(oauth,true);
        continue;
      }
      if(result.state==='resync'&&!reset) {
        reset=true;
        link=initial;
        continue;
      }
      if(result.state!=='ok'){
        console.log(JSON.stringify({event:'graph_sync',state:result.state,retryAfter:result.retryAfter}));
        process.exitCode=1;
        return;
      }
      link=result.checkpoint;
      const next=GRAPH_CHECKPOINT_FILE+'.next';
      await writeFile(next,link,{mode:0o600});
      await rename(next,GRAPH_CHECKPOINT_FILE);
      if(result.roundComplete) {
        console.log(JSON.stringify({event:'graph_sync',state:'round_complete',pages:page+1}));
        return;
      }
    }
    console.log(JSON.stringify({event:'graph_sync',state:'page_budget',pages:20}));
  } finally {
    await handle.close();
    await rm(lockFile);
  }
}
await sync().catch(()=>{
  console.error(JSON.stringify({event:'graph_sync',state:'configuration_or_transport_failure'}));
  process.exitCode=1;
});
