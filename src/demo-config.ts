import {isIP} from 'node:net';
import {RpcError} from './rpc.ts';
import {applicationOrigin} from './session-policy.ts';
export function demoConfiguration(){
 if(process.env.DEMO_ENABLED!=='true')throw new RpcError(503,'demo_disabled');
 if(!/^[a-f0-9]{64}$/.test(process.env.DEMO_ENCRYPTION_KEY??'')||!/^[a-f0-9]{64}$/.test(process.env.DEMO_IP_KEY??'')||!process.env.SUPABASE_SERVICE_ROLE_KEY)throw new RpcError(503,'demo_configuration');
 if(process.env.MODEL_ENABLED==='true'||['ANTHROPIC_API_KEY','OPENAI_API_KEY','META_ACCESS_TOKEN','META_APP_SECRET','GRAPH_ACCESS_TOKEN','GRAPH_CLIENT_SECRET'].some(k=>Boolean(process.env[k])))throw new RpcError(503,'demo_provider_keys_forbidden');
 if(!process.env.APP_ORIGIN)throw new RpcError(503,'canonical_origin_required');
 const origin=new URL(process.env.APP_ORIGIN);
 if(origin.origin!==process.env.APP_ORIGIN||(process.env.VERCEL==='1'&&['localhost','127.0.0.1','[::1]'].includes(origin.hostname)))throw new RpcError(503,'canonical_origin_required');
 if(!['127.0.0.1','localhost','[::1]'].includes(origin.hostname)){const database=new URL(process.env.SUPABASE_URL??'http://invalid');if(origin.protocol!=='https:'||process.env.DEMO_PROJECT_ACK!==database.hostname.split('.')[0]||database.protocol!=='https:')throw new RpcError(503,'demo_project_ack_required');}
 if(!['127.0.0.1','localhost','[::1]'].includes(origin.hostname)&&process.env.DEMO_ONLY!=='true')throw new RpcError(503,'demo_only_required');
}
export function demoClientIP(request:Request){
 if(process.env.VERCEL==='1'){
  const value=request.headers.get('x-vercel-forwarded-for')?.trim();if(!value||!isIP(value))throw new RpcError(503,'trusted_ip_unavailable');return value;
 }
 const origin=applicationOrigin(request);if(!origin||!['localhost','127.0.0.1','[::1]'].includes(new URL(origin).hostname))throw new RpcError(503,'trusted_proxy_required');
 return 'loopback'; // ignore client-supplied forwarding headers outside Vercel
}
