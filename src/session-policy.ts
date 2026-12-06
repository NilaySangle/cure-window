// Canonical configured origin in deployment; loopback Host fallback for local development.
// Never trust forwarded host/protocol headers supplied by a client.
export function applicationOrigin(request:Request):string|null {
 const configured=process.env.APP_ORIGIN;
 if(configured){try{const u=new URL(configured);return ['http:','https:'].includes(u.protocol)&&u.origin===configured?u.origin:null;}catch{return null;}}
 const host=request.headers.get('host');
 if(!host||!/^(localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/.test(host))return null;
 return new URL(request.url).protocol+'//'+host;
}
export function sameOrigin(request:Request){const origin=applicationOrigin(request);return origin!==null&&request.headers.get('origin')===origin;}
