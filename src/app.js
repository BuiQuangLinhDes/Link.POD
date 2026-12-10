async function copyText(text){
 if(navigator.clipboard?.writeText){try{await navigator.clipboard.writeText(text);return}catch{}}
 const field=document.createElement('textarea');field.value=text;field.style.position='fixed';field.style.left='-10000px';document.body.append(field);field.select();
 try{if(!document.execCommand('copy'))throw Error()}finally{field.remove()}
}
const el=id=>document.getElementById(id),key=location.hash.slice(1);
const headers={Authorization:'Bearer '+key};
let group='';
async function loadGroup(){const r=await fetch('/group');if(!r.ok)throw Error();group=await r.json();el('group').value=group}
loadGroup().catch(()=>el('notice').textContent='Chưa tải được cấu hình Telegram. Hãy tải lại trang.');
el('admin').hidden=!key;
el('save').onclick=async()=>{try{const r=await fetch('/group',{method:'PUT',headers,body:el('group').value.trim()});if(!r.ok)throw Error();await loadGroup();el('saved').textContent='Đã lưu nhóm Telegram.'}catch{el('saved').textContent='Chưa lưu được. Kiểm tra link nhóm t.me và quyền quản trị.'}};
el('request').onclick=async()=>{if(!el('order').reportValidity())return;el('noteBox').hidden=true;el('noteOpen').setAttribute('aria-expanded','false');const link=el('retry');link.hidden=true;if(!group){el('notice').textContent='Quản trị viên cần lưu link nhóm Telegram trước.';return}
const deep=telegramLink(group);link.href=group;link.hidden=false;
try{await copyText(el('order').value);el('notice').textContent='Đã sao chép mã đơn. Dán mã vào nhóm để gửi yêu cầu.';location.href=deep}catch{el('order').select();el('notice').textContent='Trình duyệt chặn sao chép. Nhấn Ctrl+C rồi mở nhóm Telegram.'}};
function telegramLink(group){
const path=new URL(group).pathname.replace(/^\/|\/$/g,'');const parts=path.split('/');let deep='tg://resolve?domain='+parts[0];if(path.startsWith('+')||parts[0]==='joinchat')deep='tg://join?invite='+(path.startsWith('+')?path.slice(1):parts[1]);if(parts[0]==='c')deep='tg://privatepost?channel='+parts[1]+'&post='+parts[2];
return deep;
}
function parseOrders(value){
  const tokens=value.trim().split(/[\s,;]+/).filter(Boolean);
  if(tokens.some(token=>!/^\d{1,32}$/.test(token)))throw Error('Mỗi mã đơn cần có từ 1 đến 32 chữ số.');
  if(!tokens.length)throw Error('Nhập ít nhất một mã đơn.');
  return [...new Set(tokens)];
}
async function copyOrders(openGroup){
  const input=el('batch'),status=el('batchStatus'),link=el('batchLink');
  link.hidden=true;
  let orders;
  try{orders=parseOrders(input.value)}catch(e){status.textContent=e.message;input.focus();return}
  const list=orders.join('\n');
  if(openGroup && group){link.href=group;link.hidden=false}
  try{await copyText(list)}
  catch{input.value=list;input.focus();input.select();status.textContent='Danh sách đã được chọn. Nhấn Ctrl+C để sao chép.';return}
  status.textContent='Đã sao chép '+orders.length+' mã đơn.';
  if(openGroup){
    if(group){status.textContent+=' Dán danh sách vào nhóm để gửi.';location.href=telegramLink(group)}
    else status.textContent+=' Quản trị viên cần lưu nhóm Telegram để mở nhóm.';
  }
}
el('copyBatch').onclick=()=>copyOrders(false);
el('sendBatch').onclick=()=>copyOrders(true);
let seq=0;
el('search').onsubmit=async e=>{e.preventDefault();const product=el('product').querySelector(':checked').value;const id=++seq,box=el('results');box.textContent='Đang tìm…';try{const order=el('order').value.trim(),query=encodeURIComponent(order);void loadDropResults(order,product,id);const r=await fetch('/find/'+query+'?product='+encodeURIComponent(product));if(!r.ok)throw Error();const names=await r.json();if(id!==seq)return;box.replaceChildren();if(!names.length)box.textContent='Không tìm thấy file phù hợp với từ khóa này.';for(const {name:n,url} of names){const img=new Image(),a=document.createElement('a');a.href=img.src=url;img.alt=n;a.className='btn';a.download=n;a.textContent='Tải '+n;box.append(img,a)}}catch{if(id===seq)box.textContent='Không thể tra cứu. Hãy thử lại.'}};
el('noteOpen').onclick=()=>{
  el('notice').textContent='';el('retry').hidden=true;
  const box=el('noteBox');box.hidden=!box.hidden;
  el('noteOpen').setAttribute('aria-expanded',String(!box.hidden));
  if(!box.hidden)el('noteText').focus();
};
if(key)fetch('/bot-settings',{headers}).then(r=>r.json()).then(c=>{
  el('botChat').value=c.chat;
  if(c.chat)el('botStatus').textContent='Đã kết nối nhóm '+c.chat;
}).catch(()=>{});
el('botSave').onclick=async()=>{
  try{
    const r=await fetch('/bot-settings',{method:'PUT',headers,body:JSON.stringify({chat:el('botChat').value,token:el('botToken').value})});
    if(!r.ok)throw Error();
    el('botToken').value='';el('botStatus').textContent='Đã kết nối bot với nhóm.';
  }catch{el('botStatus').textContent='Chưa kết nối được. Kiểm tra token, Chat ID và việc thêm bot vào nhóm.'}
};
let draft={};
el('submitNote').onclick=async()=>{
  const order=el('order').value.trim(),note=el('noteText').value.trim(),status=el('noteStatus');
  if(!el('order').reportValidity())return;
  if(!/^\d{1,32}$/.test(order)){status.textContent='Gửi note cần mã đơn chỉ gồm chữ số.';return}
  if(!note){status.textContent='Nhập nội dung cần sửa.';el('noteText').focus();return}
  const product=el('product').querySelector(':checked').value;
  if(order!==draft.order||note!==draft.note||product!==draft.product)draft={order,note,product,id:crypto.randomUUID()};
  el('submitNote').disabled=true;
  try{
    const r=await fetch('/note',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(draft)});
    if(!r.ok)throw Error();
    const {state}=await r.json();
    const messages={sent:'Đã lưu note và gửi thông báo vào nhóm Telegram.',pending:'Note đang được gửi. Vui lòng kiểm tra lại sau.',unconfigured:'Đã lưu note. Quản trị viên cần kết nối bot, sau đó bấm gửi lại.',failed:'Đã lưu note nhưng Telegram chưa xác nhận gửi. Kiểm tra quyền của bot rồi thử lại.'};
    status.textContent='Đơn '+order+' · '+messages[state];
    if(state==='sent'&&el('noteText').value.trim()===note)el('noteText').value='';
  }catch{status.textContent='Chưa xác nhận được kết quả. Bấm gửi lại để kiểm tra.'}
  finally{el('submitNote').disabled=false}
};

function showProductActions(){
 const napkin=el('product').querySelector(':checked').value==='Napkin';
 el('searchAction').textContent=napkin?'Tìm mockup':'Tìm PNG';
 for(const action of ['request','noteOpen','batchPanel'])el(action).hidden=!napkin;
 el('noteBox').hidden=true;el('noteOpen').setAttribute('aria-expanded','false');
}
showProductActions();
el('product').onchange=()=>{showProductActions();el('retry').hidden=true;seq++;el('results').replaceChildren();el('noteStatus').textContent='';el('notice').textContent=''};
async function loadNoteLink(){
 const r=await fetch('/note-group');if(!r.ok)return;
 const link=await r.json();el('noteGroup').value=link;
}
if(key)loadNoteLink().catch(()=>{});
el('saveNoteGroup').onclick=async()=>{
 try{const link=el('noteGroup').value.trim();const r=await fetch('/note-group',{method:'PUT',headers,body:link});if(!r.ok)throw Error();await loadNoteLink();el('noteGroupStatus').textContent='Đã lưu nhóm Note. Kiểm tra kết nối bot cho nhóm này.'}
 catch{el('noteGroupStatus').textContent='Không thể lưu link nhóm Note.'}
};


const categories=['Napkin','Romper','Poster','Ornaments','Other'];
const dropBox=document.createElement('div');el('results').after(dropBox);
el('product').addEventListener('change',()=>dropBox.replaceChildren());
async function loadDropResults(order,product,id){
 dropBox.textContent='Đang tìm trên Dropbox…';
 try{
  const r=await fetch('/dropbox/'+encodeURIComponent(order)+'?product='+encodeURIComponent(product));if(!r.ok)throw Error();
  const data=await r.json();if(seq!==id)return;dropBox.replaceChildren();
  if(data.message)dropBox.textContent=data.message;
  for(const file of data.links||[]){
    const a=document.createElement('a');a.className='btn';a.href=file.url;a.target='_blank';a.rel='noopener';
    a.innerHTML='<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="m6 2 6 4-6 4-6-4zm12 0 6 4-6 4-6-4zM6 10l6 4-6 4-6-4zm12 0 6 4-6 4-6-4zm-6 5 6 4-6 4-6-4z"/></svg> ';
    a.append('Dropbox · '+file.name);dropBox.append(a);
  }
 }catch{if(seq===id)dropBox.textContent='Chưa tra được Dropbox. Kiểm tra kết nối và đường dẫn thư mục.'}
}
if(key){
 el('redirect').value=location.origin+'/drop-callback';
 fetch('/drop-settings',{headers}).then(r=>r.json()).then(c=>{
 el('appKey').value=c.app||'';for(const k of categories)el('root'+k).value=c.paths?.[k]||'';
 el('dropStatus').textContent=c.connected?'Đã kết nối Dropbox.':'Chưa kết nối Dropbox.';
 }).catch(()=>{});
}
async function configureDrop(connect){
 try{
 const paths=Object.fromEntries(categories.map(k=>[k,el('root'+k).value.trim().replace(/\/+$/,'')]));
 const r=await fetch('/drop-settings',{method:'PUT',headers,body:JSON.stringify({app:el('appKey').value.trim(),secret:el('appSecret').value.trim(),paths,connect})});if(!r.ok)throw Error();
 const result=await r.json();el('appSecret').value='';el('dropStatus').textContent='Đã lưu cấu hình.';
 if(result.url){const a=document.createElement('a');a.className='btn';a.href=result.url;a.target='_blank';a.rel='noopener';a.textContent='Mở Dropbox để cấp quyền';el('dropStatus').append(' ',a)}
 }catch{el('dropStatus').textContent='Chưa lưu được. Kiểm tra App key, App secret và đường dẫn bắt đầu bằng /.'}
}
el('saveDrop').onclick=()=>configureDrop(false);
el('connectDrop').onclick=()=>configureDrop(true);

if(key){
  fetch('/roots',{headers}).then(r=>r.json()).then(roots=>{
    for(const p of categories){const folders=Array.isArray(roots[p])?roots[p]:roots[p]?[roots[p]]:[];el('local'+p).value=folders[0]||'';el('local'+p+'2').value=folders[1]||''}
  }).catch(()=>el('diskStatus').textContent='Chưa đọc được cấu hình.');
  fetch('/search-types',{headers}).then(r=>r.json()).then(types=>{for(const type of ['png','jpg','webp'])el('format'+type[0].toUpperCase()+type.slice(1)).checked=types.includes(type)}).catch(()=>{});
  el('saveLocal').onclick=async()=>{
    const roots=Object.fromEntries(categories.map(p=>[p,[el('local'+p).value.trim(),el('local'+p+'2').value.trim()].filter(Boolean)]));
    const types=['png','jpg','webp'].filter(type=>el('format'+type[0].toUpperCase()+type.slice(1)).checked);
    if(!types.length){el('diskStatus').textContent='Chọn ít nhất một định dạng file.';return}
    try{const [r,t]=await Promise.all([fetch('/roots',{method:'PUT',headers,body:JSON.stringify(roots)}),fetch('/search-types',{method:'PUT',headers,body:JSON.stringify(types)})]);if(!r.ok)throw Error(await r.text());if(!t.ok)throw Error('Không lưu được lựa chọn định dạng.');el('diskStatus').textContent='Đã lưu thư mục và định dạng tìm kiếm.'}catch(e){el('diskStatus').textContent=e.message}
  };
}
