import type { Picture } from './legacy-model';
import { view } from './doc-properties';

function jpegEnd(bytes:Uint8Array,start:number) {
  let i=start+2;
  while(i+1<bytes.length){
    if(bytes[i++]!==255) continue;
    while(bytes[i]===255) i++;
    const marker=bytes[i++];
    if(marker===0xd9) return i;
    if(!marker || marker===0xda || marker===0x01 || (marker>=0xd0&&marker<=0xd8)) continue;
    if(i+1>=bytes.length) break;
    const length=(bytes[i]<<8)|bytes[i+1];
    if(length<2 || i+length>bytes.length) break;
    i+=length;
  }
}
function gifEnd(bytes:Uint8Array,start:number) {
  let i=start+13;
  if(bytes[start+10]&128) i+=3*(2<< (bytes[start+10]&7));
  while(i<bytes.length){
    const type=bytes[i++];
    if(type===0x3b) return i;
    if(type===0x21) i++;
    else if(type===0x2c){
      if(i+9>bytes.length) break;
      const flag=bytes[i+8]; i+=9;
      if(flag&128) i+=3*(2<<(flag&7));
      i++;
    } else break;
    while(i<bytes.length && bytes[i]) i+=1+bytes[i];
    i++;
  }
}

function raster(bytes:Uint8Array) {
  const d=view(bytes);
  for(let i=0;i+12<=bytes.length;i++){
    let ext:Picture['ext']|undefined, end:number|undefined, width=0, height=0;
    if(d.getUint32(i)===0x89504e47 && d.getUint32(i+4)===0x0d0a1a0a && i+33<=bytes.length){
      ext='png'; width=d.getUint32(i+16); height=d.getUint32(i+20);
      for(let pos=i+8;pos+12<=bytes.length;){
        const length=d.getUint32(pos), next=pos+12+length;
        if(next>bytes.length) break;
        if(d.getUint32(pos+4)===0x49454e44 && length===0){end=next;break;}
        pos=next;
      }
    } else if(bytes[i]===255&&bytes[i+1]===216&&bytes[i+2]===255){
      ext='jpg'; end=jpegEnd(bytes,i);
    } else if(d.getUint32(i)===0x47494638 && (bytes[i+4]===55||bytes[i+4]===57) && bytes[i+5]===97){
      ext='gif'; end=gifEnd(bytes,i); width=d.getUint16(i+6,true);height=d.getUint16(i+8,true);
    } else if(bytes[i]===66&&bytes[i+1]===77 && i+26<=bytes.length){
      const size=d.getUint32(i+2,true), header=d.getUint32(i+14,true);
      if(size>=26 && i+size<=bytes.length && [12,40,52,56,108,124].includes(header) && d.getUint32(i+10,true)>=14+header){
        ext='bmp';end=i+size;
        width=header===12?d.getUint16(i+18,true):d.getInt32(i+18,true);
        height=header===12?d.getUint16(i+20,true):Math.abs(d.getInt32(i+22,true));
      }
    }
    if(ext && end) return {ext,bytes:bytes.slice(i,end),width:width*9525,height:height*9525};
  }
}
interface RecordEntry { type:number; version:number; count:number; payload:Uint8Array }
function records(bytes:Uint8Array){
  const found:RecordEntry[]=[];
  const data=view(bytes);
  for(let at=0;at+8<=bytes.length;){
    const info=data.getUint16(at,true);
    const type=data.getUint16(at+2,true);
    const end=at+8+data.getUint32(at+4,true);
    if(end>bytes.length) break;
    found.push({type,version:info&15,count:info>>>4,payload:bytes.subarray(at+8,end)});
    at=end;
    // Word places a one-byte drawing label before a drawing container.
    if(at+9<=bytes.length && bytes[at]<4 && data.getUint16(at+3,true)===0xf002) at++;
  }
  return found;
}
function shapeBlip(entry:RecordEntry){
  const data=view(entry.payload);
  for(let i=0;i<entry.count && (i+1)*6<=entry.payload.length;i++)
    if((data.getUint16(i*6,true)&0x3fff)===0x0104) return data.getUint32(i*6+2,true);
}

export function pictures(data:Uint8Array, word:Uint8Array, officeArt:Uint8Array) {
  const blips: (Picture|undefined)[]=[];
  const shapes=new Map<number,number>();
  function visit(bytes:Uint8Array,depth=0){
    if(depth>10)return;
    for(const entry of records(bytes)){
      if(entry.type===0xf007&&entry.payload.length>=36){
        const b=view(entry.payload);
        const offset=b.getUint32(28,true);
        const length=b.getUint32(20,true);
        const embedded=entry.payload.subarray(36+entry.payload[33]);
        const search=(stream:Uint8Array)=>offset!==0xffffffff && length>0 && offset+length<=stream.length ?
          raster(stream.subarray(offset,offset+length)) : undefined;
        blips.push(raster(embedded)??search(data)??search(word));
      }else if(entry.type===0xf004){
        const children=records(entry.payload);
        const shape=children.find(item=>item.type===0xf00a);
        const props=children.find(item=>item.type===0xf00b);
        const index=props&&shapeBlip(props);
        if(shape && shape.payload.length>=4 && index) shapes.set(view(shape.payload).getUint32(0,true),index);
      }
      if(entry.version===15) visit(entry.payload,depth+1);
    }
  }
  visit(officeArt);
  const cache=new Map<number,Picture|undefined>();
  return {
    inline(offset:number):Picture|undefined{
      if(cache.has(offset)) return cache.get(offset);
      for(const stream of [data,word]){
        if(offset<0 || offset+68>stream.length)continue;
        const d=view(stream), length=d.getUint32(offset,true), header=d.getUint16(offset+4,true);
        if(header<68 || header>=length || offset+length>stream.length)continue;
        const goalX=d.getInt16(offset+28,true), goalY=d.getInt16(offset+30,true);
        const mx=d.getUint16(offset+32,true)||1000, my=d.getUint16(offset+34,true)||1000;
        const payload=stream.subarray(offset+header,offset+length);
        const mode=d.getUint16(offset+6,true);
        const beginning=mode===0x66 && payload.length ? 1+payload[0] : 0;
        const entries=records(payload.subarray(beginning));
        const shape=entries.find(item=>item.type===0xf004);
        const props=shape && records(shape.payload).find(item=>item.type===0xf00b);
        const index=props&&shapeBlip(props);
        const image=raster(payload)??(index?blips[index-1]:undefined);
        if(image){
          const result={...image,width:Math.max(1,Math.round(goalX*635*mx/1000)||image.width||952500),
            height:Math.max(1,Math.round(goalY*635*my/1000)||image.height||952500)};
          cache.set(offset,result);
          return result;
        }
      }
      cache.set(offset,undefined);
    },
    anchored(spa:Uint8Array){
      const result=new Map<number,Picture>();
      if(spa.length<4 || (spa.length-4)%30) return result;
      const d=view(spa), count=(spa.length-4)/30, start=4*(count+1);
      for(let i=0;i<count;i++){
        const pos=start+26*i, index=shapes.get(d.getUint32(pos,true));
        const image=index&&blips[index-1];
        if(image) result.set(d.getUint32(i*4,true),{...image,
          width:Math.max(1,(d.getInt32(pos+12,true)-d.getInt32(pos+4,true))*635),
          height:Math.max(1,(d.getInt32(pos+16,true)-d.getInt32(pos+8,true))*635)});
      }
      return result;
    },
  };
}
