import bcrypt from "bcryptjs";

const json = (data, status=200, headers={}) => new Response(JSON.stringify(data), {
  status, headers: {"content-type":"application/json; charset=utf-8","cache-control":"no-store",...headers}
});
const now = () => new Date().toISOString().replace("T"," ").slice(0,19);
const clean = (v,n=200) => String(v ?? "").trim().slice(0,n);
const sha = async s => [...new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s)))].map(x=>x.toString(16).padStart(2,"0")).join("");
const b64u = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/=/g,"").replace(/\+/g,"-").replace(/\//g,"_");
const unb64u = s => Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/")+"=".repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));
async function hmac(secret, value) {
  const k=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  return b64u(await crypto.subtle.sign("HMAC",k,new TextEncoder().encode(value)));
}
async function cookieUser(req,env) {
  const raw=(req.headers.get("Cookie")||"").split(";").map(x=>x.trim()).find(x=>x.startsWith("MNXSESS="))?.slice(8);
  if(!raw) return null;
  const [payload,sig]=raw.split(".");
  if(!payload||!sig||!env.SESSION_SECRET) return null;
  if(await hmac(env.SESSION_SECRET,payload)!==sig) return null;
  try { const d=JSON.parse(new TextDecoder().decode(unb64u(payload))); if(d.exp<Date.now())return null; return d; } catch{return null;}
}
const cookie = async (user,env) => {
  const payload=b64u(new TextEncoder().encode(JSON.stringify({uid:user.id,exp:Date.now()+86400000})));
  return `MNXSESS=${payload}.${await hmac(env.SESSION_SECRET,payload)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=86400`;
};
let oauthCache = { token: "", exp: 0 };
const pemBytes = pem => Uint8Array.from(atob(pem.replace(/-----[^-]+-----/g,"").replace(/\s/g,"")),c=>c.charCodeAt(0));
async function firebaseToken(env) {
 if(oauthCache.token && oauthCache.exp>Date.now()+60000) return oauthCache.token;
 if(!env.FIREBASE_SERVICE_ACCOUNT_JSON) throw Error("FIREBASE_SERVICE_ACCOUNT_JSON secret eksik");
 const sa=JSON.parse(env.FIREBASE_SERVICE_ACCOUNT_JSON), now=Math.floor(Date.now()/1000);
 const enc=o=>b64u(new TextEncoder().encode(JSON.stringify(o)));
 const head=enc({alg:"RS256",typ:"JWT"}), claim=enc({iss:sa.client_email,scope:"https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email",aud:sa.token_uri,iat:now,exp:now+3600});
 const unsigned=head+"."+claim;
 const key=await crypto.subtle.importKey("pkcs8",pemBytes(sa.private_key),{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["sign"]);
 const sig=await crypto.subtle.sign("RSASSA-PKCS1-v1_5",key,new TextEncoder().encode(unsigned));
 const assertion=unsigned+"."+b64u(sig);
 const r=await fetch(sa.token_uri,{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:new URLSearchParams({grant_type:"urn:ietf:params:oauth:grant-type:jwt-bearer",assertion})});
 const j=await r.json(); if(!r.ok||!j.access_token) throw Error("Firebase OAuth token alınamadı");
 oauthCache={token:j.access_token,exp:Date.now()+Number(j.expires_in||3600)*1000}; return oauthCache.token;
}
async function db(env,path,method="GET",value) {
 if(!env.FIREBASE_DATABASE_URL) throw Error("FIREBASE_DATABASE_URL secret eksik");
 const url=env.FIREBASE_DATABASE_URL.replace(/\/+$/,"")+"/"+path.replace(/^\/+/,"")+".json";
 const token=await firebaseToken(env);
 const r=await fetch(url,{method,headers:{"content-type":"application/json","authorization":"Bearer "+token},body:value===undefined?undefined:JSON.stringify(value)});
 const t=await r.text(); if(!r.ok) throw Error("Firebase HTTP "+r.status);
 return t==="null"||!t?null:JSON.parse(t);
}
const get=(e,p)=>db(e,p);
const put=(e,p,v)=>db(e,p,"PUT",v);
const patch=(e,p,v)=>db(e,p,"PATCH",v);
const del=(e,p)=>db(e,p,"DELETE");
const keyId=async k=>sha(String(k).trim().toUpperCase());
async function log(env,type,detail,actor="system"){
 const id=crypto.randomUUID().replace(/-/g,"").slice(0,16);
 await put(env,`menex/logs/${id}`,{id,type,detail:clean(detail,500),actor,created_at:now(),timestamp:Date.now()/1000|0});
}
const perms = role => role==="owner"
 ? {view_users:true,view_logs:true,create_keys:true,manage_keys:true,manage_users:true,manage_settings:true,manage_api:true,delete_key:true}
 : role==="admin" ? {view_users:true,view_logs:true,create_keys:true,manage_keys:true,manage_users:false,manage_settings:true,manage_api:false,delete_key:false}
 : {view_users:false,view_logs:false,create_keys:true,manage_keys:false,manage_users:false,manage_settings:false,manage_api:false,delete_key:false};
const pub = u => {const x={...u};delete x.password_hash;delete x.password;return x;};
async function findUser(env,name){
 const users=await get(env,"menex/users")||{};
 for(const [id,u] of Object.entries(users)) if((u.username||"").toLowerCase()===name.toLowerCase()) return {...u,id};
 return null;
}
async function luaConnect(inb,env){
 const settings=await get(env,"menex/settings")||{};
 const key=String(inb.user_key||inb.key||"").trim().toUpperCase(), hwid=String(inb.hwid||"").trim();
 if(settings.kill_switch) return json({status:"error",message:"KILLED"});
 if(!key||key.length>256||hwid.length>256) return json({status:"error",message:"INVALID"});
 const id=await keyId(key), lic=await get(env,`menex/licenses/${id}`);
 if(!lic) return json({status:"error",message:"INVALID"});
 if(lic.is_banned) return json({status:"error",message:"BANNED"});
 if(lic.frozen) return json({status:"error",message:"FROZEN"});
 if(lic.expires_at && Date.parse(lic.expires_at.replace(" ","T")+"Z")<=Date.now()) return json({status:"error",message:"EXPIRED"});
 if(lic.is_active===false) return json({status:"error",message:"INACTIVE"});
 const devices=Array.isArray(lic.devices)?lic.devices:[], lock=!!settings.hwid_lock;
 const max=Math.max(1,Number(lic.device_limit||lic.max_devices||1));
 if(lock&&!hwid) return json({status:"error",message:"INVALID"});
 const known=hwid&&devices.includes(hwid);
 if(lock&&!known&&devices.length>=max) return json({status:"error",message:"DEVICE_LIMIT_REACHED"});
 if(hwid&&!known) devices.push(hwid);
 const history=Array.isArray(lic.device_history)?lic.device_history:[];
 if(hwid&&!known) history.push({hwid,added_at:now()});
 await patch(env,`menex/licenses/${id}`,{devices:devices.slice(-100),device_history:history.slice(-100),usage_count:Number(lic.usage_count||0)+1,is_active:true,last_seen:now(),last_used:now(),...(hwid?{last_hwid:hwid}:{})});
 return json({status:"success"});
}
async function panel(req,env,inb){
 const act=clean(inb.act||inb.action,64);
 if(act==="login"){
  const username=clean(inb.username,40), pw=String(inb.pw||inb.password||"");
  let u=await findUser(env,username);
  if(!u && env.MENEX_OWNER_USERNAME && env.MENEX_OWNER_PASSWORD &&
    username.toLowerCase()===env.MENEX_OWNER_USERNAME.toLowerCase() && pw===env.MENEX_OWNER_PASSWORD){
    u={id:"owner",username:env.MENEX_OWNER_USERNAME,display_name:"MENEX OWNER",role:"owner",password_hash:await bcrypt.hash(pw,12),created_at:now(),disabled:false};
    await put(env,"menex/users/owner",u);
  }
  if(!u||u.disabled||!u.password_hash||!await bcrypt.compare(pw,u.password_hash)) return json({ok:false,err:"Kullanıcı adı veya şifre hatalı"},401);
  return json({ok:true,user:pub(u),permissions:perms(u.role),csrf:"worker-csrf"}).then(async r=>{
    const h=new Headers(r.headers);h.append("Set-Cookie",await cookie(u,env));return new Response(r.body,{status:r.status,headers:h});
  });
 }
 const sess=await cookieUser(req,env);
 if(act==="check_session"){
  if(!sess)return json({ok:false,err:"Oturum yok"});
  const u=await get(env,`menex/users/${sess.uid}`); if(!u||u.disabled)return json({ok:false,err:"Oturum yok"});
  return json({ok:true,user:pub({...u,id:sess.uid}),permissions:perms(u.role),csrf:"worker-csrf"});
 }
 if(act==="logout") return json({ok:true},200,{"set-cookie":"MNXSESS=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0"});
 if(!sess)return json({ok:false,err:"Oturum yok"},401);
 const u0=await get(env,`menex/users/${sess.uid}`); if(!u0||u0.disabled)return json({ok:false,err:"Oturum yok"},401);
 const u={...u0,id:sess.uid}, role=u.role||"reseller", p=perms(role), owner=role==="owner";
 const requireOwner=()=>{if(!owner)throw Object.assign(Error("Owner yetkisi gerekli"),{status:403});};
 if(act==="list"){
  const all=await get(env,"menex/licenses")||{}, rows=[];
  for(const [id,l] of Object.entries(all)){if(!l||(role==="reseller"&&l.owner_user!==u.username))continue;
   const exp=l.expires_at?Date.parse(l.expires_at.replace(" ","T")+"Z"):null;
   rows.push({...l,id,expired:!!exp&&exp<=Date.now(),days_left:exp?Math.ceil((exp-Date.now())/86400000):null,devices:Array.isArray(l.devices)?l.devices:[],device_history:l.device_history||[],max_devices:l.max_devices||l.device_limit||1});
  }
  return json({ok:true,licenses:rows,settings:await get(env,"menex/settings")||{},user:pub(u),permissions:p});
 }
 if(act==="logs"){if(!p.view_logs)return json({ok:false,err:"Yetki yok"},403);const l=Object.values(await get(env,"menex/logs")||{}).sort((a,b)=>(b.timestamp||0)-(a.timestamp||0));return json({ok:true,logs:l.slice(0,500)});}
 if(act==="create"){
  if(!p.create_keys)return json({ok:false,err:"Yetki yok"},403);
  const qty=Math.min(100,Math.max(1,Number(inb.qty||inb.count||1))),days=Math.max(0,Number(inb.days??30)),batch={},created=[];
  for(let i=0;i<qty;i++){const custom=String(inb.custom_key||"").trim().toUpperCase();const key=custom&&i===0?custom:`MNX-${crypto.randomUUID().slice(0,6).toUpperCase()}-${crypto.randomUUID().slice(0,6).toUpperCase()}-${crypto.randomUUID().slice(0,6).toUpperCase()}`;
   const limit=Math.max(1,Number(inb.max_devices||inb.device_limit||1)),lic={key,owner_user:u.username,created_at:now(),expires_at:days?new Date(Date.now()+days*86400000).toISOString().replace("T"," ").slice(0,19):null,is_active:true,is_banned:false,frozen:false,devices:[],device_limit:limit,max_devices:limit,usage_count:0,note:clean(inb.note,200)};
   batch[await keyId(key)]=lic;created.push(lic);
  }
  await patch(env,"menex/licenses",batch);await log(env,"key_created",`${created.length} key oluşturuldu`,u.username);return json({ok:true,licenses:created,keys:created.map(x=>x.key)});
 }
 if(["delete","ban","unban","freeze","unfreeze","extend","activate","deactivate"].includes(act)){
  if(!p.manage_keys)return json({ok:false,err:"Yetki yok"},403);
  const id=await keyId(inb.key),lic=await get(env,`menex/licenses/${id}`);if(!lic)return json({ok:false,err:"Key bulunamadı"});
  if(act==="delete")await del(env,`menex/licenses/${id}`);
  else {const v={ban:{is_banned:true},unban:{is_banned:false},freeze:{frozen:true},unfreeze:{frozen:false},activate:{is_active:true},deactivate:{is_active:false}}[act]||{};
   if(act==="extend"){const base=Math.max(Date.now(),lic.expires_at?Date.parse(lic.expires_at.replace(" ","T")+"Z")||0:0);v.expires_at=new Date(base+Math.max(1,Math.min(3650,Number(inb.days||1)))*86400000).toISOString().replace("T"," ").slice(0,19);}
   await patch(env,`menex/licenses/${id}`,v);
  } await log(env,"key_"+act,String(inb.key),u.username);return json({ok:true});
 }
 if(act==="users_list"){if(!p.view_users)return json({ok:false,err:"Yetki yok"},403);const users=await get(env,"menex/users")||{};return json({ok:true,users:Object.entries(users).map(([id,x])=>pub({...x,id}))});}
 if(act==="users_create"){requireOwner();const username=clean(inb.username,40),pw=String(inb.password||"");if(!/^[a-zA-Z0-9_.-]{3,40}$/.test(username)||pw.length<10)return json({ok:false,err:"Kullanıcı adı veya şifre geçersiz"});if(await findUser(env,username))return json({ok:false,err:"Kullanıcı zaten var"});const id=crypto.randomUUID().replace(/-/g,"").slice(0,20),role=["admin","reseller"].includes(inb.role)?inb.role:"reseller",nu={username,display_name:clean(inb.display_name||username,80),role,password_hash:await bcrypt.hash(pw,12),created_at:now(),disabled:false,key_quota:Number(inb.key_quota||inb.quota||0),quota:Number(inb.key_quota||inb.quota||0),active:true,locked:false,note:clean(inb.note,200)};await put(env,`menex/users/${id}`,nu);await log(env,"user_created",username,u.username);return json({ok:true,user:pub({...nu,id})});}
 if(act==="users_update"){requireOwner();const id=clean(inb.id,80),t=await get(env,`menex/users/${id}`);if(!t)return json({ok:false,err:"Kullanıcı bulunamadı"});const v={display_name:clean(inb.display_name??t.display_name,80)};if(["admin","reseller"].includes(inb.role))v.role=inb.role;if(inb.key_quota!==undefined||inb.quota!==undefined)v.quota=v.key_quota=Number(inb.key_quota??inb.quota);if(inb.note!==undefined)v.note=clean(inb.note,200);if(inb.active!==undefined){v.active=!!inb.active;v.disabled=!inb.active;}if(inb.disabled!==undefined)v.disabled=!!inb.disabled;await patch(env,`menex/users/${id}`,v);return json({ok:true});}
 if(act==="users_delete"){requireOwner();const id=clean(inb.id,80);if(id===u.id)return json({ok:false,err:"Kendi hesabını silemez"});await del(env,`menex/users/${id}`);return json({ok:true});}
 if(act==="users_password"){requireOwner();const pw=String(inb.password||"");if(pw.length<10)return json({ok:false,err:"Şifre en az 10 karakter olmalı"});await patch(env,`menex/users/${clean(inb.id,80)}`,{password_hash:await bcrypt.hash(pw,12)});return json({ok:true});}
 if(act==="set_kill"||act==="set_hwidlock"){requireOwner();const field=act==="set_kill"?"kill_switch":"hwid_lock";await patch(env,"menex/settings",{[field]:!!inb.enabled});return json({ok:true});}
 if(act==="change_pw"){const cur=String(inb.current||""),nw=String(inb.new||"");if(nw.length<10||!await bcrypt.compare(cur,u.password_hash||""))return json({ok:false,err:"Mevcut şifre yanlış veya yeni şifre zayıf"});await patch(env,`menex/users/${u.id}`,{password_hash:await bcrypt.hash(nw,12)});return json({ok:true});}
 if(act==="set_feedback"){requireOwner();await patch(env,"menex/settings",{feedback_bot_token:clean(inb.bot_token,256),feedback_chat_id:clean(inb.chat_id,100),feedback_brand:clean(inb.brand||"MENEX",80),feedback_maker:clean(inb.maker||"@wxstmenex",80),feedback_token:clean(inb.token,256)});return json({ok:true});}
 if(act==="api_key_rotate"){requireOwner();const secret=crypto.randomUUID()+crypto.randomUUID();await patch(env,"menex/settings",{api_key_hash:await sha(secret),api_key_custom:true});return json({ok:true,api_key:secret});}
 if(act==="ai_clear"){requireOwner();await put(env,"menex/ai_history",{});return json({ok:true});}
 if(act==="ai_command"){if(!env.MENEX_AI_ENDPOINT||!env.MENEX_AI_KEY)return json({ok:false,err:"AI henüz yapılandırılmadı"});const r=await fetch(env.MENEX_AI_ENDPOINT,{method:"POST",headers:{"content-type":"application/json","authorization":`Bearer ${env.MENEX_AI_KEY}`},body:JSON.stringify({model:env.MENEX_AI_MODEL||"nvidia/nemotron-3-super-120b-a12b",messages:[{role:"system",content:"Sen MENEX KEY yardımcı asistanısın. Güvenli, kısa ve Türkçe yanıt ver."},{role:"user",content:clean(inb.text,4000)}],max_tokens:2048,temperature:.3,stream:false})});const j=await r.json().catch(()=>({}));if(!r.ok)return json({ok:false,err:`AI isteği başarısız (HTTP ${r.status})`});const answer=j.choices?.[0]?.message?.content||"Yanıt alınamadı";return json({ok:true,reply:typeof answer==="string"?answer:JSON.stringify(answer),response:typeof answer==="string"?answer:JSON.stringify(answer)});}
 return json({ok:false,err:"Bilinmeyen işlem"},400);
}

// Browser Origin allowlist. MENEX_ALLOWED_ORIGINS accepts comma-separated
// exact origins, e.g. https://benomproje.workers.dev,https://panel.example.com
function allowedOrigins(env) {
 const raw = String(env.MENEX_ALLOWED_ORIGINS || "");
 return new Set(raw.split(",").map(x => x.trim()).filter(Boolean).map(value => {
  try { return new URL(value).origin; } catch { return ""; }
 }).filter(Boolean));
}
function originCheck(req, env) {
 const origin = req.headers.get("Origin");
 // Lua/native clients normally do not send Origin; allow those requests.
 if (!origin) return { allowed: true, origin: null };
 let normalized;
 try { normalized = new URL(origin).origin; } catch { return { allowed: false, origin: null }; }
 return { allowed: allowedOrigins(env).has(normalized), origin: normalized };
}
function corsResponse(response, origin) {
 if (!origin) return response;
 const headers = new Headers(response.headers);
 headers.set("Access-Control-Allow-Origin", origin);
 headers.set("Access-Control-Allow-Credentials", "true");
 headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
 headers.set("Access-Control-Allow-Headers", "Content-Type, X-Requested-With");
 headers.append("Vary", "Origin");
 return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
export default {
 async fetch(req,env,ctx){
  const url=new URL(req.url);
  const isApi=url.pathname==="/api"||url.pathname==="/api/";
  const isConnect=url.pathname==="/connect"||url.pathname==="/connect/";
  if(isApi||isConnect){
   const check=originCheck(req,env);
   if(!check.allowed) return json({ok:false,status:"error",err:"ORIGIN_NOT_ALLOWED",message:"ORIGIN_NOT_ALLOWED"},403);
   if(req.method==="OPTIONS"){
    if(!check.origin) return new Response(null,{status:204});
    return corsResponse(new Response(null,{status:204}),check.origin);
   }
   let response;
   if(isConnect){
    if(req.method!=="POST") response=json({status:"error",message:"METHOD_NOT_ALLOWED"},405);
    else {
     let b={};try{const raw=await req.text();try{b=JSON.parse(raw)}catch{b=Object.fromEntries(new URLSearchParams(raw));}}catch{}
     if((b.action||"check_license")!=="check_license") response=json({status:"error",message:"INVALID"});
     else { try { response=await luaConnect(b,env); } catch(e) { response=json({status:"error",message:"SERVER_ERROR"},500); } }
    }
    return corsResponse(response,check.origin);
   }
   if(req.method!=="POST") response=json({ok:false,err:"Method not allowed"},405);
   else {
    let b={};try{b=await req.json()}catch{return corsResponse(json({ok:false,err:"Geçersiz JSON"},400),check.origin);}
    try{response=await panel(req,env,b)}catch(e){response=json({ok:false,err:e.message||"Sunucu hatası"},e.status||500);}
   }
   return corsResponse(response,check.origin);
  }
  return env.ASSETS.fetch(req);
 }
};
