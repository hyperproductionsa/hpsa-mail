(() => {
"use strict";
const API="/api", TOKEN_KEY="hpsa_mail_token";
let token=localStorage.getItem(TOKEN_KEY)||"", mailboxId="", mailboxes=[], folder="inbox", searchTerm="", activeThreadId="", currentThread=null;
const $=(s,r=document)=>r.querySelector(s), $$=(s,r=document)=>Array.from(r.querySelectorAll(s));
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const parseJson=(v,fallback=[])=>{try{return typeof v==="string"?JSON.parse(v):v??fallback}catch{return fallback}};
const date=v=>{if(!v)return "";const d=new Date(v);if(Number.isNaN(d.getTime()))return "";return d.toDateString()===new Date().toDateString()?d.toLocaleTimeString([],{hour:"numeric",minute:"2-digit"}):d.toLocaleDateString([],{month:"short",day:"numeric"});};
async function request(path,options={}){const headers=new Headers(options.headers||{});if(token)headers.set("Authorization","Bearer "+token);if(options.body&&!(options.body instanceof FormData))headers.set("Content-Type","application/json");const response=await fetch(API+path,{...options,headers});const type=response.headers.get("content-type")||"";const data=type.includes("application/json")?await response.json():await response.text();if(!response.ok)throw new Error(data?.error||"Request failed ("+response.status+")");return data;}
function notify(message,error=false){let node=$("#hpsaNotice");if(!node){node=document.createElement("div");node.id="hpsaNotice";document.body.append(node);}node.textContent=message;node.style.background=error?"#8b1e1e":"#202124";clearTimeout(node._timer);node._timer=setTimeout(()=>node.remove(),4000);}
function buildDialogs(){
 const auth=document.createElement("div");auth.id="hpsaAuth";auth.innerHTML='<div class="panel"><h1 class="text-2xl font-semibold text-gray-900 mb-2">HPSA Mail</h1><p class="text-sm text-gray-600 mb-6">Sign in to your mailbox</p><form id="hpsaLogin"><label class="text-sm" for="hpsaEmail">Email address</label><input id="hpsaEmail" type="email" autocomplete="username" required><label class="text-sm" for="hpsaPassword">Password</label><input id="hpsaPassword" type="password" autocomplete="current-password" required><p id="hpsaLoginError" class="text-sm text-red-700 mb-3" role="alert"></p><button class="primary w-full" type="submit">Sign in</button></form></div>';document.body.append(auth);
 const thread=document.createElement("div");thread.id="hpsaThread";thread.innerHTML='<div class="panel"><div class="flex items-center justify-between p-4 sticky top-0 bg-white border-b z-10"><button id="threadBack" type="button">← Back</button><div class="flex gap-3"><button id="threadArchive" type="button">Archive</button><button id="threadTrash" type="button">Delete</button></div></div><div id="threadContent"></div></div>';document.body.append(thread);
 const compose=document.createElement("div");compose.id="hpsaCompose";compose.innerHTML='<div class="panel"><div class="flex justify-between items-center bg-[#f2f6fc] p-4"><strong id="composeTitle">New message</strong><button id="composeClose" type="button" aria-label="Close">✕</button></div><form id="composeForm"><input id="composeTo" type="text" placeholder="To" required><input id="composeCc" type="text" placeholder="Cc (optional)"><input id="composeSubject" placeholder="Subject"><textarea id="composeBody" placeholder="Write your message…"></textarea><div class="flex justify-between items-center p-4"><span id="composeError" class="text-sm text-red-700"></span><button class="primary" type="submit">Send</button></div></form></div>';document.body.append(compose);
 $("#hpsaLogin").addEventListener("submit",login);
 $("#threadBack").onclick=()=>thread.style.display="none";
 $("#threadArchive").onclick=()=>updateActive({isArchived:true});
 $("#threadTrash").onclick=()=>updateActive({isTrashed:true});
 $("#composeClose").onclick=()=>compose.style.display="none";
 $("#composeForm").addEventListener("submit",send);
 [thread,compose].forEach(d=>d.addEventListener("click",e=>{if(e.target===d)d.style.display="none";}));
}
async function login(e){e.preventDefault();const button=$("#hpsaLogin button");button.disabled=true;button.textContent="Signing in…";$("#hpsaLoginError").textContent="";try{const result=await request("/auth/login",{method:"POST",body:JSON.stringify({email:$("#hpsaEmail").value.trim(),password:$("#hpsaPassword").value})});token=result.token;localStorage.setItem(TOKEN_KEY,token);$("#hpsaAuth").style.display="none";await initialise();}catch(error){$("#hpsaLoginError").textContent=error.message;}finally{button.disabled=false;button.textContent="Sign in";}}
async function initialise(){
 const [user,boxes]=await Promise.all([request("/me"),request("/mailboxes")]);
 mailboxes=boxes;if(!boxes.length)throw new Error("No mailboxes are configured for this account.");mailboxId="";
 document.body.dataset.mailUser=user.email||"";
 const logo=$('header img[alt="HPSA Mail"]');if(logo){logo.src="/GoogleMail.png";logo.alt="HPSA Mail";}
 addMailboxPicker();
 const search=$("#mailSearch");if(search){search.addEventListener("input",()=>{clearTimeout(search._timer);search._timer=setTimeout(()=>{searchTerm=search.value.trim();loadMessages();},300);});search.addEventListener("keydown",e=>{if(e.key==="Enter"){clearTimeout(search._timer);searchTerm=search.value.trim();loadMessages();}});}
 $$("button").filter(b=>b.textContent.trim()==="Compose").forEach(b=>b.addEventListener("click",openCompose));
 $$("a[data-folder]").forEach(a=>a.addEventListener("click",e=>{e.preventDefault();setFolder(a.dataset.folder);if(window.innerWidth<768)$("#overlay")?.classList.add("hidden");}));
 const folderMap={Inbox:"inbox",Starred:"starred",Sent:"sent",Drafts:"drafts",Important:"important",Archived:"archive",Spam:"spam",Trash:"trash"};
 $$("aside a").forEach(a=>{const label=a.textContent.trim().replace(/\s+/g," ");const key=folderMap[label];if(key){a.dataset.folder=key;a.addEventListener("click",e=>{e.preventDefault();setFolder(key);});}});
 const refresh=$("section.flex-1.overflow-y-auto button").find(b=>b.querySelector(".fa-sync-alt"));if(refresh)refresh.addEventListener("click",loadMessages);
 const more=$("#moreBtn");more?.addEventListener("click",()=>{const content=$("#moreContent"),icon=$("#moreIcon"),label=$("#moreText");content?.classList.toggle("hidden");icon?.classList.toggle("rotate-180");if(label)label.textContent=label.textContent==="More"?"Less":"More";});
 const mobileCompose=$(".md\\:hidden.fixed.bottom-16 button");if(mobileCompose)mobileCompose.addEventListener("click",openCompose);
 const menu=$("#menuBtn"), sidebar=$("aside"), overlay=$("#overlay");
 menu?.addEventListener("click",()=>{if(window.innerWidth>=768){const collapsed=sidebar?.classList.contains("md:flex");if(collapsed){sidebar.classList.add("hidden");sidebar.classList.remove("md:flex");}else{sidebar?.classList.remove("hidden");sidebar?.classList.add("md:flex");}}else{sidebar?.classList.remove("hidden","md:flex");sidebar?.classList.add("fixed","inset-y-0","left-0","z-50","w-64","shadow-xl");overlay?.classList.remove("hidden");}});
 overlay?.addEventListener("click",()=>{overlay.classList.add("hidden");sidebar?.classList.add("hidden","md:flex");sidebar?.classList.remove("fixed","inset-y-0","left-0","z-50","w-64","shadow-xl");});
 window.addEventListener("keydown",e=>{if(e.key==="Escape"){$("#hpsaThread").style.display="none";$("#hpsaCompose").style.display="none";}});
 await loadMessages();
}
function addMailboxPicker(){const header=$("header");if(!header)return;const right=$("#mailboxPickerHost");if(!right)return;const select=document.createElement("select");select.id="hpsaMailboxSelect";select.setAttribute("aria-label","Choose mailbox");select.innerHTML='<option value="">All mailboxes</option>'+mailboxes.map(b=>'<option value="'+esc(b.id)+'">'+esc(b.email)+'</option>').join("");select.value=mailboxId;select.addEventListener("change",()=>{mailboxId=select.value;loadMessages();});right.prepend(select);}
function setFolder(next){folder=next;$$("aside a[data-folder],nav a[data-folder]").forEach(a=>{const active=a.dataset.folder===folder;a.classList.toggle("bg-blue-200",active);a.classList.toggle("text-blue-600",active);});loadMessages();}
function listHost(){return $("#hpsaThreadList");}
function renderMessages(threads){
 const host=listHost();if(!host)return;host.replaceChildren();
 if(!threads.length){const empty=document.createElement("div");empty.className="empty";empty.textContent=searchTerm?"No emails match this search.":"This folder is empty.";host.append(empty);$("#messageRange")?.replaceChildren();return;}
 threads.forEach(t=>{
  const row=document.createElement("div");row.className="hpsa-row"+(Number(t.is_read)?"":" unread");row.dataset.threadId=t.id;
  const star=document.createElement("button");star.type="button";star.className="star"+(Number(t.is_starred)?" active":"");star.setAttribute("aria-label",Number(t.is_starred)?"Unstar":"Star");star.textContent=Number(t.is_starred)?"★":"☆";
  const sender=document.createElement("span");sender.className="sender";sender.textContent=t.participants||"Unknown sender";
  const summary=document.createElement("div");summary.className="summary";summary.textContent=(t.subject||"(no subject)")+" — "+(t.snippet||"");
  const when=document.createElement("span");when.className="when";when.textContent=date(t.last_message_at);
  row.append(star,sender,summary,when);
  star.addEventListener("click",async e=>{e.stopPropagation();try{await request("/threads/"+encodeURIComponent(t.id),{method:"PATCH",body:JSON.stringify({isStarred:!Number(t.is_starred)})});t.is_starred=Number(t.is_starred)?0:1;star.classList.toggle("active",!!Number(t.is_starred));star.textContent=Number(t.is_starred)?"★":"☆";}catch(error){notify(error.message,true);}});
  row.addEventListener("click",()=>openThread(t.id));host.append(row);
 });
 const range=$("#messageRange");if(range)range.textContent="1–"+threads.length;
}
async function loadMessages(){
 if(!mailboxId)return;
 try{
  if(folder==="drafts"){const drafts=await request("/drafts?mailboxId="+encodeURIComponent(mailboxId));renderMessages(drafts.map(d=>({id:d.id,subject:d.subject,snippet:d.body_text,last_message_at:d.updated_at,is_read:1,is_starred:0,participants:parseJson(d.to_json).join(", ")})));return;}
  const params=new URLSearchParams({folder,mailboxId,limit:"50"});if(searchTerm)params.set("q",searchTerm);
  const result=await request("/threads?"+params.toString());renderMessages(result.threads||[]);
 }catch(error){notify(error.message,true);if(/Authentication required|token/i.test(error.message)){localStorage.removeItem(TOKEN_KEY);token="";$("#hpsaAuth").style.display="flex";}}
}
function safeEmailDocument(html){return '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font:14px Arial,sans-serif;color:#202124;overflow-wrap:anywhere;margin:12px}img{max-width:100%;height:auto}table{max-width:100%}pre{white-space:pre-wrap}</style></head><body>'+html+'</body></html>';}
function renderThread(result){
 const host=$("#threadContent");host.replaceChildren();currentThread=result;const title=document.createElement("h2");title.className="text-xl font-medium p-6";title.textContent=result.thread.subject||"(no subject)";host.append(title);
 (result.messages||[]).forEach(message=>{
  const meta=document.createElement("div");meta.className="meta";meta.textContent=(message.from_name||message.from_email||"Unknown sender")+" · "+(message.from_email||"")+" · "+date(message.sent_at||message.received_at);
  const body=document.createElement("div");body.className="message";
  if(message.body_html){const frame=document.createElement("iframe");frame.className="email-html";frame.setAttribute("sandbox","");frame.title="Email content";frame.srcdoc=safeEmailDocument(message.body_html);body.append(frame);}
  else body.textContent=message.body_text||"";
  host.append(meta,body);
  const files=parseJson(message.attachment_json,[]);
  if(Array.isArray(files)&&files.length){const wrap=document.createElement("div");wrap.className="px-5 pb-4";files.forEach(file=>{const link=document.createElement("a");link.href="#";link.className="attachment";link.textContent=file.name||"Attachment";link.addEventListener("click",e=>downloadAttachment(e,file));wrap.append(link);});host.append(wrap);}
 });
 const actions=document.createElement("div");actions.className="p-5 border-t flex gap-3";const reply=document.createElement("button");reply.className="border rounded-full px-5 py-2";reply.textContent="Reply";reply.onclick=()=>openCompose(true);actions.append(reply);host.append(actions);
}
async function openThread(id){activeThreadId=id;try{const result=await request("/threads/"+encodeURIComponent(id)+"?mailboxId="+encodeURIComponent(mailboxId));renderThread(result);$("#hpsaThread").style.display="flex";if(!Number(result.thread.is_read)){await request("/threads/"+encodeURIComponent(id),{method:"PATCH",body:JSON.stringify({isRead:true})});await loadMessages();}}catch(error){notify(error.message,true);}}
async function updateActive(change){if(!activeThreadId)return;try{await request("/threads/"+encodeURIComponent(activeThreadId),{method:"PATCH",body:JSON.stringify(change)});$("#hpsaThread").style.display="none";await loadMessages();}catch(error){notify(error.message,true);}}
function openCompose(reply=false){const form=$("#composeForm");form.reset();$("#composeError").textContent="";$("#composeTitle").textContent=reply?"Reply":"New message";form.dataset.threadId="";if(reply&&currentThread){const latest=currentThread.messages[currentThread.messages.length-1];const address=latest?.from_email||"";$("#composeTo").value=address;$("#composeSubject").value=/^re:/i.test(currentThread.thread.subject||"")?currentThread.thread.subject:"Re: "+(currentThread.thread.subject||"");form.dataset.threadId=currentThread.thread.id;}$("#hpsaCompose").style.display="flex";$("#composeTo").focus();}
function addresses(value){return value.split(/[;,]/).map(v=>v.trim()).filter(Boolean);}
async function send(e){e.preventDefault();const form=e.currentTarget,button=form.querySelector('button[type="submit"]');const to=addresses($("#composeTo").value),cc=addresses($("#composeCc").value);if(!to.length){$("#composeError").textContent="Add at least one recipient.";return;}button.disabled=true;button.textContent="Sending…";$("#composeError").textContent="";try{const sendMailboxId=mailboxId||(form.dataset.threadId&&currentThread?.thread?.mailbox_id)||mailboxes.find(b=>Number(b.is_primary))?.id||mailboxes[0]?.id;const payload={mailboxId:sendMailboxId,to,cc,subject:$("#composeSubject").value.trim(),bodyText:$("#composeBody").value};if(form.dataset.threadId)payload.threadId=form.dataset.threadId;await request("/send",{method:"POST",body:JSON.stringify(payload)});$("#hpsaCompose").style.display="none";form.reset();notify("Message accepted for delivery.");folder="sent";await loadMessages();}catch(error){$("#composeError").textContent=error.message;}finally{button.disabled=false;button.textContent="Send";}}
async function downloadAttachment(event,file){event.preventDefault();try{const response=await fetch(API+"/attachments/"+encodeURIComponent(file.id),{headers:{Authorization:"Bearer "+token}});if(!response.ok)throw new Error("Attachment could not be downloaded.");const blob=await response.blob(),url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=file.name||"attachment";a.click();URL.revokeObjectURL(url);}catch(error){notify(error.message,true);}}
async function boot(){buildDialogs();if(!token){$("#hpsaAuth").style.display="flex";return;}try{await request("/me");await initialise();}catch(error){localStorage.removeItem(TOKEN_KEY);token="";$("#hpsaAuth").style.display="flex";$("#hpsaLoginError").textContent=error.message;}}
document.addEventListener("DOMContentLoaded",boot);
})();