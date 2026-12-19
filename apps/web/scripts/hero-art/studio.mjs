// Seeded drawings for the preview, built offline with the WebP encoder used by Next.
import sharp from "sharp"
import { mkdirSync } from "node:fs"
import { fileURLToPath } from "node:url"

const dir = fileURLToPath(new URL("../../public/heroes/art/", import.meta.url))
mkdirSync(dir, { recursive: true })
let state = 1934
export const seed = n => state = n
export const rand = () => ((state = (Math.imul(1664525, state) + 1013904223) >>> 0) / 4294967296)
export const r = (a, b) => a + (b - a) * rand()
export const pick = options => options[Math.floor(rand() * options.length)]
export const n = a => Math.round(a*10)/10
export const many = (count, fn) => Array.from({length:count}, (_, i) => fn(i)).join("")
export const path = (d, f, attr="") => '<path d="'+d+'" fill="'+f+'" '+attr+'/>'
export const line = (d, colour, size=1, alpha=1) => path(d,"none",'stroke="'+colour+'" stroke-width="'+n(size)+'" stroke-linecap="round" opacity="'+alpha+'"')
export const circle = (x,y,s,f) => '<circle cx="'+n(x)+'" cy="'+n(y)+'" r="'+n(s)+'" fill="'+f+'"/>'
export const ellipse = (x,y,w,h,f) => '<ellipse cx="'+n(x)+'" cy="'+n(y)+'" rx="'+n(w)+'" ry="'+n(h)+'" fill="'+f+'"/>'
export const rect = (x,y,w,h,f) => '<rect x="'+n(x)+'" y="'+n(y)+'" width="'+n(w)+'" height="'+n(h)+'" fill="'+f+'"/>'
export const group = (transform, body, attrs="") => '<g transform="'+transform+'" '+attrs+'>'+body+'</g>'
export const shift = (x,y,s=1,a=0) => 'translate('+n(x)+' '+n(y)+') rotate('+n(a)+') scale('+s+')'
export function gradient(id,palette,horizontal=false) {
  return '<linearGradient id="'+id+'" x2="'+(horizontal?1:0)+'" y2="'+(horizontal?0:1)+'">'+
    palette.map((color,i)=>'<stop offset="'+i/(palette.length-1)+'" stop-color="'+color+'"/>').join("")+'</linearGradient>'
}

// Lay down a regular screen of ink under scattered stipple. All sizes are in artwork pixels.
export async function print(name,w,h,art,{grain=10,screen=4,quality=87}={}) {
  const src = '<svg width="'+w+'" height="'+h+'" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+w+' '+h+'">'+art+'</svg>'
  const rgb=await sharp(Buffer.from(src)).ensureAlpha().raw().toBuffer()
  for(let y=0;y<h;y++) for(let x=0;x<w;x++){
    const p=(y*w+x)*4
    if(!rgb[p+3])continue
    const dx=x%screen-(screen-1)*.5,dy=y%screen-(screen-1)*.5
    const t=(dx*dx+dy*dy)/(screen*screen)
    const noise=grain*(rand()+rand()-1)+(t>.21?grain:0)
    for(let c=p;c<p+3;c++)rgb[c]=Math.max(0,Math.min(255,Math.round(rgb[c]+noise)))
  }
  const im=sharp(rgb,{raw:{width:w,height:h,channels:4}})
  const {size}=await im.webp({quality,effort:5,alphaQuality:90,smartSubsample:true}).toFile(dir+name+".webp")
  console.log(name,w,h,Math.round(size/1024)+" KB")
  if(process.env.PROOFS)await im.clone().resize(Math.min(1060,w)).flatten({background:"#f2f9ff"}).png().toFile(process.env.PROOFS+"/"+name+".png")
}
