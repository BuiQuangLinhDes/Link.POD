async function botSettings(req,env){
  if(!await env.authorized(req))return new Response(null,{status:403});
  const key='_settings/telegram-bot';
  const previous=await env.store.get(key);
  const config=previous?await previous.json():{};
  if(req.method==='GET')return Response.json({chat:config.chat||''},{headers:{'cache-control':'no-store'}});
  if(req.method!=='PUT')return new Response(null,{status:405});
  const body=await req.json();
  const token=String(body.token||config.token||'').trim(), chat=String(body.chat||'').trim();
  if(!/^\d+:[\w-]{20,}$/.test(token)||!/^(-\d+|@[\w]{3,32})$/.test(chat))return new Response(null,{status:400});
  const info=await telegram(token,'getChat',{chat_id:chat});
  if(!info.ok||!['group','supergroup'].includes(info.result?.type))return new Response(null,{status:422});
  const savedLink=await env.store.get('_settings/note-group');
  const noteLink=savedLink?await savedLink.text():'';
  const slug=noteLink.split('/')[3];
  if(slug&&/^[a-z][a-z0-9_]+$/i.test(slug)&&!['joinchat','c'].includes(slug)&&slug.toLowerCase()!==String(info.result.username||'').toLowerCase())return new Response(null,{status:422});
  await env.store.put(key,JSON.stringify({token,chat,noteLink}));return new Response(null,{status:204});
}
async function telegram(token,method,body){
  const res=await fetch('https://api.telegram.org/bot'+token+'/'+method,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  return res.json();
}
async function submitNote(req,env){
  if(req.method!=='POST')return new Response(null,{status:405});
  const data=await req.json();
  if(typeof data.order!=='string'||!/^\d{1,32}$/.test(data.order)||!/^[-\da-f]{36}$/i.test(data.id)||typeof data.note!=='string'||!data.note.trim()||data.note.length>2000)return new Response(null,{status:400});
  const key='_notes/'+data.order+'/'+data.id;
  const previous=await env.store.get(key),old=previous?await previous.json():null;
  if(old&&old.note!==data.note)return new Response(null,{status:409});
  if(old?.state==='sent')return Response.json({state:'sent'});
  if(old?.state==='sending'&&Date.now()-old.time<60000)return Response.json({state:'pending'});
  const product=['Napkin','Romper','Poster','Ornaments','Other'].includes(data.product)?data.product:'Other';
  const entry={product,note:data.note,state:'sending',time:Date.now()};
  const stored=await env.store.put(key,JSON.stringify(entry),{onlyIf:previous?{etagMatches:previous.etag}:{etagDoesNotMatch:'*'}});
  if(!stored)return Response.json({state:'pending'});
  const saved=await env.store.get('_settings/telegram-bot');
  entry.state='unconfigured';
  if(saved){
    const {token,chat,noteLink=''}=await saved.json();
    const current=await env.store.get('_settings/note-group');
    if((current?await current.text():'')===noteLink)
    try{const result=await telegram(token,'sendMessage',{chat_id:chat,text:'📝 Có đơn cần sửa · '+product+'\nMã đơn: '+data.order+'\n\n'+data.note});entry.state=result.ok?'sent':'failed'}catch{entry.state='failed'}
  }
  await env.store.put(key,JSON.stringify(entry));
  return Response.json({state:entry.state});
}
const kinds=['Napkin','Romper','Poster','Ornaments','Other'];
async function readJSON(bucket,key){
  const record=await bucket.get(key);return record?record.json():{};
}
async function exchange(params){
  const r=await fetch('https://api.dropboxapi.com/oauth2/token',{method:'POST',body:new URLSearchParams(params)});
  if(!r.ok)throw Error();return r.json();
}
async function dropRoute(req,env,u){
  const db=env.store,settingsKey='_settings/drop-api',cfg=await readJSON(db,settingsKey);
  const redirect=u.origin+'/drop-callback';
  if(u.pathname==='/drop-settings'){
    if(!await env.authorized(req))return new Response(null,{status:403});
    if(req.method==='GET')return Response.json({paths:cfg.paths||{},app:cfg.app||'',connected:!!cfg.refresh},{headers:{'cache-control':'no-store'}});
    if(req.method!=='PUT')return new Response(null,{status:405});
    const {app,secret,paths,connect}=await req.json();
    if(!/^[\w-]{5,80}$/.test(app)||!paths||kinds.some(k=>typeof paths[k]!=='string'||paths[k]&&!/^\/[^\x00-\x1f]+$/.test(paths[k])))return new Response(null,{status:400});
    const next={app,secret:secret||(app===cfg.app?cfg.secret:''),paths,refresh:app===cfg.app?cfg.refresh:''};
    if(!next.secret)return new Response(null,{status:400});
    await db.put(settingsKey,JSON.stringify(next));
    if(!connect)return Response.json({ok:true});
    const state=crypto.randomUUID();await db.put('_oauth/'+state,JSON.stringify({app,time:Date.now()}));
    const query=new URLSearchParams({client_id:app,response_type:'code',redirect_uri:redirect,token_access_type:'offline',state,scope:'files.metadata.read sharing.read sharing.write'});
    return Response.json({url:'https://www.dropbox.com/oauth2/authorize?'+query});
  }
  if(u.pathname==='/drop-callback'){
    const state=u.searchParams.get('state')||'';
    if(!/^[a-f0-9-]{36}$/i.test(state))return new Response(null,{status:400});
    const sk='_oauth/'+state,flow=await readJSON(db,sk);
    if(flow.app!==cfg.app||!flow.time||Date.now()-flow.time>900000)return new Response('Phiên kết nối đã hết hạn.',{status:400});
    await db.delete(sk);
    const token=await exchange({grant_type:'authorization_code',client_id:cfg.app,client_secret:cfg.secret,code:u.searchParams.get('code')||'',redirect_uri:redirect});
    if(!token.refresh_token)throw Error();
    await db.put(settingsKey,JSON.stringify({...cfg,refresh:token.refresh_token}));
    return new Response('Đã kết nối Dropbox. Bạn có thể đóng tab này và quay lại trang quản trị.',{headers:{'content-type':'text/plain;charset=utf-8'}});
  }
  const order=u.pathname.slice('/dropbox/'.length),product=u.searchParams.get('product');
  if(!/^(?:\d{1,32}|[A-Za-z0-9_-]{1,64})$/.test(order)||!kinds.includes(product))return new Response(null,{status:400});
  const root=cfg.paths?.[product];if(!root||!cfg.refresh)return Response.json({links:[]});
  const token=await exchange({grant_type:'refresh_token',refresh_token:cfg.refresh,client_id:cfg.app,client_secret:cfg.secret});
  async function api(method,args){
    const r=await fetch('https://api.dropboxapi.com/2/'+method,{method:'POST',headers:{Authorization:'Bearer '+token.access_token,'Content-Type':'application/json'},body:JSON.stringify(args)});
    if(!r.ok)throw Error();return r.json();
  }
  let page=await api('files/search_v2',{query:order,options:{path:root,filename_only:numeric,max_results:100}});
  const matches=new Map(),numeric=/^\d{1,32}$/.test(order),exact=new RegExp('(^|[^0-9])'+order+'([^0-9]|$)');
  for(let i=0;;i++){
    for(const m of page.matches||[]){
      const item=m.metadata?.metadata;
      const relative=item?.path_lower?.startsWith(root.toLowerCase()+'/')?item.path_lower.slice(root.length+1):'';
      const nameMatches=item&&(numeric?exact.test(item.name):relative.includes(order.toLocaleLowerCase()));
      if(item?.path_lower?.startsWith(root.toLowerCase()+'/')&&nameMatches)matches.set(item.path_lower,item);
    }
    if(!page.has_more)break;
    if(i>=4)return Response.json({message:'Có quá nhiều kết quả Dropbox. Hãy thu hẹp thư mục sản phẩm trong quản trị.'});
    page=await api('files/search/continue_v2',{cursor:page.cursor});
  }
  const found=[...matches.values()],folders=found.filter(m=>m['.tag']==='folder'&&(numeric?m.name===order:m.path_lower.slice(root.length+1).toLocaleLowerCase().includes(order.toLocaleLowerCase())));
  let candidates=folders.length?folders:found;
  if(product!=='Napkin'){
    const pngs=new Map(found.filter(m=>m['.tag']==='file'&&/\.png$/i.test(m.name)).map(m=>[m.path_lower,m]));
    for(const folder of folders){
      let page=await api('files/list_folder',{path:folder.path_lower,recursive:true});
      while(true){
        for(const entry of page.entries)if(entry['.tag']==='file'&&/\.png$/i.test(entry.name))pngs.set(entry.path_lower,entry);
        if(!page.has_more)break;
        page=await api('files/list_folder/continue',{cursor:page.cursor});
      }
    }
    candidates=[...pngs.values()];
  }
  if(candidates.length>12)return Response.json({message:'Có quá nhiều file cùng mã. Hãy gom file vào thư mục mang tên mã đơn.'});
  const links=[];
  for(const item of candidates){
    const args={path:item.path_lower,direct_only:true};
    let list=await api('sharing/list_shared_links',args),url=list.links?.[0]?.url;
    if(!url){try{url=(await api('sharing/create_shared_link_with_settings',{path:item.path_lower})).url}
      catch{url=(await api('sharing/list_shared_links',args)).links?.[0]?.url;if(!url)throw Error()}}
    links.push({name:item.path_display||item.name,url});
  }
  return Response.json({links},{headers:{'cache-control':'no-store'}});
}
export async function integrations(req,env){const u=new URL(req.url),p=u.pathname;
if(p==='/drop-settings'||p==='/drop-callback'||p.startsWith('/dropbox/')){try{return await dropRoute(req,env,u)}catch{return new Response('Dropbox chưa hoàn tất yêu cầu.',{status:502})}}

if(p==='/bot-settings')return botSettings(req,env);
if(p==='/note')return submitNote(req,env);
if(p==='/group'||p==='/note-group'){
const groupKey=p==='/group'?'_settings/group':'_settings/note-group';
if(req.method==='PUT'){
if(!await env.authorized(req))return new Response(null,{status:403});
const link=(await req.text()).trim();
if(!/^https:\/\/t\.me\/(?:[a-zA-Z][a-zA-Z0-9_]{2,31}|\+[a-zA-Z0-9_-]+|joinchat\/[a-zA-Z0-9_-]+|c\/\d+\/\d+)(?:\/)?$/.test(link))return new Response(null,{status:400});
await env.store.put(groupKey,link);return new Response(null,{status:204})}
const item=await env.store.get(groupKey);return Response.json(item?await item.text():'',{headers:{'cache-control':'no-store'}})}
return new Response(null,{status:404});
}
