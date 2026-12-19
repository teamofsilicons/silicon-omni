import { n, many, rect, path, line, group, shift, gradient, print } from "./studio.mjs"
// Three original engravings printed behind the sample membership names.
const inks=[
  ["#4974fe","#214fee","#1031bb","#0a155b","#adc8ff","#ebfeff"],
  ["#107562","#036050","#064336","#031e21","#7cddac","#fff5ba"],
  ["#f65b31","#cf3426","#b92836","#721741","#ffbf5f","#ffeedd"],
]
const W=1120,H=690,tau=Math.PI*2
for(const [i,[a,b,c,d,light,white]] of inks.entries()){
  const paper='<defs>'+gradient("stock",[a,b,c,d])+
    '<radialGradient id="foil" cx=".65" cy=".67" r=".77"><stop stop-color="'+white+'"/><stop offset=".48" stop-color="'+light+'"/><stop offset=".84" stop-color="'+white+'"/><stop offset="1" stop-color="'+light+'"/></radialGradient></defs>'+
    rect(0,0,W,H,"url(#stock)")+
    many(97,j=>line("M0 "+(j*8)+"Q240 "+(j*5-88)+" 708 "+(j*9)+"T1140 "+(j*6),light,1,.19))
  const pattern=many(94,k=>{
    const s=k/94
    const curve=many(351,m=>{
      const theta=m*tau/350
      const phi=theta + s*1.7
      const radius= 179+103*s+Math.cos((i===0?9:i===1?6:11)*theta+s*4.4)*54
      const x=radius*Math.cos(phi)*1.28+132*Math.cos(theta-s*3)
      const y=radius*Math.sin(phi)*.93+117*Math.sin(theta-s*3)
      return (m===0?"M":"L")+n(x)+" "+n(y)
    })
    return line(curve,"url(#foil)",k%7===0?3:1.6,.82)
  })
  const art=paper+group(shift(i===1?278:798,i===2?455:318,1,-22),pattern)+
    many(54,j=>line("M-41 "+(164+j*3)+"C233 "+(471-j*2)+" 537 "+(77+7*j)+" 1163 "+(386+j*6),white,1.4,.39))
  await print("silk-"+i,W,H,art,{grain:10,screen:4,quality:86})
}
