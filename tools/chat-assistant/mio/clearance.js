// The figure and its pointer target must move together. Compute a temporary
// resting place, leaving the preferred position stored by the user intact.
export function restingSpot({width,top,bottom,size,x,y,sidebar,slot}, obstacles) {
  const pad=3;
  const fits=(left,upper,s,r)=>left+s+pad<=r.left||left>=r.right+pad||
    upper+s+pad<=r.top||upper>=r.bottom+pad;
  if(slot && slot.x>=0 && slot.x+44<=width && slot.y>=top && slot.y+44<=bottom &&
    obstacles.every(r=>fits(slot.x,slot.y,44,r)))return {...slot,size:44};
  if(obstacles.every(r=>fits(x,y,size,r)))return {x,y,size};

  // On each side, the nearest free square starts at the preferred height
  // or touches the edge of an obstacle. Merge overlapping vertical spans.
  let best,score=Infinity;
  for(const s of new Set([size,Math.min(size,84),Math.min(size,56),44])){
    const left=Math.min(width-s-5,x+size-s),base=Math.min(bottom-s,y+size-s);
    const other=sidebar && sidebar.width>=s+10 ? Math.round(sidebar.left+(sidebar.width-s)/2) : 6;
    for(const col of new Set([left,width-s-6,other])){
      const rows=obstacles.filter(r=>col+s+pad>r.left&&col<r.right+pad)
        .sort((a,b)=>a.top-b.top);
      let start=top;
      function gap(end){
        if(end-start<s)return;
        const row=Math.max(start,Math.min(end-s,base));
        // A full figure above the sidebar actions is preferable to a tiny
        // icon when the entire right edge consists of links or table rows.
        const cost=Math.abs(base-row)+Math.min(320,Math.abs(left-col)*.7)+4*(size-s);
        if(cost<score){score=cost;best={x:col,y:row,size:s}}
      }
      for(const r of rows){
        gap(Math.min(bottom,Math.floor(r.top)-pad));
        start=Math.max(start,Math.ceil(r.bottom)+pad);
        if(start+s>bottom)break;
      }
      gap(bottom);
    }
  }
  if(best)return best;
  // The edges can both contain small controls. Try the intervening gaps
  // before accepting overlap, particularly when the country strip scrolls.
  for(let col=width-53;col>=5;col-=8){
    for(let row=top;row+44<=bottom;row+=6){
      if(obstacles.every(r=>fits(col,row,44,r)))return {x:col,y:row,size:44};
    }
  }
  // A full-viewport list may leave no free square. Keep a touch-sized
  // launcher at the edge, preferring the ends of wide rows over small keys.
  for(const col of [width-49,5]){
    for(let row=bottom-44;row>=top;row-=12){
      let cost=0;
      for(const r of obstacles){
        if(fits(col,row,44,r))continue;
        const cx=(r.left+r.right)/2,cy=(r.top+r.bottom)/2;
        if(cx>=col&&cx<=col+44&&cy>=row&&cy<=row+44)cost+=100;
        cost+=Math.min(1,44/(r.right-r.left));
      }
      if(cost<score){score=cost;best={x:col,y:row,size:44}}
    }
  }
  return best||{x,y,size};
}

const controls=[
  'button','a[href]','input','label','textarea','select','summary','[role=button]',
  '[role=link]','[role=tab]','[role=option]','.market-table thead','.market-table tbody tr',
  '#quick-research-panel','.missile-picker .panel-heading','.missile-picker .selected-heading',
  '.missile-picker .selected-missile','.missile-app .conditions .panel-heading',
].join(',');

export function place(bounds){
  const obstacles=[];
  // On wide screens reserve the cards themselves, even before the dashboard
  // has filled them with links. Keep headers and totals in tables readable.
  const targets=bounds.sidebar ? controls+',.home-tile,table' : controls;
  for(const el of document.querySelectorAll(targets)){
    const r=el.getBoundingClientRect();
    if(!r.width||!r.height||r.bottom<=bounds.top||r.top>=bounds.bottom||
       r.right<=0||r.left>=bounds.width)continue;
    if(getComputedStyle(el).visibility==='hidden')continue;
    obstacles.push(r);
  }
  const branches=document.querySelector('.tree-toolbar .branch-tabs');
  if(branches && getComputedStyle(branches).getPropertyValue('--tree-assistant-slot').trim()==='56px'){
    const r=branches.getBoundingClientRect();
    if(r.height && r.right<=bounds.width-50){
      return restingSpot({...bounds,slot:{x:bounds.width-50,y:Math.round(r.top+r.height/2)-22}},obstacles);
    }
  }
  return restingSpot(bounds,obstacles);
}
