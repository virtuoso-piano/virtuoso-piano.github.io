// Original four-bar scores composed for the editor after the longFade43
// checkpoint was frozen. No prerecorded motion, hand splits or finger labels.
// Each slot is an eighth note or a pair of sixteenths. A dash ties the previous note, 0 is a rest.
export function study(id,title,bpm,treble,bass){
  const notes=[]
  for(const [line,level] of [[treble,69],[bass,52]]){
    let prev
    line.forEach((pitch,i)=>{
      if(pitch==='-'){prev[2]+=.5;return}
      if(!pitch)return
      const accent=[5,-4,1,-2,3,-3,0,-5][i%8]
      const swell=[0,4,9,-3][i>>3]
      const run=Array.isArray(pitch)?pitch:[pitch]
      const length=.5/run.length
      run.forEach((key,j)=>notes.push(prev=[key,i/2+j*length,length,level+accent+swell]))
    })
  }
  return {id,title,bpm,notes:notes.sort((a,b)=>a[1]-b[1]||a[0]-b[0])}
}
export const studies=[
  study('current','Crosscurrent',130,[
    62,65,69,67,65,64,62,64, 65,69,72,70,69,65,64,65,
    67,70,69,67,65,64,62,65, 64,67,65,64,61,64,62,'-'
  ],[
    50,57,53,57,50,57,53,57, 48,57,53,57,48,57,53,57,
    50,58,55,58,50,58,55,58, 49,57,52,57,49,57,50,'-'
  ]),
  study('rain','Rain on Glass',100,[
    67,'-',63,65,67,70,68,67, 65,'-',60,63,65,68,67,65,
    63,65,67,'-',70,72,70,67, 65,63,62,65,63,62,60,'-'
  ],[
    48,55,51,55,48,55,51,55, 53,56,48,56,53,56,48,56,
    51,58,55,58,51,58,55,58, 50,55,59,55,48,55,51,'-'
  ]),
  study('skipping','Skipping Stones',152,[
    64,67,0,69,71,69,67,64, 62,66,0,67,69,66,62,66,
    64,67,0,69,71,69,72,71, 69,67,66,64,62,66,67,'-'
  ],[
    52,'-',59,55,52,'-',59,55, 50,'-',57,54,50,'-',57,54,
    48,'-',55,52,48,'-',55,52, 50,'-',57,54,55,'-','-','-'
  ]),
  study('orchard','Orchard at Dusk',88,[
    69,'-','-',67,64,'-',62,64, 65,'-',64,62,60,'-','-',0,
    64,'-',67,69,72,'-',71,67, 69,67,64,'-',62,'-',60,'-'
  ],[
    53,'-',48,'-',53,'-',57,'-', 50,'-',57,'-',53,'-',50,'-',
    52,'-',55,'-',48,'-',52,'-', 53,'-',55,'-',48,'-','-','-'
  ])
]
