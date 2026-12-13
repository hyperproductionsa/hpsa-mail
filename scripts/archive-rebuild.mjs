import PostalMime from "postal-mime";
import { S3Client, GetObjectCommand, PutObjectCommand, ListObjectsV2Command } from "@aws-sdk/client-s3";
import { createHash } from "node:crypto";

const env = process.env;
for (const key of ["CLOUDFLARE_ACCOUNT_ID","CLOUDFLARE_D1_DATABASE_ID","CLOUDFLARE_API_TOKEN","R2_ACCESS_KEY_ID","R2_SECRET_ACCESS_KEY"]) {
  if (!env[key]) throw new Error("Missing secret: " + key);
}
const bucket = env.R2_BUCKET || "hpsa-mail-attachments";
const d1Url = "https://api.cloudflare.com/client/v4/accounts/" + env.CLOUDFLARE_ACCOUNT_ID + "/d1/database/" + env.CLOUDFLARE_D1_DATABASE_ID + "/query";
const s3 = new S3Client({
  region:"auto",
  endpoint:"https://" + env.CLOUDFLARE_ACCOUNT_ID + ".r2.cloudflarestorage.com",
  credentials:{accessKeyId:env.R2_ACCESS_KEY_ID,secretAccessKey:env.R2_SECRET_ACCESS_KEY}
});
const pause = ms => new Promise(resolve=>setTimeout(resolve,ms));
const hash = value => createHash("sha256").update(value).digest("hex");
const parseJson = (value,fallback={}) => { try { return JSON.parse(value || JSON.stringify(fallback)); } catch { return fallback; } };
const arr = value => Array.isArray(value) ? value : [];
async function query(sql,params=[]) {
  let last;
  for(let i=0;i<6;i++){
    try{
      const response=await fetch(d1Url,{method:"POST",headers:{authorization:"Bearer "+env.CLOUDFLARE_API_TOKEN,"content-type":"application/json"},body:JSON.stringify({sql,params})});
      const data=await response.json().catch(()=>({}));
      if(response.ok && data.success && data.result?.[0]?.success!==false) return data.result?.[0]?.results || [];
      const message=(data.errors||[]).map(x=>x.message).join("; ") || JSON.stringify(data);
      if(response.status<500 && response.status!==429) throw new Error("D1 " + response.status + ": " + message);
      last=new Error("D1 " + response.status + ": " + message);
    }catch(error){last=error;if(/^Error: D1 4/.test(String(error)))throw error;}
    await pause(Math.min(12000,500*Math.pow(2,i)));
  }
  throw last;
}
async function readBody(body){const chunks=[];for await(const c of body)chunks.push(Buffer.from(c));return Buffer.concat(chunks);}
function recipients(value){
  const out=[];
  for(const item of (Array.isArray(value)?value:value?[value]:[])){
    if(item && typeof item==="object" && Array.isArray(item.group)) out.push(...recipients(item.group));
    else if(item && typeof item==="object" && typeof item.address==="string") out.push({address:item.address.trim(),name:item.name||""});
    else if(typeof item==="string") for(const address of item.match(/[A-Z0-9.!#$%&'*+/=?^_\x60{|}~-]+@[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?(?:\.[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?)+/gi)||[]) out.push({address,name:""});
  }
  return out.filter(x=>x.address && x.address.includes("@"));
}
function optimize(html){
  if(!html)return "";
  const css='<style id="hpsa-responsive-email">html,body{max-width:100%!important;min-width:0!important;margin:0!important;overflow-x:hidden!important}body{overflow-wrap:anywhere}img,video,svg{max-width:100%!important;height:auto!important}table{max-width:100%!important}td,th{max-width:100%!important;overflow-wrap:anywhere;word-break:break-word}pre{max-width:100%!important;white-space:pre-wrap!important;overflow-wrap:anywhere}</style>';
  return /<head(?:\s[^>]*)?>/i.test(html)?html.replace(/<head(?:\s[^>]*)?>/i,m=>m+css):'<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+css+'</head><body>'+html+'</body></html>';
}
async function rebuild(row){
  const object=await s3.send(new GetObjectCommand({Bucket:bucket,Key:row.raw_object_key}));
  if(!object.Body)throw new Error("R2 object body is empty");
  const raw=await readBody(object.Body);
  const email=await PostalMime.parse(raw,{maxNestingDepth:50,maxPartCount:1000,maxRfc822NestingDepth:3});
  const headers=email.headers||[];
  const header=name=>headers.find(h=>h.key?.trim().toLowerCase()===name)?.value||"";
  const old=parseJson(row.headers_json);
  const to=recipients(email.to),cc=recipients(email.cc),bcc=recipients(email.bcc),reply=recipients(email.replyTo);
  if(!to.length)to.push(...recipients(parseJson(row.to_json,[])));
  if(!cc.length)cc.push(...recipients(parseJson(row.cc_json,[])));
  if(!bcc.length)bcc.push(...recipients(parseJson(row.bcc_json,[])));
  const from=email.from?.address||row.from_email||"";
  const fromName=email.from?.name||row.from_name||from;
  const subject=email.subject||row.subject||"";
  const bodyText=typeof email.text==="string"&&email.text?email.text:row.body_text||"";
  const bodyHtml=typeof email.html==="string"&&email.html?email.html:row.body_html||"";
  const messageId=email.messageId||header("message-id")||row.message_id||"";
  const inReplyTo=email.inReplyTo||header("in-reply-to")||row.in_reply_to||"";
  const references=Array.isArray(email.references)?email.references:typeof email.references==="string"?email.references.split(/\s+/).filter(Boolean):parseJson(row.references_json,[]);
  const date=email.date&&!Number.isNaN(Date.parse(email.date))?new Date(email.date).toISOString():null;
  const received=row.received_at||date||row.sent_at||new Date().toISOString();
  const now=new Date().toISOString();
  const source=raw.toString("utf8"),split=source.search(/\r?\n\r?\n/),rawHeaders=split>=0?source.slice(0,split):source;
  const fingerprint=hash(raw);
  const merged={...old,messageId,inReplyTo,references,date:email.date||header("date")||received,replyTo:reply.map(x=>x.address),
    archive:{...(old.archive||{}),source:"r2-original-eml",rawHeadersPreserved:true,fingerprint,parser:"postal-mime",rebuiltAt:now,headerCount:headers.length,attachmentCount:(email.attachments||[]).length}};
  await query("UPDATE messages SET from_name=?,from_email=?,to_json=?,cc_json=?,bcc_json=?,subject=?,body_text=?,body_html=?,html_body_optimized=?,received_at=COALESCE(received_at,?),message_id=COALESCE(message_id,?),in_reply_to=COALESCE(in_reply_to,?),references_json=?,raw_headers=?,mime_version=?,fingerprint=?,ingestion_status='complete' WHERE id=? AND user_id=?",
    [fromName,from,JSON.stringify(to.map(x=>x.address)),JSON.stringify(cc.map(x=>x.address)),JSON.stringify(bcc.map(x=>x.address)),subject,bodyText,bodyHtml,optimize(bodyHtml),received,messageId||null,inReplyTo||null,JSON.stringify(references),rawHeaders,header("mime-version")||null,fingerprint,row.id,row.user_id]);
  const existing=await query("SELECT recipient_type,email,display_name FROM message_recipients WHERE message_id=?",[row.id]);
  const seen=new Set(existing.map(x=>x.recipient_type+"|"+String(x.email).toLowerCase()+"|"+(x.display_name||"")));
  for(const [kind,items] of [["to",to],["cc",cc],["bcc",bcc],["reply_to",reply]]){
    for(let i=0;i<items.length;i++){
      const item=items[i],key=kind+"|"+item.address.toLowerCase()+"|"+(item.name||"");
      if(seen.has(key))continue;
      await query("INSERT INTO message_recipients (id,message_id,recipient_type,email,display_name,position,created_at) VALUES (?,?,?,?,?,?,?)",
        [hash(row.id+"|"+key).slice(0,32),row.id,kind,item.address,item.name||"",i,now]);
      seen.add(key);
    }
  }
  const attachmentMetadata=[];
  const prefix=row.raw_object_key.replace(/\.eml$/i,"")+"/";
  const oldAttachments=(email.attachments||[]).length?await query("SELECT id,object_key,file_name,content_type,size_bytes FROM attachments WHERE user_id=? AND substr(object_key,1,length(?))=? ORDER BY created_at,id",[row.user_id,prefix,prefix]):[];
  const stored=[];
  if((email.attachments||[]).length){
    let continuation;
    do {
      const page=await s3.send(new ListObjectsV2Command({Bucket:bucket,Prefix:prefix,ContinuationToken:continuation,MaxKeys:1000}));
      stored.push(...(page.Contents||[]));
      continuation=page.NextContinuationToken;
    } while(continuation);
  }
  const used=new Set();
  for(const [i,a] of (email.attachments||[]).entries()){
    const bytes=Buffer.from(a.content instanceof Uint8Array?a.content:a.content instanceof ArrayBuffer?new Uint8Array(a.content):typeof a.content==="string"?Buffer.from(a.content,a.encoding==="base64"?"base64":"utf8"):[]);
    const name=(a.filename||("attachment-"+(i+1))).replace(/[\\/\u0000-\u001f]/g,"_").slice(0,255);
    const type=/^[A-Za-z0-9.+-]+\/[A-Za-z0-9.+-]+$/.test(a.mimeType||"")?a.mimeType:"application/octet-stream";
    const checksum=hash(bytes);
    const oldRow=oldAttachments.find(x=>!used.has(x.id)&&x.file_name===name&&x.content_type===type&&Number(x.size_bytes)===bytes.length);
    const id=oldRow?.id||"r2-"+hash(row.id+"|"+i+"|"+checksum).slice(0,32);
    const key=oldRow?.object_key||prefix+"rebuild-"+hash(row.id+"|"+i+"|"+checksum).slice(0,32);
    used.add(id);used.add(key);
    if(!stored.some(x=>x.Key===key)){
      await s3.send(new PutObjectCommand({Bucket:bucket,Key:key,Body:bytes,ContentType:type,Metadata:{userId:row.user_id,fileName:name,rebuiltFrom:row.raw_object_key}}));
    }
    const disposition=a.disposition||"",inline=Boolean(a.related||disposition.toLowerCase()==="inline");
    const meta=JSON.stringify({partIndex:i,related:Boolean(a.related),description:a.description||"",method:a.method||"",rfc822DepthExceeded:Boolean(a.rfc822DepthExceeded),encoding:a.encoding||"binary"});
    if(oldRow)await query("UPDATE attachments SET content_disposition=?,content_id=?,checksum_sha256=?,is_inline=?,processing_status='ready',metadata_json=?,size_bytes=?,content_type=?,file_name=? WHERE id=? AND user_id=?",
      [disposition||null,a.contentId||null,checksum,inline?1:0,meta,bytes.length,type,name,id,row.user_id]);
    else await query("INSERT INTO attachments (id,user_id,object_key,file_name,content_type,size_bytes,created_at,message_id,content_disposition,content_id,checksum_sha256,is_inline,processing_status,metadata_json) VALUES (?,?,?,?,?,?,?,?,?,?,?,?, 'ready',?) ON CONFLICT(object_key) DO UPDATE SET message_id=excluded.message_id,content_disposition=excluded.content_disposition,content_id=excluded.content_id,checksum_sha256=excluded.checksum_sha256,is_inline=excluded.is_inline,processing_status='ready',metadata_json=excluded.metadata_json",
      [id,row.user_id,key,name,type,bytes.length,now,row.id,disposition||null,a.contentId||null,checksum,inline?1:0,meta]);
    attachmentMetadata.push({id,name,contentType:type,size:bytes.length,contentDisposition:disposition||null,contentId:a.contentId||null,isInline:inline,related:Boolean(a.related),checksumSha256:checksum});
  }
  const parentCandidates=[...new Set([inReplyTo,...references.slice().reverse()].filter(Boolean))];
  if(parentCandidates.length){
    const matches=await query("SELECT id,message_id FROM messages WHERE user_id=? AND mailbox_id=? AND thread_id=? AND id<>? AND message_id IN (SELECT value FROM json_each(?))",[row.user_id,row.mailbox_id,row.thread_id,row.id,JSON.stringify(parentCandidates)]);
    const byMessageId=new Map(matches.map(item=>[item.message_id,item.id]));
    const parentId=parentCandidates.map(value=>byMessageId.get(value)).find(Boolean);
    if(parentId)await query("UPDATE messages SET parent_message_id=COALESCE(parent_message_id,?) WHERE id=? AND user_id=?",[parentId,row.id,row.user_id]);
  }
  const participantsRows=await query("SELECT from_email,to_json,cc_json,bcc_json FROM messages WHERE user_id=? AND thread_id=?",[row.user_id,row.thread_id]);
  const participants=new Set();
  for(const p of participantsRows){if(p.from_email)participants.add(p.from_email.toLowerCase());for(const v of [...parseJson(p.to_json,[]),...parseJson(p.cc_json,[]),...parseJson(p.bcc_json,[])])if(typeof v==="string")participants.add(v.toLowerCase());}
  const root=await query("SELECT id FROM messages WHERE user_id=? AND thread_id=? ORDER BY COALESCE(received_at,sent_at,created_at),id LIMIT 1",[row.user_id,row.thread_id]);
  await query("UPDATE threads SET root_message_id=COALESCE(root_message_id,?),participant_json=CASE WHEN participant_json IS NULL OR participant_json='' OR participant_json='[]' THEN ? ELSE participant_json END,snippet=CASE WHEN snippet IS NULL OR snippet='' THEN ? ELSE snippet END WHERE id=? AND user_id=?",
    [root[0]?.id||row.id,JSON.stringify([...participants]),(bodyText||bodyHtml.replace(/<[^>]*>/g," ")).replace(/\s+/g," ").trim().slice(0,180),row.thread_id,row.user_id]);
  const folder=await query("SELECT id FROM folders WHERE user_id=? AND system_key=? LIMIT 1",[row.user_id,row.folder_key]);
  await query("INSERT OR IGNORE INTO mailbox_messages (id,user_id,mailbox_id,message_id,thread_id,folder_id,folder_key,is_read,is_starred,is_important,is_archived,is_trashed,received_at,created_at,updated_at) SELECT ?,m.user_id,m.mailbox_id,m.id,m.thread_id,?,t.folder_key,t.is_read,t.is_starred,t.is_important,t.is_archived,t.is_trashed,COALESCE(m.received_at,m.sent_at),?,? FROM messages m JOIN threads t ON t.id=m.thread_id WHERE m.id=? AND m.user_id=? AND NOT EXISTS (SELECT 1 FROM mailbox_messages mm WHERE mm.mailbox_id=m.mailbox_id AND mm.message_id=m.id)",
    [hash(row.id+"|membership").slice(0,32),folder[0]?.id||null,now,now,row.id,row.user_id]);
  await query("INSERT INTO ingestion_jobs (id,user_id,mailbox_id,raw_object_key,rfc_message_id,fingerprint,status,attempt_count,next_attempt_at,last_error,created_at,updated_at) VALUES (?,?,?,?,?,?,'complete',1,NULL,NULL,?,?) ON CONFLICT(id) DO UPDATE SET raw_object_key=excluded.raw_object_key,rfc_message_id=excluded.rfc_message_id,fingerprint=excluded.fingerprint,status='complete',attempt_count=ingestion_jobs.attempt_count+1,next_attempt_at=NULL,last_error=NULL,updated_at=excluded.updated_at",
    [row.id,row.user_id,row.mailbox_id,row.raw_object_key,messageId||null,fingerprint,now,now]);
  // Write the completion marker last: an interrupted message is retried on the next run.
  await query("UPDATE messages SET headers_json=?,attachment_json=? WHERE id=? AND user_id=?",[JSON.stringify(merged),JSON.stringify(attachmentMetadata),row.id,row.user_id]);
}
const owner=await query("SELECT id FROM users WHERE email='contact@hyperproduction.co.za' AND status='active' LIMIT 1");
if(!owner.length)throw new Error("Primary HPSA account not found");
const rows=await query("SELECT m.id,m.user_id,m.mailbox_id,m.thread_id,m.raw_object_key,m.message_id,m.in_reply_to,m.references_json,m.from_name,m.from_email,m.to_json,m.cc_json,m.bcc_json,m.subject,m.body_text,m.body_html,m.received_at,m.sent_at,m.headers_json,m.attachment_json,m.html_body_optimized,t.folder_key FROM messages m JOIN threads t ON t.id=m.thread_id WHERE m.user_id=? AND m.raw_object_key IS NOT NULL ORDER BY COALESCE(m.received_at,m.sent_at),m.id",[owner[0].id]);
console.log("Found "+rows.length+" messages with R2 originals. Processing all to make the import safely repeatable.");
let processed=0,failed=0,skipped=0;
for(const row of rows){
  const archive=parseJson(row.headers_json).archive;
  if(archive?.source==="r2-original-eml" && archive.fingerprint && row.html_body_optimized!==null){skipped++;continue;}
  try{await rebuild(row);processed++;console.log("OK "+processed+"/"+rows.length+" "+row.id);}
  catch(error){failed++;console.error("FAILED "+row.id+": "+(error?.message||String(error)));}
  await pause(200);
}
console.log(JSON.stringify({total:rows.length,processed,skipped,failed}));
if(failed)process.exitCode=1;
