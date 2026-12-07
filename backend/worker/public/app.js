import { mountDesktop } from "./desktop.js";
import { mountMobile } from "./mobile.js";
const $ = id => document.getElementById(id);
const state = { token: sessionStorage.getItem("hpsa_mail_token") || "", mailboxes: [], me: null, folder: "inbox", thread: null, threads: [], mode: null };
let registering = false;
export function esc(value) { return String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
export function dateLabel(value, withTime=false) { if (!value) return ""; const d=new Date(value); return Number.isNaN(d.getTime())?"":d.toLocaleString(undefined, withTime ? {month:"short",day:"numeric",year:"numeric",hour:"numeric",minute:"2-digit"} : {month:"short",day:"numeric"}); }
export async function api(path, options={}) {
 const headers=new Headers(options.headers||{}); headers.set("Accept","application/json");
 if(state.token) headers.set("Authorization","Bearer "+state.token);
 if(options.body && !(options.body instanceof FormData)) headers.set("Content-Type","application/json");
 const response=await fetch(path,{...options,headers});
 const type=response.headers.get("content-type")||"";
 const data=type.includes("application/json")?await response.json():await response.text();
 if(!response.ok) throw new Error(data?.error||"Request failed ("+response.status+")");
 return data;
}
export async function downloadAttachment(id,name) {
 const headers={Authorization:"Bearer "+state.token};
 const response=await fetch("/api/attachments/"+encodeURIComponent(id),{headers});
 if(!response.ok){let message="Attachment download failed";try{message=(await response.json()).error||message;}catch{}throw new Error(message);}
 const url=URL.createObjectURL(await response.blob());
 const a=document.createElement("a");a.href=url;a.download=name||"attachment";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function authMode(create) {
 registering=create; $("setup-wrap").hidden=!create;
 $("auth-submit").textContent=create?"Set up owner account":"Sign in";
 $("auth-toggle").textContent=create?"Sign in instead":"Owner setup";
 $("auth-hint").textContent=create?"Initialise the owner account once.":"Sign in with your HPSA Mail credentials.";
 $("password").autocomplete=create?"new-password":"current-password";
}
function showAuth(error="") { $("auth").hidden=false; $("app").hidden=true; $("auth-error").textContent=error; }
async function boot() {
 const me=await api("/api/me"), boxes=await api("/api/mailboxes");
 if(!boxes.length) throw new Error("No sender mailboxes are assigned to this account.");
 state.me=me;state.mailboxes=boxes;$("auth").hidden=true;$("app").hidden=false;await mountMode();
}
let modeCleanup=null;
async function mountMode() {
 const mobile=matchMedia("(max-width: 760px)").matches,next=mobile?"mobile":"desktop";
 if(state.mode===next&&modeCleanup)return;
 if(modeCleanup)modeCleanup();state.mode=next;
 const root=$("app-root");root.innerHTML="";modeCleanup=mobile?mountMobile(root,state):mountDesktop(root,state);
}
$("auth-form").addEventListener("submit",async e=>{
 e.preventDefault();$("auth-error").textContent="";$("auth-submit").disabled=true;
 try{const payload={email:$("email").value.trim(),password:$("password").value};if(registering)payload.setupKey=$("setup-key").value;
 const result=await api(registering?"/api/auth/register":"/api/auth/login",{method:"POST",body:JSON.stringify(payload)});
 state.token=result.token;sessionStorage.setItem("hpsa_mail_token",state.token);await boot();
 }catch(error){showAuth(error.message);}finally{$("auth-submit").disabled=false;}
});
$("auth-toggle").addEventListener("click",()=>authMode(!registering));
window.addEventListener("resize",()=>{if(!$("app").hidden)mountMode();});
authMode(false);
if(state.token)boot().catch(error=>{state.token="";sessionStorage.removeItem("hpsa_mail_token");showAuth(error.message);});
else api("/api/auth/status").then(status=>authMode(!status.initialized)).catch(()=>authMode(false));
