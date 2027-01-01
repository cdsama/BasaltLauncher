const { open, stat, statfs } = require('node:fs/promises');
const { dirname, basename } = require('node:path');
const suffix = /-(\d{2})\.basalt$/i;
const partName = (path,n) => path.replace(suffix,'-'+String(n).padStart(2,'0')+'.basalt');
function group(files) {
  const result = [], groups = new Map();
  for (const f of files) {
    if (!suffix.test(f.path)) { result.push(f); continue; }
    const first = partName(f.path,1);
    if (!groups.has(first)) groups.set(first,[]);
    groups.get(first).push(f);
  }
  for (const files of groups.values()) {
    if (files.length===1) { result.push(files[0]); continue; }
    files.sort((a,b)=>a.path.localeCompare(b.path));
    if (!files.every((file,i)=>file.path===partName(files[0].path,i+1))) continue;
    result.push({...files[0],parts:files,size:files.reduce((n,f)=>n+f.size,0),sha256:''});
  }
  return result;
}
async function header(path) {
  const f = await open(path,'r');
  try {
    const buffer = Buffer.alloc(65536);
    const {bytesRead} = await f.read(buffer);
    if (bytesRead < 65536 || buffer.toString('ascii',0,8)!=='BASALTMF') return null;
    const size = (await f.stat()).size;
    if (BigInt(size)<buffer.readBigUInt64LE(16)) throw new Error(basename(path)+' 文件被截断');
    return {buffer,size,version:buffer.readUInt32LE(8),index:buffer[24],extra:buffer[25]};
  } finally { await f.close(); }
}
// Read the compatibility template, not an alias supplied by the client.
async function qwen4Template(path,h){
  if(!h || h.index) return;
  const count=Math.min(511,h.buffer.readUInt32LE(12));
  for(let i=0;i<count;i++){
    const pos=64+128*i;
    if(h.buffer.toString('ascii',pos,pos+64).split('\0')[0]!=='tokenizer/chat_template.jinja')continue;
    const offset=Number(h.buffer.readBigUInt64LE(pos+64));
    const size=Number(h.buffer.readBigUInt64LE(pos+72));
    if(!size || size>262144 || offset+size>h.size)return;
    const file=await open(path,'r');
    try{
      const data=Buffer.alloc(size);
      await file.read(data,0,size,offset);
      const text=data.toString();
      if(/Qwen4 Jinja chat template|<think><\/think>/i.test(text))return true;
      if(/<think>\\n\\n<\/think>/.test(text))return false;
    }finally{await file.close();}
  }
}
async function inspect(path) {
  const h = await header(path);
  const qwen4=await qwen4Template(path,h);
  const protocol=qwen4==null?{}:{qwen4};
  if (!h || h.version!==3) return {...protocol,path,size:h?.size ?? (await stat(path)).size,version:h?.version,parts:[]};
  if (h.index) {
    if (!suffix.test(path) || h.index>=99 || path===partName(path,1)) throw new Error('分片名称与编号不符');
    const first = await inspect(partName(path,1));
    if (first.parts[h.index]!==path) throw new Error('分片与首片不匹配');
    return first;
  }
  if (h.extra && (!/-01\.basalt$/i.test(path) || h.extra>98)) throw new Error('分片首文件名应以 -01.basalt 结尾');
  let size = h.size;
  const parts = [path];
  const id = h.buffer.subarray(32,64);
  for (let i=1;i<=h.extra;i++) {
    const file = partName(path,i+1);
    const part = await header(file);
    const offset = 64 + 128*h.buffer.readUInt32LE(12) + 40*(i-1);
    if (!part || offset+40>65536 || part.version!==3 || part.index!==i || part.extra!==h.extra ||
        !part.buffer.subarray(32,64).equals(id) || !h.buffer.subarray(offset+8,offset+40).equals(id) ||
        h.buffer.readBigUInt64LE(offset)!==part.buffer.readBigUInt64LE(16)) throw new Error(basename(file)+' 不属于此模型');
    parts.push(file);
    size += part.size;
  }
  return {...protocol,path,size,parts,version:3};
}
async function space(directory,bytes) {
  const info = await statfs(directory);
  const free = info.bavail*info.bsize;
  if (free<bytes) throw new Error('磁盘空间不足，预计至少需要 '+Math.ceil(bytes/1073741824)+' GiB，可用 '+Math.floor(free/1073741824)+' GiB。');
}
async function details(path){
  const meta=await inspect(path),parts=[],sections=[];
  for(const file of meta.parts?.length?meta.parts:[meta.path]){
    const h=await header(file);
    parts.push({file,size:h?.size??meta.size});
    if(!h||h.index)continue;
    const count=h.buffer.readUInt32LE(12);
    if(count>511)throw Error('模型段表超出文件头');
    for(let i=0;i<count;i++){
      const pos=64+i*128;
      const name=h.buffer.toString('utf8',pos,pos+64).split('\0')[0];
      const offset=Number(h.buffer.readBigUInt64LE(pos+64)),size=Number(h.buffer.readBigUInt64LE(pos+72));
      sections.push({name,offset,size});
    }
  }
  return {parts,sections,qwen4:meta.qwen4,version:meta.version};
}
module.exports = { details, group, inspect, space, partName };
