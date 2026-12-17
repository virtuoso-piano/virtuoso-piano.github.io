export const low=48,high=72,maxNotes=96,beats=16
export const black=p=>[1,3,6,8,10].includes(p%12)
export const pitchName=p=>['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'][p%12]+(Math.floor(p/12)-1)
// Press points in the original score coordinates (metres). The physical model
// applies its own black-key contact adjustment after constructing the reference.
const center=[-58.75,-46.5,-35.25,-23,-11.75,11.75,24,35.25,47.5,58.75,71,82.25]
export const lateral=p=>p===22?-.5875:(center[p%12]+(Math.floor(p/12)-5)*164.5)*.001
export const point=p=>black(p)?[-.01425,lateral(p),.1325]:[.045,lateral(p),.1215]

