import {createCipheriv,createDecipheriv,createHash,createHmac,randomBytes,timingSafeEqual} from 'node:crypto';
export const proof=(value:string)=>createHash('sha256').update(value).digest('hex');
function key(){const v=process.env.DEMO_ENCRYPTION_KEY??'';if(!/^[a-f0-9]{64}$/.test(v))throw Error('demo_configuration');return Buffer.from(v,'hex');}
export function seal(value:unknown,scope:string){const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key(),iv);cipher.setAAD(Buffer.from(scope));return Buffer.concat([iv,cipher.update(JSON.stringify(value)),cipher.final(),cipher.getAuthTag()]).toString('base64url');}
export function unseal(value:string,scope:string):unknown{const b=Buffer.from(value,'base64url');if(b.length<29)throw Error('invalid_vault');const c=createDecipheriv('aes-256-gcm',key(),b.subarray(0,12));c.setAAD(Buffer.from(scope));c.setAuthTag(b.subarray(-16));return JSON.parse(Buffer.concat([c.update(b.subarray(12,-16)),c.final()]).toString());}
export function clientDigest(ip:string){const k=process.env.DEMO_IP_KEY??'';if(!/^[a-f0-9]{64}$/.test(k))throw Error('demo_configuration');return createHmac('sha256',Buffer.from(k,'hex')).update(ip).digest('hex');}
export function equalSecret(a:string,b:string){return Boolean(a&&b)&&timingSafeEqual(Buffer.from(proof(a),'hex'),Buffer.from(proof(b),'hex'));}
