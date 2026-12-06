import { z } from 'zod';
import { rpc } from './rpc.ts';

const message = z.object({id:z.string().min(1).max(1000),receivedDateTime:z.iso.datetime({offset:true}),body:z.object({content:z.string()})});
const page = z.object({value:z.array(z.unknown()).max(100),'@odata.nextLink':z.string().optional(),'@odata.deltaLink':z.string().optional()});
export function graphUrl(link:string) {
  const url=new URL(link);
  if (url.origin!=='https://graph.microsoft.com' || url.username || url.password || url.hash ||
    !/^\/v1\.0\/me\/mailFolders(?:\/[^/]+|\('[^']+'\))\/messages\/delta\/?$/i.test(url.pathname)) throw Error('invalid_graph_checkpoint');
  return url;
}
export function folderFromDelta(link:string): string {
  const path=graphUrl(link).pathname;
  const match=path.match(/^\/v1\.0\/me\/mailFolders(?:\/([^/]+)|\('([^']+)'\))\/messages\/delta\/?$/i);
  if (!match) throw Error('invalid_graph_folder');
  const folder=decodeURIComponent(match[1]??match[2]??'');
  if (!/^[a-z0-9+/_=-]+$/i.test(folder)) throw Error('invalid_graph_folder');
  return folder;
}
export async function graphPage(link:string, accessToken:string, ingress:{account:string;site:string;bearer:string;sourceNamespace:string; sender?:string; marker?:string; expectedFolder?:string}) {
  const response=await fetch(graphUrl(link),{redirect:'error',signal:AbortSignal.timeout(5000),headers:{
    authorization:'Bearer '+accessToken,prefer:'IdType="ImmutableId", outlook.body-content-type="text"',
  }});
  if (!response.ok) return {state:response.status===401?'reauthorise':response.status===410?'resync':response.status===429?'throttled':'failed',retryAfter:response.headers.get('retry-after')} as const;
  const data=page.parse(await response.json());
  const next=data['@odata.nextLink']??data['@odata.deltaLink'];
  if (!next) throw Error('missing_graph_checkpoint');
  if (ingress.expectedFolder && folderFromDelta(next)!==ingress.expectedFolder) throw Error('checkpoint_scope');
  for (const item of data.value) {
    if (typeof item==='object' && item!==null && '@removed' in item) continue;
    if (ingress.sender || ingress.marker) {
      const identity=z.object({from:z.object({emailAddress:z.object({address:z.string()})}),subject:z.string()}).safeParse(item);
      if (!identity.success || (ingress.sender && identity.data.from.emailAddress.address.toLowerCase()!==ingress.sender.toLowerCase())) continue;
      if (ingress.marker && !identity.data.subject.toLowerCase().includes(ingress.marker.toLowerCase()) &&
          !message.safeParse(item).data?.body.content.toLowerCase().includes(ingress.marker.toLowerCase())) continue;
    }
    const row=message.parse(item);
    const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(ingress.sourceNamespace+'\n'+row.id));
    const source='outlook:'+Buffer.from(hash).toString('hex');
    await rpc('cw_command',{action:'intake',input:{account:ingress.account,site:ingress.site,source,noticeAt:row.receivedDateTime,text:row.body.content.slice(0,6000)}},ingress.bearer);
  }
  return {state:'ok',checkpoint:graphUrl(next).href,roundComplete:!data['@odata.nextLink']} as const;
}
