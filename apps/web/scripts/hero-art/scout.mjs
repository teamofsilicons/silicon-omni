import sharp from "sharp"
import { n, r, rand, many, circle, rect, line, path, ellipse, group, shift, gradient, print } from "./studio.mjs"

function radial(id, colors, cx=".28",cy=".14") {
  return '<radialGradient id="'+id+'" cx="'+cx+'" cy="'+cy+'" r=".88">'+
    colors.map((c,i)=>'<stop offset="'+i/(colors.length-1)+'" stop-color="'+c+'"/>').join("")+'</radialGradient>'
}
const defs='<defs>'+
 radial("coat",["#dcfaff","#9cdfff","#6397ff","#2f52e9","#231fb7","#1a106c","#0a092a"])+
 radial("glass",["#3755cd","#17197c","#080c32","#05051d","#09072e"])+
 radial("aerial",["#fffed5","#ffdf53","#ff7718","#fa3609","#b32211"],".39",".21")+
 radial("rim",["#c3f4ff","#245df6","#1530bd","#120e71"])+
 gradient("phones",["#702020","#fc5e25","#ffb139","#ffec9f","#ff9128","#d52a00"],true)+
 gradient("chrome",["#fbffff","#76abff","#494cf5","#2122a1","#6d92ff"])+"</defs>"
const head=defs+
 line("M246 133L236 64","#132380",17)+line("M244 108L237 68","#9ddbff",4)+
 circle(235,55,35,"url(#aerial)")+ellipse(227,44,13,9,"#ffffbd")+
 ellipse(256,445,106,32,"#161278")+ellipse(256,425,122,41,"url(#phones)")+
 ellipse(256,410,144,35,"#251869")+
 group(shift(76,276,1,6),ellipse(0,0,61,87,"url(#rim)")+ellipse(-28,-1,27,70,"url(#phones)"))+
 group(shift(436,276,1,-6),ellipse(0,0,61,87,"url(#rim)")+ellipse(28,-1,27,70,"url(#phones)"))+
 path("M68 260C68 136 155 91 255 91C390 91 445 156 445 263C445 389 360 419 255 419C151 419 68 387 68 260Z","url(#coat)")+
 line("M118 182Q164 120 266 120","#f4fffc",14,.94)+circle(291,121,7,"#fff")+
 line("M103 329Q146 407 297 397","#5861ed",9,.7)+
 path("M82 276Q82 182 254 182Q430 182 430 276Q430 373 254 373Q82 373 82 276Z","url(#chrome)")+
 path("M90 272Q90 190 254 190Q422 190 422 272Q422 365 254 365Q90 365 90 272Z","#f1fbff")+
 path("M101 275Q101 200 254 200Q411 200 411 275Q411 354 254 354Q101 354 101 275Z","url(#glass)")+
 line("M128 251Q144 225 212 221","#809bff",7,.9)+circle(230,218,4,"#8aaafa")+
 line("M285 343Q373 337 393 300","#463ba2",6,.7)
// Sample on a staggered screen to keep the dots distinct even at poster size.
const tex=await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512">'+head+'</svg>')).ensureAlpha().raw().toBuffer()
const size=1024
const dots=many(120,y=>many(106,x=>{
  const a=(x+.45+(y%2)*.5)/106,b=(y+.5)/120,j=(Math.floor(b*512)*512+Math.floor(a*512))*4
  if(!tex[j+3]) return ""
  const gain=r(.86,1.13),k=rand()<.02?r(.46,1.55):1
  const ink="rgb("+[0,1,2].map(i=>Math.min(255,Math.round(tex[j+i]*gain*k))).join(",")+")"
  const rx=size*a,ry=size*b
  const fleck=rand()<.14?circle(rx+r(-38,38),ry+r(-42,42),r(.6,3),ink):""
  return fleck+circle(rx,ry,r(3.8,5.7),ink)
}))
await print("portrait",size,size,defs+group("scale(2)",head.slice(defs.length),'opacity=".72"')+dots,{grain:5,screen:4,quality:92})
