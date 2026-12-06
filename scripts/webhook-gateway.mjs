import {createServer} from 'node:http';
import {request as upstreamRequest} from 'node:http';

const port=Number(process.env.CURE_WEBHOOK_GATEWAY_PORT??3820);
const upstreamPort=Number(process.env.CURE_WEBHOOK_APP_PORT??3821);
let active=0;
const server=createServer((req,res)=>{
 const parsed=new URL(req.url??'/','http://127.0.0.1');
 if(parsed.pathname!=='/api/whatsapp'||!['GET','POST'].includes(req.method??'')){
  req.resume();res.writeHead(404).end();return;
 }
 if(active>=4){req.resume();res.writeHead(429).end();return;}
 if(Number(req.headers['content-length'])>32768){req.resume();res.writeHead(413).end();return;}
 active++;
 let done=false;
 const release=()=>{if(!done){done=true;active--;}};
 res.once('close',release);
 const parts=[];let length=0;
 req.on('data',chunk=>{
  length+=chunk.length;
  if(length>32768){res.writeHead(413).end();req.destroy();return;}
  parts.push(chunk);
 });
 req.on('end',()=>{
  if(res.writableEnded)return;
  const body=Buffer.concat(parts);
  const forwarded=upstreamRequest({hostname:'127.0.0.1',port:upstreamPort,path:parsed.pathname+parsed.search,
   method:req.method,headers:{'content-type':String(req.headers['content-type']??'application/json'),
    'content-length':body.length,...(req.headers['x-hub-signature-256']?{'x-hub-signature-256':String(req.headers['x-hub-signature-256'])}:{})},
  },reply=>{
   res.writeHead(reply.statusCode??502,{'content-type':String(reply.headers['content-type']??'text/plain'),'cache-control':'no-store'});
   reply.pipe(res);
  });
  forwarded.setTimeout(8000,()=>forwarded.destroy());
  forwarded.on('error',()=>{if(!res.headersSent)res.writeHead(502);res.end();});
  forwarded.end(body);
 });
 req.on('error',()=>{release();if(!res.writableEnded)res.end();});
});
server.requestTimeout=10000;
server.headersTimeout=5000;
server.listen(port,'127.0.0.1',()=>console.log(JSON.stringify({event:'webhook_gateway_ready',port,path:'/api/whatsapp'})));
