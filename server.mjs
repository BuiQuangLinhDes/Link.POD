import http from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {randomBytes,randomUUID} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {networkInterfaces} from 'node:os';
import {fileURLToPath} from 'node:url';
import {Readable} from 'node:stream';
import {classify} from './src/classify.mjs';
import {integrations} from './src/integrations.mjs';

const base=path.dirname(fileURLToPath(import.meta.url));
const data=path.resolve(process.env.LINKPOD_DATA||path.join(process.env.LOCALAPPDATA||base,'Link.POD'));
mkdirSync(data,{recursive:true,mode:0o700});
const db=new DatabaseSync(path.join(data,'settings.sqlite'));
db.exec('CREATE TABLE IF NOT EXISTS entries (key TEXT PRIMARY KEY,value TEXT NOT NULL,etag TEXT NOT NULL)');
const select=db.prepare('SELECT value,etag FROM entries WHERE key=?');
const write=db.prepare('INSERT OR REPLACE INTO entries VALUES(?,?,?)');
const store={
  get(k){const r=select.get(k);return r&&{etag:r.etag,text:()=>r.value,json:()=>JSON.parse(r.value)}},
  put(k,value,opts){const r=select.get(k),cond=opts?.onlyIf;
    if(cond&&(cond.etagMatches&&cond.etagMatches!==r?.etag||cond.etagDoesNotMatch==='*'&&r))return null;
    write.run(k,value,randomUUID());return true},
  delete(k){db.prepare('DELETE FROM entries WHERE key=?').run(k)}
};
if(!store.get('admin'))store.put('admin',randomBytes(32).toString('hex'));
const port=Number(process.env.PORT||8787),key=store.get('admin').text();
const categories=['Napkin','Romper','Poster','Ornaments','Other'];
const authorized=req=>req.headers.get('authorization')==='Bearer '+key;
const savedRoots=()=>store.get('roots')?.json()||{};
const rootList=product=>{const value=savedRoots()[product];return(Array.isArray(value)?value:[value]).filter(x=>typeof x==='string'&&x)};
const roots=()=>Object.fromEntries(categories.map(product=>[product,rootList(product)]));
const defaultTypes=['png','jpg'];
const searchTypes=()=>{const value=store.get('search-types')?.json();return Array.isArray(value)?value:defaultTypes};
const assets=new Map([['/',['page.html','text/html;charset=utf-8']],['/app.js',['app.js','text/javascript;charset=utf-8']],['/logo.png',['logo.png','image/png']],['/favicon.ico',['favicon.ico','image/x-icon']]]);
async function* walk(dir){
  for(const entry of await fs.readdir(dir,{withFileTypes:true})){
    const file=path.join(dir,entry.name);
    if(entry.isDirectory())yield* walk(file);
    else if(entry.isFile())yield file;
  }
}
function eligible(root,file,product,types){
  return classify(path.relative(path.dirname(root),file).split(path.sep).join('/'),product,types);
}
function matchesTerm(relative,term){
  return /^\d{1,32}$/.test(term)?false:relative.toLocaleLowerCase().includes(term.toLocaleLowerCase());
}
function isAllowedType(file,types){
  const ext=path.extname(file).slice(1).toLowerCase();
  return types.includes(ext==='jpeg'?'jpg':ext);
}
async function route(req){
  const u=new URL(req.url),p=u.pathname;
  if(assets.has(p)){const [name,type]=assets.get(p);return new Response(await fs.readFile(path.join(base,'src',name)),{headers:{'content-type':type}})}
  if(p==='/roots'){
    if(!authorized(req))return new Response(null,{status:403});
    if(req.method==='GET')return Response.json(roots());
    if(req.method!=='PUT')return new Response(null,{status:405});
    const values=await req.json(),next={};
    for(const product of categories){
      const dirs=(Array.isArray(values[product])?values[product]:[values[product]]).map(x=>typeof x==='string'?x.trim():'').filter(Boolean);
      if(dirs.length>2)return new Response('Mỗi sản phẩm được lưu tối đa hai thư mục.',{status:400});
      next[product]=[];
      for(const dir of dirs){
        try{if(!path.isAbsolute(dir)||!(await fs.stat(dir)).isDirectory())throw Error();next[product].push(await fs.realpath(dir))}
        catch{return new Response('Không mở được thư mục '+product,{status:400})}
      }
    }
    store.put('roots',JSON.stringify(next));return new Response(null,{status:204});
  }
  if(p==='/search-types'){
    if(!authorized(req))return new Response(null,{status:403});
    if(req.method==='GET')return Response.json(searchTypes());
    if(req.method!=='PUT')return new Response(null,{status:405});
    const values=await req.json();
    if(!Array.isArray(values)||!values.length||values.some(x=>!['png','jpg','webp'].includes(x)))return new Response(null,{status:400});
    const next=[...new Set(values)];store.put('search-types',JSON.stringify(next));return new Response(null,{status:204});
  }
  const lookup=p.match(/^\/(find|file)\/([A-Za-z0-9_-]{1,64})$/);
  if(lookup){
    const [,action,order]=lookup,product=u.searchParams.get('product'),dirs=roots()[product],types=searchTypes();
    if(!categories.includes(product))return new Response(null,{status:400});
    if(!dirs.length)return action==='find'?Response.json([]):new Response(null,{status:404});
    if(action==='find'){
      const hits=[],seen=new Set();
      for(let rootIndex=0;rootIndex<dirs.length;rootIndex++){
        const root=dirs[rootIndex];
        for await(const file of walk(root)){
          if(seen.has(file)||!isAllowedType(file,types))continue;
          const match=/^\d{1,32}$/.test(order)?eligible(root,file,product,types):{id:matchesTerm(path.relative(root,file).split(path.sep).join('/'),order)?order:null,target:true};
          if(match.id!==order||!match.target)continue;
          seen.add(file);
          const params=new URLSearchParams({product,r:String(rootIndex),f:path.relative(root,file)});
          hits.push({name:path.basename(file),url:'/file/'+order+'?'+params});
        }
      }
      return Response.json(hits);
    }
    const rootIndex=Number(u.searchParams.get('r')||0),root=dirs[rootIndex];if(!root)return new Response(null,{status:404});
    const file=await fs.realpath(path.resolve(root,u.searchParams.get('f')||'.')).catch(()=>null);
    if(!file)return new Response(null,{status:404});
    const rel=path.relative(root,file);
    const matches=/^\d{1,32}$/.test(order)?eligible(root,file,product,types).id===order:matchesTerm(rel.split(path.sep).join('/'),order);
    if(!rel||rel==='..'||rel.startsWith('..'+path.sep)||path.isAbsolute(rel)||!isAllowedType(file,types)||!matches)return new Response(null,{status:404});
    const stat=await fs.stat(file);if(!stat.isFile())return new Response(null,{status:404});
    const handle=await fs.open(file,'r');return new Response(Readable.toWeb(handle.createReadStream()),{headers:{'content-type':'image/'+path.extname(file).slice(1).toLowerCase().replace(/^jpg$/,'jpeg'),'content-length':String(stat.size),...(u.searchParams.has('download')?{'content-disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(path.basename(file))}:{})}});
  }
  return integrations(req,{store,authorized});
}
const sellerOrigin=JSON.parse(readFileSync(path.join(base,'pages-settings.json'),'utf8')).sellerOrigin;
function handle(sellerOnly){return async(incoming,out)=>{
  try{
    const host=incoming.headers.host;
    if(!host)return out.writeHead(400).end();
    const origin=incoming.headers.origin,method=incoming.method;
    if(sellerOnly){
      const pathname=new URL(incoming.url,'http://localhost').pathname;
      const action=method==='OPTIONS'?incoming.headers['access-control-request-method']:method;
      const allowed=action==='POST'?pathname==='/note':action==='GET'&&(pathname==='/group'||/^\/(find|file|dropbox)\/[A-Za-z0-9_-]{1,64}$/.test(pathname));
      if(!allowed||!sellerOrigin||(origin&&origin!==sellerOrigin)||(action==='POST'&&origin!==sellerOrigin))return out.writeHead(403).end();
      out.setHeader('Vary','Origin');
      if(origin===sellerOrigin)out.setHeader('Access-Control-Allow-Origin',origin);
      if(method==='OPTIONS')return out.writeHead(204,{'Access-Control-Allow-Methods':'GET, POST','Access-Control-Allow-Headers':'Content-Type'}).end();
    }else if(!['GET','HEAD'].includes(method)&&origin&&origin!=='http://'+host)return out.writeHead(403).end();
    let size=0;const chunks=[];for await(const chunk of incoming){size+=chunk.length;if(size>65536)return out.writeHead(413).end();chunks.push(chunk)}
    const request=new Request('http://'+host+incoming.url,{method:incoming.method,headers:incoming.headers,body:chunks.length?Buffer.concat(chunks):undefined});
    const result=await route(request);out.writeHead(result.status,{'cache-control':'no-store','x-content-type-options':'nosniff',...Object.fromEntries(result.headers)});
    if(result.body)Readable.fromWeb(result.body).on('error',()=>out.destroy()).pipe(out);else out.end();
  }catch{if(!out.headersSent)out.writeHead(500);out.end('Yêu cầu chưa hoàn tất. Kiểm tra thư mục và kết nối.')}
}}
const server=http.createServer(handle(false));
http.createServer(handle(true)).listen(port+1,'127.0.0.1');
server.listen(port,'0.0.0.0',()=>{
 console.log('Quan tri tren may nay: http://localhost:'+port+'/#'+key);
 let interfaces={};try{interfaces=networkInterfaces()}catch{console.log('Seller: dung IPv4 cua may nay trong ipconfig, cong '+port)}
 for(const entry of Object.values(interfaces).flat())if(entry.family==='IPv4'&&!entry.internal)console.log('Seller: http://'+entry.address+':'+port+'/');
 console.log('Giu cua so nay mo trong khi seller tra cuu.');
});
