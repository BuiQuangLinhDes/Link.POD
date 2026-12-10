async function copyText(text){
 if(navigator.clipboard?.writeText){try{await navigator.clipboard.writeText(text);return}catch{}}
 const field=document.createElement('textarea');field.value=text;field.style.position='fixed';field.style.left='-10000px';document.body.append(field);field.select();
 try{if(!document.execCommand('copy'))throw Error()}finally{field.remove()}
}
const el=id=>document.getElementById(id);
const backend=String(window.LINK_POD_API||'').replace(/\/+$/,'');
async function api(path,options){
 if(!backend.startsWith('https://'))throw Error('Chưa cấu hình địa chỉ máy chủ.');
 return fetch(backend+path,{signal:AbortSignal.timeout(45000),...options});
}
let group='';
async function loadGroup(){const r=await api('/group');if(!r.ok)throw Error();group=await r.json()}
loadGroup().catch(()=>el('notice').textContent=backend?'Máy chủ chưa kết nối. Vui lòng thử lại trong giờ làm việc.':'Trang chưa được cấu hình địa chỉ máy chủ.');
const searchInput=el('order');
searchInput.removeAttribute('pattern');
searchInput.inputMode='text';
searchInput.maxLength=120;
searchInput.placeholder='Nhập mã đơn, SKU hoặc từ khóa';
document.querySelector('label[for="order"]').textContent='Mã đơn, SKU hoặc từ khóa';
function validOrder(){
  if(/^\d{1,32}$/.test(searchInput.value))return true;
  el('notice').textContent='Nhập mã đơn bằng số để gửi yêu cầu.';
  searchInput.focus();
  return false;
}
el('request').onclick=async()=>{if(!validOrder())return;el('noteBox').hidden=true;el('noteOpen').setAttribute('aria-expanded','false');const link=el('retry');link.hidden=true;if(!group){el('notice').textContent='Quản trị viên cần lưu link nhóm Telegram trước.';return}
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
el('search').onsubmit=async e=>{e.preventDefault();const product=el('product').querySelector(':checked').value;const id=++seq,box=el('results');box.textContent='Đang tìm…';try{const order=searchInput.value.trim();dropBox.replaceChildren();if(!/[\p{L}\p{N}]/u.test(order)){box.textContent='Nhập mã đơn, SKU hoặc từ khóa.';return}if(/^\d{1,32}$/.test(order))void loadDropResults(order,product,id);const r=await api('/find?'+new URLSearchParams({q:order,product}));if(!r.ok)throw Error();const names=await r.json();if(id!==seq)return;box.replaceChildren();if(!names.length)box.textContent='Không tìm thấy ảnh phù hợp trong mục '+product+'.';for(const {name:n,url} of names){const img=new Image(),a=document.createElement('a');img.src=backend+url;a.href=img.src+'&download=1';img.alt=n;a.className='btn';a.download=n;a.textContent='Tải '+n;box.append(img,a)}}catch{if(id===seq)box.textContent='Máy chủ chưa phản hồi. Vui lòng thử lại trong giờ làm việc.'}};
el('noteOpen').onclick=()=>{
  el('notice').textContent='';el('retry').hidden=true;
  const box=el('noteBox');box.hidden=!box.hidden;
  el('noteOpen').setAttribute('aria-expanded',String(!box.hidden));
  if(!box.hidden)el('noteText').focus();
};
let draft={};
el('submitNote').onclick=async()=>{
  const order=el('order').value,note=el('noteText').value.trim(),status=el('noteStatus');
  if(!validOrder())return;
  if(!note){status.textContent='Nhập nội dung cần sửa.';el('noteText').focus();return}
  const product=el('product').querySelector(':checked').value;
  if(order!==draft.order||note!==draft.note||product!==draft.product)draft={order,note,product,id:crypto.randomUUID()};
  el('submitNote').disabled=true;
  try{
    const r=await api('/note',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(draft)});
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
 el('searchAction').textContent=napkin?'Tìm mockup':'Tìm ảnh';
 for(const action of ['request','noteOpen','batchPanel'])el(action).hidden=!napkin;
 el('noteBox').hidden=true;el('noteOpen').setAttribute('aria-expanded','false');
}
showProductActions();
el('product').onchange=()=>{showProductActions();el('retry').hidden=true;seq++;el('results').replaceChildren();el('noteStatus').textContent='';el('notice').textContent=''};
const dropBox=document.createElement('div');el('results').after(dropBox);
el('product').addEventListener('change',()=>dropBox.replaceChildren());
async function loadDropResults(order,product,id){
 dropBox.textContent='Đang tìm trên Dropbox…';
 try{
  const r=await api('/dropbox/'+order+'?product='+product);if(!r.ok)throw Error();
  const data=await r.json();if(seq!==id)return;dropBox.replaceChildren();
  if(data.message)dropBox.textContent=data.message;
  for(const file of data.links||[]){
    const a=document.createElement('a');a.className='btn';a.href=file.url;a.target='_blank';a.rel='noopener';
    a.innerHTML='<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="m6 2 6 4-6 4-6-4zm12 0 6 4-6 4-6-4zM6 10l6 4-6 4-6-4zm12 0 6 4-6 4-6-4zm-6 5 6 4-6 4-6-4z"/></svg> ';
    a.append('Dropbox · '+file.name);dropBox.append(a);
  }
 }catch{if(seq===id)dropBox.textContent='Chưa tra được Dropbox. Kiểm tra kết nối và đường dẫn thư mục.'}
}
