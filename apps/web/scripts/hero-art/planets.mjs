import sharp from "sharp"
import { seed, rand, r } from "./studio.mjs"

// Project turbulent latitude bands onto a sphere, then light its rim separately.
const palettes = [
  ["#771948","#c33336","#f85324","#ff9428","#ffc364","#ffeeac","#fff4d7"],
  ["#0f2359","#0d4b7c","#03669d","#1493b1","#44d6c4","#a9ffea","#dbfffb"],
  ["#211467","#4431a1","#8552d1","#dd80e2","#fbb5e0","#ffe9db","#fff5fb"],
]
seed(8341)
const field = Float32Array.from({length:65536},()=>r(-1,1))
function noise(x,y) {
  const a = Math.floor(x), b = Math.floor(y)
  const smooth = t => t*t*(3-2*t)
  const u=smooth(x-a), v=smooth(y-b)
  const f=(i,j)=>field[((b+j)&255)*256+((a+i)&255)]
  return (1-v)*((1-u)*f(0,0)+u*f(1,0))+v*((1-u)*f(0,1)+u*f(1,1))
}
const s=800
for (const [i, colors] of palettes.entries()) {
  const palette = colors.map(hex => [1,3,5].map(j=>parseInt(hex.slice(j,j+2),16)))
  const rgb=Buffer.alloc(s*s*4)
  for (let y=0;y<s;y++) for (let x=0;x<s;x++) {
    const u=(2*x+1)/s-1,v=(2*y+1)/s-1,h=1-u*u-v*v
    if(h<=0)continue
    const z=Math.sqrt(h)
    const lat=.95*v-.31*z
    const eddy = noise(u*3,lat*11+i*8)*.56+noise(u*14,lat*26)*.22+noise(u*49,lat*68)*.12
    const lat2=lat+.054*eddy
    const band=noise(0,lat2*16+i*7)*.72+noise(u*.83,lat2*56)*.44+noise(2,lat2*160)*.22+noise(0,lat2*287)*.08
    const tone=Math.max(0,Math.min(5.999,3.3+band*2.35+eddy))
    const j=Math.floor(tone), t=tone-j
    const light=Math.pow(Math.max(0,.42*z-.44*u-.8*v+.15),.63)
    const rim=Math.pow(1-z,3)
    const grain=22*(rand()+rand()-1)+(x%4===0&&y%4===0?26:0)
    const p=(y*s+x)*4
    for (let c=0;c<3;c++) {
      const albedo=(1-t)*palette[j][c]+t*palette[j+1][c]
      const dark=[14,9,38][c]
      const level=dark+albedo*(.12+light*.82)+rim*(95+110*light)+grain
      rgb[p+c]=Math.round(Math.max(0,Math.min(255,level)))
    }
    rgb[p+3]=Math.min(255,h*s*60)
  }
  await sharp(rgb,{raw:{width:s,height:s,channels:4}}).webp({quality:83,effort:5}).toFile("public/heroes/art/orbit-"+i+".webp")
}
