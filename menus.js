// Keep the select as the source of truth, including dynamically imported tracks.
// Focus stays on the trigger while its active descendant moves in the list.
export function installMenu(select){
  const name=select.getAttribute('aria-label')
  const owner=select.closest('#film-player,dialog')||document.body
  const button=document.createElement('button')
  const list=document.createElement('div')
  const browse=select.parentElement.querySelector('#sim-browse')
  button.type='button'
  button.id=select.id+'-button'
  button.className='menu-trigger'
  button.setAttribute('role','combobox')
  button.setAttribute('aria-label',name)
  button.setAttribute('aria-haspopup','listbox')
  button.setAttribute('aria-expanded','false')
  list.id=select.id+'-list'
  list.className='repertoire'
  list.setAttribute('role','listbox')
  list.setAttribute('aria-label',name)
  list.hidden=true
  owner.append(list)
  button.setAttribute('aria-controls',list.id)
  select.before(button)
  select.hidden=true
  if(browse)button.append(browse,select.parentElement.querySelector('svg'))
  function sync(){
    const option=select.selectedOptions[0]
    if(!browse)button.textContent=option?.text||name
    button.disabled=select.disabled||!select.length
    if(!list.hidden)for(const row of rows)row.setAttribute('aria-selected',String(row.option===option))
  }
  let rows=[],active=-1,prefix='',lastKey=0
  function mark(index,reveal=true){
    rows[active]?.classList.remove('cursor')
    active=index
    const row=rows[index]
    row.classList.add('cursor')
    button.setAttribute('aria-activedescendant',row.id)
    if(!reveal)return
    const y=row.offsetTop
    if(y<list.scrollTop)list.scrollTop=y
    else if(y+row.offsetHeight>list.scrollTop+list.clientHeight)
      list.scrollTop=y+row.offsetHeight-list.clientHeight
  }
  function close(){
    if(list.hidden)return
    list.hidden=true
    button.setAttribute('aria-expanded','false')
    button.removeAttribute('aria-activedescendant')
    document.removeEventListener('pointerdown',outside,true)
    document.removeEventListener('scroll',scroll,true)
    window.removeEventListener('resize',close)
    prefix=''
  }
  function outside(e){if(!list.contains(e.target)&&!button.contains(e.target))close()}
  function scroll(e){if(!list.contains(e.target))close()}
  function choose(option){
    close()
    select.selectedIndex=option.index
    sync()
    button.focus({preventScroll:true})
    select.dispatchEvent(new Event('change',{bubbles:true}))
  }
  function open(){
    list.replaceChildren()
    rows=[]
    for(const option of select.options){
      if(option.hidden||option.disabled||option.parentElement.disabled)continue
      const row=document.createElement('div')
      row.option=option
      row.id=list.id+'-'+option.index
      row.setAttribute('role','option')
      row.setAttribute('aria-selected',String(option.selected))
      const {title,credit,detail}=option.dataset
      const text=document.createElement('span')
      text.textContent=title||option.text
      row.append(text)
      if(credit){
        const composer=document.createElement('i')
        composer.textContent=credit
        row.append(composer)
      }
      if(detail){
        const meta=document.createElement('small')
        meta.textContent=detail
        row.append(meta)
      }
      const index=rows.length
      row.onpointermove=e=>{if(e.pointerType==='mouse')mark(index,false)}
      row.onclick=()=>choose(option)
      list.append(row)
      rows.push(row)
    }
    if(!rows.length)return
    const box=button.getBoundingClientRect()
    const gap=8,margin=12
    const {clientWidth,clientHeight}=document.documentElement
    const below=clientHeight-box.bottom-gap-margin,above=box.top-gap-margin
    list.hidden=false
    list.style.maxWidth=clientWidth-2*margin+'px'
    list.style.maxHeight=''
    const up=below<list.offsetHeight&&above>below
    list.style.maxHeight=Math.min(list.offsetHeight,Math.max(0,up?above:below))+'px'
    const x=box.left>clientWidth/2?box.right-list.offsetWidth:box.left
    list.style.left=Math.max(margin,Math.min(clientWidth-list.offsetWidth-margin,x))+'px'
    list.style.top=(up?box.top-gap-list.offsetHeight:box.bottom+gap)+'px'
    button.setAttribute('aria-expanded','true')
    list.scrollTop=0
    mark(Math.max(0,rows.findIndex(row=>row.option.selected)))
    document.addEventListener('pointerdown',outside,true)
    document.addEventListener('scroll',scroll,true)
    window.addEventListener('resize',close)
  }
  // Prevent a click on an option from blurring the trigger before selection.
  list.onmousedown=e=>e.preventDefault()
  button.onclick=()=>{
    button.focus({preventScroll:true})
    if(list.hidden)open()
    else close()
  }
  button.onblur=close
  button.onkeydown=e=>{
    const key=e.key
    if(e.ctrlKey||e.metaKey||e.isComposing)return
    if(key==='Tab'){close();return}
    if(key==='Escape'&&list.hidden)return
    e.stopPropagation()
    const letter=key.length===1&&key!==' '&&!e.altKey
    if(!letter&&!['ArrowDown','ArrowUp','Home','End','Enter',' ','Escape'].includes(key))return
    e.preventDefault()
    if(key==='Escape')return close()
    if(key==='Enter'||key===' '){
      if(e.repeat)return
      if(list.hidden)open()
      else choose(rows[active].option)
      return
    }
    const wasClosed=list.hidden
    if(wasClosed)open()
    if(!rows.length)return
    if(key==='Home')mark(0)
    else if(key==='End')mark(rows.length-1)
    else if(letter){
      const now=performance.now()
      prefix=(now-lastKey<800?prefix:'')+key.toLowerCase()
      lastKey=now
      const index=rows.findIndex(({option})=>{
        const {title,credit}=option.dataset
        const names=[title||option.text,credit,title?.split('(')[1]]
        return names.some(s=>s?.toLowerCase().startsWith(prefix))
      })
      if(index>=0)mark(index)
    }else if(!wasClosed)mark(Math.max(0,Math.min(rows.length-1,active+(key==='ArrowUp'?-1:1))))
  }
  select.addEventListener('change',sync)
  sync()
  return sync
}
