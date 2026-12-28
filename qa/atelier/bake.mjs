// Original studio panorama. No external assets or runtime convolution.
// From repo root: node qa/atelier/bake.mjs
import fs from 'node:fs'; import vm from 'node:vm'; import {deflateSync} from 'node:zlib';
const norm=a=>{let l=Math.hypot(...a);return a.map(x=>x/l)},dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const clip=x=>Math.min(1,Math.max(0,x));const smooth=x=>(x=clip(x),x*x*(3-2*x));
function card(axis,w,h,pen,power,col) {const n=norm(axis),u=norm(cross([0,1,0],n)),v=cross(n,u);
return d=>{let z=dot(d,n);if(z<=0)return [0,0,0];const x=dot(d,u)/z,y=dot(d,v)/z;
const a=smooth((w-Math.abs(x))/pen+.5)*smooth((h-Math.abs(y))/pen+.5);
return col.map(c=>c*a*power*(.47+.53*clip(.5+.5*y/h)))}}
const cards=[
  card([-.57,1,.48],.90,.45,.18,7.6,[1,.983,.96]), // ceiling silk
  card([-.85,.20,.82],.32,.82,.13,5.8,[.985,.995,1]), // left ribbon
  card([.95,.37,-.10],.135,.70,.045,9.4,[.97,.985,1]), // crisp right edge
  card([.13,.07,-1],.65,.32,.18,1.2,[.97,.99,1]), // back wall return
];
const w=384,h=192,data=new Float32Array(w*h*4);
for(let j=0;j<h;j++)for(let i=0;i<w;i++){
const t=(j+.5)*Math.PI/h,p=(i+.5)*2*Math.PI/w-Math.PI,d=[Math.sin(t)*Math.cos(p),Math.cos(t),Math.sin(t)*Math.sin(p)];
const wall=.045+.19*smooth((d[1]+.72)/1.55)*(1.-.60*smooth((d[0]+.5)/1.3)),base=[wall*.98,wall,wall*1.02];
for(const light of cards){let c=light(d);for(let k=0;k<3;k++)base[k]+=c[k]}
for(let k=0;k<3;k++)data[(j*w+i)*4+k]=base[k];
}
const ctx=vm.createContext({});vm.runInContext(fs.readFileSync('src/hdri-filter.js','utf8'),ctx);
const {ktx,sh,thumb}=ctx.filterPanorama({w,h,data,flip:false});
function chunk(id,bytes){let type=Buffer.from(id),len=Buffer.alloc(4),crc=0xffffffff;len.writeUInt32BE(bytes.length);for(const x of Buffer.concat([type,bytes])){crc^=x;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}let check=Buffer.alloc(4);check.writeUInt32BE((~crc)>>>0);return Buffer.concat([len,type,bytes,check])}
const rows=Buffer.alloc(72*(1+144*4));for(let j=0;j<72;j++)Buffer.from(thumb.buffer,j*144*4,144*4).copy(rows,j*(1+144*4)+1);
const hdr=Buffer.alloc(13);hdr.writeUInt32BE(144);hdr.writeUInt32BE(72,4);hdr[8]=8;hdr[9]=6;
const preview=Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',hdr),chunk('IDAT',deflateSync(rows)),chunk('IEND',Buffer.alloc(0))]);
const env={name:'Product studio',ktx:Buffer.from(ktx).toString('base64'),sh:Array.from(sh),preview:'data:image/png;base64,'+preview.toString('base64')};
fs.writeFileSync('assets/atelier-ibl.js','// Original, reproducible studio lighting: qa/atelier/bake.mjs\nstudioMaps.atelier='+JSON.stringify(env)+';\n');
