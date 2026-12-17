import curves from './learning-data.js?v=six-hours'
import {installMenu} from './menus.js?v=3'

const pick = document.querySelector('#curve-piece')
for (const [id, title] of Object.entries(curves.pieces)) pick.add(new Option(title, id))
installMenu(pick)

const method = document.querySelector('.method-copy')
new ResizeObserver(() => method.style.setProperty('--copy-height', method.offsetHeight+'px')).observe(method)

function element(parent, tag, attrs = {}, text = '') {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag)
  for (const [key,value] of Object.entries(attrs)) el.setAttribute(key,value)
  if (text) el.textContent = text
  parent.append(el)
  return el
}

// Keep the original checkpoint times for each run. There is no interpolated
// PPO score at the later checkpoints of the longer base-policy runs.
function traces(id, time) {
  if (id === 'base-policy') {
    const {wm, ppo} = curves.recent
    const ours = [wm[0], ...curves.history]
    const select = (rows, column) => rows.map(row => [row[time ? 0 : 1],row[column]])
    return [select(ours,2), select(ours,3), select(ppo,2)]
  }
  if (id === 'practice') return [curves.practice, curves.scratchElapsed]
  const data = curves[time ? 'time' : 'steps'][pick.value]
  return [1,2].map(i => data.map(row => [row[0],row[i]]))
}

function installCurve(figure) {
  const base = figure.id === 'base-policy'
  const single = figure.id === 'single-piece'
  const plot = figure.querySelector('.curve-plot')
  const svg = plot.querySelector('svg')
  const input = plot.querySelector('input')
  const axis = figure.querySelector('button.curve-axis')
  const zoom = figure.querySelector('.curve-zoom')
  let fullRun = false
  const caption = figure.querySelector('figcaption')
  const originalCaption = caption.textContent
  const keys = [...figure.querySelectorAll('.curve-key span')].map(el => ({
    cls:el.className, label:el.firstChild.textContent.trim(), value:el.querySelector('b')
  }))
  let time = true, lines, points, cursor, x, y, max, inspecting = false

  function position(step) {
    if (!time) return Number((step / 1e6).toFixed(2)) + 'M steps'
    if (base) return Number(step.toFixed(2)) + ' h'
    if (single) return step + ' min'
    return Number(step.toFixed(2))+' min'
  }

  function inspect(index, active = true) {
    inspecting = active
    input.value = index
    const {step, scores} = points[index]
    const description = [active ? position(step) : 'Last recorded scores']
    cursor?.replaceChildren()
    if (active && cursor) {
      element(cursor,'line',{x1:x(step),x2:x(step),y1:y(1),y2:y(0),class:'guide'})
      const anchor = step/max < .15 ? 'start' : step/max > .85 ? 'end' : 'middle'
      const label = position(step)
      const width = label.length*7.5
      const start = x(step) - (anchor==='start' ? 0 : anchor==='end' ? width : width/2)
      for (const tick of svg.querySelectorAll('.tick')) {
        const tx = Number(tick.getAttribute('x'))
        tick.style.visibility = tx > start-20 && tx < start+width+20 ? 'hidden' : ''
      }
      element(cursor,'text',{x:x(step),y:y(0)+22,'text-anchor':anchor,class:'checkpoint'},label)
    } else {
      for (const tick of svg.querySelectorAll('.tick')) tick.style.visibility = ''
    }
    keys.forEach(({value, label, cls},i) => {
      const score = active ? scores[i] : lines[i].at(-1)[1][0]
      value.textContent = score == null ? '—' : score.toFixed(3)
      if (score == null) return
      description.push(label+' '+value.textContent)
      if (active && cursor && (step || !i || zoom)) {
        element(cursor,'circle',{cx:x(step),cy:y(score),r:5.25,class:'highlight '+cls})
      }
    })
    input.setAttribute('aria-valuetext',description.join(', '))
  }

  function draw() {
    const width = plot.clientWidth, height = plot.clientHeight
    if (!width || !height) return
    const left = width < 440 ? 36 : 43, right = width-21
    x = step => left+(right-left)*step/max
    y = score => 13+(height-44)*(1-score)
    plot.style.setProperty('--plot-start',left+'px')
    plot.style.setProperty('--plot-end',width-right+'px')
    svg.replaceChildren()
    svg.setAttribute('viewBox',[0,0,width,height].join(' '))
    for (const tick of [0,.25,.5,.75,1]) {
      element(svg,'line',{x1:left,x2:right,y1:y(tick),y2:y(tick),class:'grid-line'})
      element(svg,'text',{x:left-9,y:y(tick)+4,'text-anchor':'end'},tick.toFixed(2))
    }
    const stride = width < 415 ? 120 : 60
    const interval = zoom ? (fullRun ? 30 : 5) :
      !time ? (base ? stride * 1e6 : 3e6) :
      single ? stride : 2
    const ticks = Array.from({length:Math.floor(max / interval) + 1}, (_,i)=>i*interval)
    for (const tick of ticks) {
      element(svg,'text',{x:x(tick),y:y(0)+22,'text-anchor':'middle',class:'tick'},
        time || !tick ? String(tick) : tick/1e6+'M')
    }
    lines.forEach((line,i) => {
      const group = element(svg,'g',{class:keys[i].cls})
      const path = (rows,col) => rows.map(([step,stats])=>x(step)+','+y(stats[col])).join(' ')
      if (line[0][1].length === 3) {
        const bounds = base && i < 2 ? line.slice(1) : line
        element(group,'polygon',{points:path(bounds,1)+' '+path([...bounds].reverse(),2),class:'spread'})
      }
      element(group,'polyline',{points:path(line,0),class:'trace'})
      for (const [step,stats] of line) {
        if (!step && i && !zoom) continue
        element(group,'circle',{cx:x(step),cy:y(stats[0]),r:step===line.at(-1)[0]?4.6:3.25,class:'mark'})
      }
    })
    cursor = element(svg,'g')
    inspect(Number(input.value),inspecting)
  }

  function refresh() {
    lines = traces(figure.id,time)
    // Show the short run at a readable scale. Keep only actual checkpoints
    // in view, with each curve ending at its own last reported time.
    if (zoom) {
      if (!fullRun) lines = lines.map(line=>line.filter(([t])=>t<=35))
      zoom.textContent = fullRun ? 'First 35 minutes' : 'Show full run'
    }
    const samples = new Map()
    lines.forEach((line,i) => {
      for (const [step,stats] of line) {
        if (!samples.has(step)) samples.set(step,{step,scores:[]})
        samples.get(step).scores[i] = stats[0]
      }
    })
    points = [...samples.values()].sort((a,b)=>a.step-b.step)
    max = zoom && !fullRun ? 35 : points.at(-1).step
    input.max = points.length-1
    input.value = input.max
    inspecting = false
    if (axis) {
      const timeLabel = base ? 'Elapsed time (hours)' : 'Training time (minutes)'
      const next = time ? 'simulator steps' : timeLabel.toLowerCase()
      axis.querySelector('span').textContent = time ? timeLabel : 'Simulator steps'
      axis.title = 'Switch to '+next
      axis.setAttribute('aria-label',axis.textContent.trim()+'. Switch to '+next)
    }
    if (single) {
      const summary = pick.value === 'solo' ? originalCaption :
        'Each curve averages three runs on '+curves.pieces[pick.value]+'.'
      caption.textContent = summary + (time ?
        ' Both methods reset their optimizers after two hours.' :
        ' This view shows checkpoints where both methods reached the same step count.')
    }
    draw()
  }

  function pointer(event) {
    const rect = plot.getBoundingClientRect()
    const px = event.clientX-rect.left, py = event.clientY-rect.top
    let nearest = 0, best = Infinity
    points.forEach(({step,scores},i) => {
      // Nearby checkpoints on different curves can be only a few pixels apart.
      const dy = base || zoom ? Math.min(...scores.filter(Number.isFinite).map(n=>Math.abs(y(n)-py))) : 0
      const distance = Math.abs(x(step)-px)+Math.min(9,dy*.4)
      if (distance < best) { best=distance; nearest=i }
    })
    inspect(nearest)
  }
  const reset = () => inspect(points.length-1,false)
  input.addEventListener('pointerdown',event => {
    event.preventDefault()
    input.setPointerCapture(event.pointerId)
    pointer(event)
  })
  input.addEventListener('pointermove',pointer)
  input.addEventListener('pointerleave',event=>{
    if (!input.hasPointerCapture(event.pointerId) && event.pointerType==='mouse' && !input.matches(':focus-visible')) reset()
  })
  input.addEventListener('pointercancel',reset)
  input.addEventListener('focus',()=>inspect(Number(input.value)))
  input.addEventListener('input',()=>inspect(Number(input.value)))
  input.addEventListener('blur',reset)
  axis?.addEventListener('click',()=>{time=!time;refresh()})
  zoom?.addEventListener('click',()=>{fullRun=!fullRun;refresh()})
  if (single) pick.addEventListener('change',refresh)
  refresh()
  new ResizeObserver(draw).observe(plot)
}

document.querySelectorAll('.learning').forEach(installCurve)
