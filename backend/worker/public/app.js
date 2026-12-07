(() => {
"use strict";
const API="/api", KEY="hpsa_mail_token";
let token=localStorage.getItem(KEY)||"", mailboxId="", folder="inbox", query="", activeThread="";
const $=(s,r=document)=>r.querySelector(s), $$=(s,r=document)=>[...r.querySelectorAll(s)];
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const date=s=>{if(!s)return "";const d=new Date(s);if(Number.isNaN(d.getTime()))return "";return d.toDateString()===new Date().toDateString()?d.toLocaleTimeString([],{hour:"numeric",minute:"2-digit"}):d.toLocaleDateString([],{month:"short",day:"numeric"});};
async function api(path,opts={}){const headers=new Headers(opts.headers||{});if(token)headers.set("Authorization","Bearer "+token);if(opts.body&&!(opts.body instanceof FormData))headers.set("Content-Type","application/json");const r=await fetch(API+path,{...opts,headers});const ct=r.headers.get("content-type")||"";const data=ct.includes("json")?await r.json():await r.text();if(!r.ok)throw new Error(data.error||"Request failed ("+r.status+")");return data;}
function notice(msg,bad=false){let n=$("#hpsaNotice");if(!n){n=document.createElement("div");n.id="hpsaNotice";n.className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[220] rounded-lg px-4 py-3 shadow-lg text-sm";document.body.append(n);}n.textContent=msg;n.style.cssText+=";background:"+(bad?"#7f1d1d":"#202124")+";color:white";clearTimeout(n._timer);n._timer=setTimeout(()=>n.remove(),3500);}
function styles(){const s=document.createElement("style");s.textContent=
"#hpsaAuth{position:fixed;inset:0;z-index:200;display:none;align-items:center;justify-content:center;padding:20px;background:#f8fafd}"+
"#hpsaAuth .panel{width:min(420px,100%);background:white;border:1px solid #dadce0;border-radius:24px;padding:32px;box-shadow:0 8px 32px #0001}"+
"#hpsaAuth input{width:100%;border:1px solid #dadce0;border-radius:8px;padding:13px 14px;margin:7px 0 14px}"+
"#hpsaAuth button,#hpsaCompose button.primary{background:#c2e7ff;color:#202124;border-radius:20px;padding:10px 22px;font-weight:600}"+
"#hpsaThread,#hpsaCompose{position:fixed;inset:0;z-index:150;display:none;align-items:center;justify-content:center;padding:16px;background:#0006}"+
"#hpsaThread .panel,#hpsaCompose .panel{width:min(720px,100%);max-height:90vh;overflow:auto;background:white;border-radius:12px;box-shadow:0 12px 40px #0003}"+
"#hpsaCompose input,#hpsaCompose textarea{display:block;width:100%;border:0;border-bottom:1px solid #e5e7eb;padding:13px 16px;outline:none;color:#202124}"+
"#hpsaCompose textarea{min-height:240px;resize:vertical;border:0}"+
"#hpsaThread .message{padding:18px 22px;border-top:1px solid #e5e7eb;white-space:pre-wrap;overflow-wrap:anywhere;color:#202124}"+
"#hpsaThread .meta{padding:16px 22px 8px;color:#5f6368;font-size:13px}"+
".hpsa-row{display:flex;align-items:center;gap:14px;min-height:58px;padding:0 18px;border-bottom:1px solid #e5e7eb;cursor:pointer;color:#202124}"+
".hpsa-row:hover{background:#f8fafd}.hpsa-row.unread{background:#f2f6fc;font-weight:600}"+
".hpsa-row .sender{width:190px;flex:none;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}"+
".hpsa-row .summary{min-width:0;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:14px}"+
".hpsa-row .summary span{color:#5f6368;font-weight:400}.hpsa-row .when{flex:none;white-space:nowrap;font-size:12px}"+
".hpsa-row .star{border:0;background:none;color:#80868b;font-size:20px;cursor:pointer}.hpsa-row .star.active{color:#f9ab00}"+
"@media(max-width:640px){.hpsa-row{gap:9px;padding:0 10px}.hpsa-row .sender{width:95px}.hpsa-row .when{font-size:11px}}";
document.head.append(s);}
function dialogs(){
const auth=document.createElement("div");auth.id="hpsaAuth";auth.innerHTML='<div class="panel"><h1 class="text-2xl font-semibold text-gray-900 mb-2">HPSA Mail</h1><p class="text-sm text-gray-600 mb-6">Sign in to your mailbox</p><form id="hpsaLogin"><label class="text-sm">Email address</label><input id="hpsaEmail" type="email" autocomplete="username" value="contact@hyperproduction.co.za" required><label class="text-sm">Password</label><input id="hpsaPassword" type="password" autocomplete="current-password" required><div id="hpsaLoginError" class="text-sm text-red-700 mb-3"></div><button class="w-full" type="submit">Sign in</button></form></div>';document.body.append(auth);
const thread=document.createElement("div");thread.id="hpsaThread";thread.innerHTML='<div class="panel"><div class="flex items-center justify-between p-4 sticky top-0 bg-white border-b"><button id="threadBack">← Back</button><div class="flex gap-3"><button id="threadArchive">Archive</button><button id="threadTrash">Delete</button></div></div><div id="threadContent"></div></div>';document.body.append(thread);
const compose=document.createElement("div");compose.id="hpsaCompose";compose.innerHTML='<div class="panel"><div class="flex justify-between bg-[#f2f6fc] p-4"><strong>New message</strong><button id="composeClose">✕</button></div><form id="composeForm"><input id="composeTo" placeholder="To (comma-separated email addresses)" required><input id="composeSubject" placeholder="Subject"><textarea id="composeBody" placeholder="Write your message..."></textarea><div class="flex justify-between items-center p-4"><span id="composeError" class="text-sm text-red-700"></span><button class="primary" type="submit">Send</button></div></form></div>';document.body.append(compose);
$("#hpsaLogin").addEventListener("submit",login);$("#threadBack").onclick=()=>thread.style.display="none";$("#threadArchive").onclick=()=>patchActive({isArchived:true});$("#threadTrash").onclick=()=>patchActive({isTrashed:true});$("#composeClose").onclick=()=>compose.style.display="none";
$("#composeForm").addEventListener("submit",send);[thread,compose].forEach(d=>d.addEventListener("click",e=>{if(e.target===d)d.style.display="none";}));
}
async function login(e){e.preventDefault();const b=$("#hpsaLogin button");b.disabled=true;b.textContent="Signing in…";$("#hpsaLoginError").textContent="";try{const r=await api("/auth/login",{method:"POST",body:JSON.stringify({email:$("#hpsaEmail").value.trim(),password:$("#hpsaPassword").value})});token=r.token;localStorage.setItem(KEY,token);$("#hpsaAuth").style.display="none";await start();}catch(err){$("#hpsaLoginError").textContent=err.message;}finally{b.disabled=false;b.textContent="Sign in";}}
async function start(){
const [me,boxes]=await Promise.all([api("/me"),api("/mailboxes")]);const primary=boxes.find(x=>x.is_primary)||boxes[0];if(!primary)throw new Error("No enabled mailbox is configured.");mailboxId=primary.id;
const logo=$('header img[alt="Gmail logo"]');if(logo){logo.src="/GoogleMail.png";logo.removeAttribute("srcset");logo.alt="HPSA Mail";}
const search=$('input[placeholder="Search in Drive"]');if(search){search.placeholder="Search mail";search.addEventListener("input",()=>{clearTimeout(search._timer);search._timer=setTimeout(()=>{query=search.value.trim();load();},350);});}
$$("button").filter(b=>b.textContent.trim().includes("Compose")).forEach(b=>b.addEventListener("click",openCompose));
const folderMap={"Inbox":"inbox","Starred":"starred","Sent":"sent","Drafts":"drafts","Important":"important","Spam":"spam","Trash":"trash","All Mail":"archive"};
$$("aside a").forEach(a=>{const f=folderMap[a.textContent.trim().replace(/\s+/g," ")];if(f){a.href="#";a.addEventListener("click",e=>{e.preventDefault();folder=f;load();});}});
const refresh=$$("section.flex-1.overflow-y-auto button").find(b=>b.querySelector(".fa-sync-alt"));if(refresh)refresh.addEventListener("click",load);
const mobileCompose=$("nav.md\\:hidden + div button");if(mobileCompose)mobileCompose.addEventListener("click",openCompose);
document.body.dataset.mailUser=me.email||"";await load();
}
function render(rows){
const section=$("section.flex-1.overflow-y-auto");if(!section)return;
$$(".email-item",section).forEach(n=>n.remove());$("#hpsaThreadList")?.remove();
const toolbar=section.querySelector(".sticky");const tabs=[...section.children].find(n=>n!==toolbar&&n.className.includes("border-b"));
const list=document.createElement("div");list.id="hpsaThreadList";
if(!rows.length){list.innerHTML='<div class="p-12 text-center text-gray-500">No messages in this folder.</div>';}
rows.forEach(t=>{
const row=document.createElement("div");row.className="hpsa-row"+(t.is_read?"":" unread");
row.innerHTML='<input type="checkbox" aria-label="Select message"><button class="star '+(t.is_starred?"active":"")+'" aria-label="Star">'+(t.is_starred?"★":"☆")+'</button><span class="sender">'+esc(t.participants||"(unknown sender)")+'</span><div class="summary">'+esc(t.subject||"(no subject)")+' <span>— '+esc(t.snippet||"")+'</span></div><span class="when">'+esc(date(t.last_message_at))+'</span>';
row.querySelector(".star").addEventListener("click",async e=>{e.stopPropagation();try{await api("/threads/"+encodeURIComponent(t.id),{method:"PATCH",body:JSON.stringify({isStarred:!t.is_starred})});t.is_starred=t.is_starred?0:1;row.querySelector(".star").classList.toggle("active",!!t.is_starred);row.querySelector(".star").textContent=t.is_starred?"★":"☆";}catch(err){notice(err.message,true);}});
row.addEventListener("click",()=>openThread(t.id));list.append(row);
});
(tabs||toolbar||section).insertAdjacentElement("afterend",list);
}
async function load(){
if(!mailboxId)return;
try{if(folder==="drafts"){const ds=await api("/drafts?mailboxId="+encodeURIComponent(mailboxId));render(ds.map(d=>({id:d.id,subject:d.subject,snippet:d.body_text,last_message_at:d.updated_at,is_read:1,is_starred:0,participants:JSON.parse(d.to_json||"[]").join(", ")})));return;}
const p=new URLSearchParams({folder,mailboxId,limit:"50"});if(query)p.set("q",query);const r=await api("/threads?"+p);render(r.threads||[]);
}catch(err){notice(err.message,true);}
}
async function openThread(id){
activeThread=id;
try{const r=await api("/threads/"+encodeURIComponent(id)+"?mailboxId="+encodeURIComponent(mailboxId));const host=$("#threadContent");host.replaceChildren();const title=document.createElement("h2");title.className="text-xl font-medium p-6";title.textContent=r.thread.subject||"(no subject)";host.append(title);
(r.messages||[]).forEach(m=>{const meta=document.createElement("div");meta.className="meta";meta.textContent=(m.from_name||m.from_email)+" · "+(m.from_email||"")+" · "+date(m.sent_at||m.received_at);const body=document.createElement("div");body.className="message";body.textContent=m.body_text||(m.body_html?"HTML message body is not rendered in this view.":"");host.append(meta,body);});
$("#hpsaThread").style.display="flex";if(!r.thread.is_read){await api("/threads/"+encodeURIComponent(id),{method:"PATCH",body:JSON.stringify({isRead:true})});await load();}
}catch(err){notice(err.message,true);}
}
async function patchActive(change){if(!activeThread)return;try{await api("/threads/"+encodeURIComponent(activeThread),{method:"PATCH",body:JSON.stringify(change)});$("#hpsaThread").style.display="none";await load();}catch(err){notice(err.message,true);}}
function openCompose(){$("#composeError").textContent="";$("#hpsaCompose").style.display="flex";$("#composeTo").focus();}
async function send(e){e.preventDefault();const to=$("#composeTo").value.split(",").map(s=>s.trim()).filter(Boolean);try{await api("/send",{method:"POST",body:JSON.stringify({mailboxId,to,subject:$("#composeSubject").value.trim(),bodyText:$("#composeBody").value})});$("#hpsaCompose").style.display="none";$("#composeForm").reset();notice("Message accepted for delivery.");folder="sent";await load();}catch(err){$("#composeError").textContent=err.message;}}
async function boot(){styles();dialogs();if(!token){$("#hpsaAuth").style.display="flex";return;}try{await api("/me");await start();}catch(err){token="";localStorage.removeItem(KEY);$("#hpsaAuth").style.display="flex";$("#hpsaLoginError").textContent=err.message;}}
document.addEventListener("DOMContentLoaded",boot);
})();