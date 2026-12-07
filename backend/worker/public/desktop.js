import { api, esc, dateLabel } from "./app.js";
const folders=[["inbox","Inbox","inbox"],["starred","Starred","star"],["important","Important","tag"],["sent","Sent","send"],["trash","Trash","trash"]];
const icon=(name,extra="")=>`<span class="ui-icon ${extra}" style="--icon:url(/icons/${name}.svg)" aria-hidden="true"></span>`;
export function mountDesktop(root,state) {
 root.innerHTML=`
 <header class="d-top"><div class="d-brand">HPSA <span>Mail</span></div><div class="d-top-right"><span>${esc(state.me.email)}</span><button class="d-plain" id="d-signout">Sign out</button></div></header>
 <div class="d-shell">
  <aside class="d-sidebar"><button class="d-compose" id="d-compose">${icon("plus")}<span>Compose</span></button><nav id="d-folders"></nav></aside>
  <section class="d-list"><div class="d-search"><input id="d-search" type="search" placeholder="Search in emails"></div><div id="d-threads"></div></section>
  <main class="d-reader" id="d-reader"><div class="d-empty">Select an email to read</div></main>
 </div>
 <section class="d-compose-view" id="d-compose-view" hidden></section>`;
 const $=id=>root.querySelector("#"+id);
 let selected=null, searchTimer=null;
 const drawFolders=()=>{$("d-folders").innerHTML=folders.map(([key,label,svg])=>`<button class="d-folder ${state.folder===key?"active":""}" data-folder="${key}">${icon(svg)}<span>${label}</span></button>`).join("");};
 async function load(){ $("d-threads").innerHTML='<p class="d-muted">Loading…</p>'; try{
  const data=await api("/api/threads?folder="+encodeURIComponent(state.folder)+"&q="+encodeURIComponent($("d-search").value.trim()));
  state.threads=data.threads||[];
  $("d-threads").innerHTML=state.threads.length?state.threads.map(t=>`<button class="d-thread ${!t.is_read?"unread":""} ${selected===t.id?"selected":""}" data-id="${esc(t.id)}"><span class="d-date">${esc(dateLabel(t.last_message_at))}</span><strong>${esc(t.participants||"Unknown sender")}</strong><b>${esc(t.subject||"(no subject)")}</b><small>${esc(t.snippet||"")}</small></button>`).join(""):'<p class="d-muted">No emails in this folder.</p>';
 }catch(e){$("d-threads").textContent=e.message;}}
 async function open(id){selected=id;$("d-reader").innerHTML='<div class="d-empty">Loading…</div>';try{
  const data=await api("/api/threads/"+encodeURIComponent(id)); const t=data.thread;
  $("d-reader").innerHTML=`<h1 class="d-subject">${esc(t.subject||"(no subject)")}</h1><div id="d-messages"></div>`;
  for(const m of data.messages||[]){const body=m.body_text||(m.body_html||"").replace(/<[^>]*>/g," ").replace(/\s+/g," ").trim();const article=document.createElement("article");article.className="d-message";article.innerHTML=`<div class="d-message-meta"><div><strong>${esc(m.from_name||m.from_email)}</strong><small>${esc(m.from_email||"")}</small></div><time>${esc(dateLabel(m.sent_at||m.received_at,true))}</time></div><div class="d-body"></div>`;article.querySelector(".d-body").textContent=body;$("d-messages").append(article);}
  await api("/api/threads/"+encodeURIComponent(id),{method:"PATCH",body:JSON.stringify({isRead:true})}).catch(()=>{});load();
 }catch(e){$("d-reader").textContent=e.message;}}
 function compose(){const view=$("d-compose-view");view.hidden=false;view.innerHTML=`<div class="d-compose-head"><h2>New message</h2><button class="d-plain" id="d-close">Close</button></div><label>From<select id="d-from">${state.mailboxes.map(m=>`<option value="${esc(m.id)}">${esc(m.name+" <"+m.email+">")}</option>`).join("")}</select></label><label>To<input id="d-to" placeholder="Recipients"></label><label>Cc<input id="d-cc"></label><label>Bcc<input id="d-bcc"></label><label>Subject<input id="d-subject"></label><label>Message<textarea id="d-body" rows="12"></textarea></label><p id="d-status"></p><div class="d-compose-actions"><button class="d-plain" id="d-cancel">Cancel</button><button class="d-send" id="d-send">Send</button></div>`;$("d-close").onclick=closeCompose;$("d-cancel").onclick=closeCompose;$("d-send").onclick=send;$("d-to").focus();}
 function closeCompose(){$("d-compose-view").hidden=true;}
 async function send(){const button=$("d-send");button.disabled=true;$("d-status").textContent="Sending…";const list=id=>$("d-"+id).value.split(/[;,]/).map(x=>x.trim()).filter(Boolean);try{await api("/api/send",{method:"POST",body:JSON.stringify({mailboxId:$("d-from").value,to:list("to"),cc:list("cc"),bcc:list("bcc"),subject:$("d-subject").value,bodyText:$("d-body").value})});$("d-status").textContent="Message sent.";setTimeout(()=>{closeCompose();state.folder="sent";drawFolders();load();},450);}catch(e){$("d-status").textContent=e.message;}finally{button.disabled=false;}}
 drawFolders();load();
 $("d-folders").addEventListener("click",e=>{const b=e.target.closest("[data-folder]");if(!b)return;state.folder=b.dataset.folder;selected=null;drawFolders();$("d-reader").innerHTML='<div class="d-empty">Select an email to read</div>';load();});
 $("d-threads").addEventListener("click",e=>{const b=e.target.closest("[data-id]");if(b)open(b.dataset.id);});
 $("d-search").addEventListener("input",()=>{clearTimeout(searchTimer);searchTimer=setTimeout(load,250);});
 $("d-compose").onclick=compose;
 $("d-signout").onclick=()=>{sessionStorage.removeItem("hpsa_mail_token");location.reload();};
 return ()=>clearTimeout(searchTimer);
}
