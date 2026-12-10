export function classify(path,product,extensions=['png']){
  const pieces=path.split('/'),name=pieces.pop(),ext=name.match(/\.(jpe?g|png|webp)$/i);
  const allowed=new Set(extensions.map(x=>x.toLowerCase()));
  const normalized=ext?.[1].toLowerCase()==='jpeg'?'jpg':ext?.[1].toLowerCase();
  if(!ext||!allowed.has(normalized))return {};
  const folderId=[...pieces].reverse().map(p=>p.match(/^#?(\d{1,32})$/)?.[1]).find(Boolean);
  if(product!=='Napkin'){
    const fileId=name.match(/^#?(\d{1,32})(?=\D|$)/)?.[1];
    const id=folderId||fileId;
    if(!id)return {issue:'Thiếu mã đơn trong tên file hoặc thư mục'};
    const relative=folderId?pieces.slice(pieces.findLastIndex(p=>p===id||p==='#'+id)+1):[];
    const target=fileId===id&&!relative.length&&!name.startsWith('#')?name:id+' - '+[...relative,name].join('_');
    return {id,target};
  }
  const original=name.match(/^(\d{1,32})\s*-\s*mock[^/\\\x00-\x1f]{0,120}\.(png|jpe?g|webp)$/i);
  const marker=/(?:^|[^a-z])(?:mock(?:[ _-]*up)?|mk)(?=$|[^a-z])/i;
  if(!original&&!marker.test(name)&&!pieces.some(p=>/^mock(?:[ _-]*ups?)?$/i.test(p)))return {ignored:true,folderId};
  const prefix=name.match(/^#?(\d{1,32})(?=\D|$)/)?.[1];
  const id=original?.[1]||folderId||prefix;
  if(!id)return {issue:'Thiếu mã đơn trong đường dẫn'};
  if(original&&folderId&&folderId!==id)return {issue:'Mã trên tên ảnh khác mã thư mục'};
  if(original)return {id,target:name};
  const stem=name.slice(0,-ext[0].length);
  const relative=folderId?pieces.slice(pieces.findLastIndex(p=>p==folderId||p==='#'+folderId)+1):[];
  const detail=[...relative,stem].join('_').replace(/[\\/\x00-\x1f]/g,'_');
  if(detail.length>118)return {issue:'Tên ảnh hoặc đường dẫn quá dài'};
  return {id,target:id+' - mock '+detail+ext[0]};
}
