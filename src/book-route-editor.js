import { Map as MapLibreMap, Marker, NavigationControl, LngLatBounds } from 'maplibre-gl'
import { gridArea } from './british-grid.js'
import { gpxRouteParts, geojsonRouteParts, routeDistanceKm, routeFeature, validateRouteParts } from './book-route-geometry.js'
import { readSavedBookRoute, saveBookRoute } from './book-route-storage.js'

const style = {
  version:8,
  sources:{osm:{type:'raster',tiles:['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],tileSize:256,
    attribution:'© OpenStreetMap contributors'}},
  layers:[{id:'osm',type:'raster',source:'osm'}]
}
const node = (tag, cls='', text='') => {
  const n=document.createElement(tag)
  if(cls)n.className=cls
  if(text)n.textContent=text
  return n
}
const button=(text)=>{const b=node('button','book-route-action',text);b.type='button';return b}

export function mountBookRouteEditor({host,book,walk,key,policy,initialAsset,getAccessToken,onSaved}) {
  const grid=gridArea(walk.gridReference)
  const heading=node('h4','', 'Map this walk')
  const reference=node('p','book-route__reference',
    grid ? `Printed start: ${walk.gridReference} · ${grid.precision} square (not an exact point)`
      : 'No usable printed grid reference; draw or import a route to locate it.')
  const mapHost=node('div','book-route__map')
  mapHost.setAttribute('aria-label','Editable walking route map')
  const distance=node('p','book-route__distance','Mapped: not yet · Book: '+(walk.distance||'not specified'))
  const message=node('p','book-route__message','')
  message.setAttribute('role','status')
  const controls=node('div','book-route__controls')
  const edit=button('Draw / edit route'), fresh=button('Start new route'), undo=button('Undo last point')
  const remove=button('Remove selected point'), reload=button('Reopen saved route'), save=button('Save private route')
  const importLabel=node('label','book-route__import','Import GPX / GeoJSON')
  const file=node('input')
  file.type='file';file.accept='.gpx,.geojson,.json,application/gpx+xml,application/geo+json'
  importLabel.append(file)
  controls.append(edit,fresh,undo,remove,importLabel,reload,save)
  const note=node('p','book-route__help','Edit mode: click the map to add points; drag a point to move it; select a point to remove it. Routes follow your points, not automatically calculated paths.')
  host.replaceChildren(heading,reference,mapHost,distance,controls,note,message)

  const map=new MapLibreMap({container:mapHost,style,center:grid?.centre||[-3.5,53.5],zoom:grid?12:5,
    attributionControl:true})
  map.addControl(new NavigationControl({showCompass:false}), 'top-right')
  let parts=[],source='drawn',asset=initialAsset||null,dirty=false,editing=!asset,selected=null
  let loaded=false,disposed=false,busy=false,request=0
  let markers=[]
  const clearMarkers=()=>{markers.forEach(m=>m.remove());markers=[]}
  const hasLine=()=>parts.some(p=>p.length>=2)
  const canSave=()=>{try{validateRouteParts(parts);return true}catch{return false}}
  const sync=()=>{
    distance.textContent=(hasLine()?`Mapped: ${routeDistanceKm(parts.filter(p=>p.length>1)).toFixed(2)} km`:'Mapped: not yet')+
      ' · Book: '+(walk.distance||'not specified')
    edit.textContent=editing?'Finish editing':'Draw / edit route'
    edit.disabled=busy; fresh.disabled=busy
    undo.disabled=busy||!editing||!parts.some(p=>p.length)
    remove.disabled=busy||!editing||!selected
    reload.disabled=busy||!asset
    file.disabled=busy
    save.disabled=busy||!dirty||!canSave()
    save.textContent=busy?'Saving…':'Save private route'
  }
  const renderMarkers=()=>{
    clearMarkers()
    if(!editing || !loaded) return
    // Imported GPX can contain thousands of fixes. Limit visible draggable
    // markers; zooming in exposes the individual points without freezing the UI.
    const bounds=map.getBounds()
    const visible=[]
    for(let i=0;i<parts.length;i++)for(let j=0;j<parts[i].length;j++) {
      if(bounds.contains(parts[i][j]))visible.push({i,j})
    }
    const stride=Math.max(1,Math.ceil(visible.length/240))
    for(const [index,{i,j}] of visible.entries()){
      if(index%stride && j!==0 && j!==parts[i].length-1 && !(selected?.i===i&&selected?.j===j))continue
      const markerNode=node('button','book-route__point','')
      markerNode.type='button';markerNode.title=`Select and drag point ${j+1}`
      if(selected?.i===i&&selected?.j===j)markerNode.classList.add('is-selected')
      markerNode.addEventListener('click',event=>{
        event.stopPropagation();selected={i,j};renderMarkers();sync()
      })
      const marker=new Marker({element:markerNode,draggable:true}).setLngLat(parts[i][j]).addTo(map)
      marker.on('dragend',()=>{
        const ll=marker.getLngLat()
        parts[i][j]=[ll.lng,ll.lat];source='drawn';dirty=true
        selected={i,j};refresh()
      })
      markers.push(marker)
    }
  }
  const refresh=()=>{
    if(disposed)return
    if(loaded && map.getSource('book-route'))map.getSource('book-route').setData(routeFeature(parts.filter(p=>p.length>=2)))
    renderMarkers();sync()
  }
  const fit=()=>{
    if(!loaded)return
    const coords=parts.flat()
    const all=coords.length?coords:grid?.polygon.geometry.coordinates[0]||[]
    if(all.length) {
      const bounds=new LngLatBounds()
      all.forEach(p=>bounds.extend(p))
      map.fitBounds(bounds,{padding:36,maxZoom:15,duration:0})
    }
  }
  const changeParts=(next,nextSource)=>{
    parts=next.map(p=>p.map(c=>[...c]));source=nextSource;dirty=true;selected=null
    editing=true;refresh();fit()
  }
  const confirmDiscard=()=>!dirty||window.confirm('Discard unsaved route changes?')
  const reopen=async()=>{
    if(!asset)return
    const id=++request
    message.textContent='Opening saved private route…'
    try{
      const result=await readSavedBookRoute(asset,key,getAccessToken())
      if(disposed||id!==request)return
      parts=result;source=asset.custom?.source||'drawn';dirty=false;selected=null;editing=false
      message.textContent='Saved route opened. Choose Draw / edit route to change it.'
      refresh();fit()
    }catch(error){if(!disposed&&id===request)message.textContent=error.message}
  }
  map.on('load',()=>{
    loaded=true
    map.addSource('book-start',{type:'geojson',data:grid?.polygon||{type:'FeatureCollection',features:[]}})
    map.addLayer({id:'book-start-fill',type:'fill',source:'book-start',paint:{'fill-color':'#d59a34','fill-opacity':0.18}})
    map.addLayer({id:'book-start-edge',type:'line',source:'book-start',paint:{'line-color':'#b0781f','line-width':2}})
    map.addSource('book-route',{type:'geojson',data:routeFeature([])})
    map.addLayer({id:'book-route-line',type:'line',source:'book-route',layout:{'line-join':'round','line-cap':'round'},
      paint:{'line-color':'#1e6681','line-width':4}})
    refresh();fit()
  })
  map.on('moveend',()=>{ if(editing&&!disposed)renderMarkers() })
  map.on('click',event=>{
    if(!editing||busy||disposed)return
    const p=[event.lngLat.lng,event.lngLat.lat]
    if(p[0]<-9||p[0]>3||p[1]<49||p[1]>61){message.textContent='Route points must be in Great Britain.';return}
    if(!parts.length)parts=[[]]
    if(parts.reduce((n,line)=>n+line.length,0)>=25000){message.textContent='Maximum 25,000 points.';return}
    const i=parts.length-1;parts[i].push(p);selected={i,j:parts[i].length-1}
    source='drawn';dirty=true;message.textContent='Unsaved changes.'
    refresh()
  })
  edit.onclick=()=>{editing=!editing;selected=null;refresh()}
  fresh.onclick=()=>{
    if(!confirmDiscard())return
    parts=[];source='drawn';dirty=true;editing=true;selected=null;message.textContent='Click the map to draw a route.'
    refresh()
  }
  undo.onclick=()=>{
    const i=parts.findLastIndex(p=>p.length)
    if(i<0)return
    parts[i].pop();if(!parts[i].length)parts.splice(i,1)
    selected=null;dirty=true;source='drawn';refresh()
  }
  remove.onclick=()=>{
    if(!selected)return
    const {i,j}=selected
    parts[i].splice(j,1);if(!parts[i].length)parts.splice(i,1)
    selected=null;dirty=true;source='drawn';refresh()
  }
  reload.onclick=()=>{if(confirmDiscard())void reopen()}
  file.onchange=async()=>{
    const selectedFile=file.files?.[0]
    if(!selectedFile)return
    if(!confirmDiscard()){file.value='';return}
    try{
      if(selectedFile.size>8*1024*1024)throw new Error('Import files must be under 8 MB.')
      const text=await selectedFile.text()
      if(disposed)return
      const newParts=/^\s*[\[{]/.test(text)?geojsonRouteParts(JSON.parse(text)):gpxRouteParts(text)
      changeParts(newParts,'imported');message.textContent='Route imported. Zoom in to drag individual points, or save it to Media.'
    }catch(error){message.textContent='Import failed: '+error.message}
    finally{file.value=''}
  }
  save.onclick=async()=>{
    if(busy||!dirty||!canSave())return
    busy=true;sync();message.textContent='Saving private route to Ashterix Media…'
    try{
      const saved=await saveBookRoute({book,walk,key,parts,source,policy,existing:asset,token:getAccessToken()})
      if(disposed)return
      // Confirm the uploaded asset is readable and still tied to this walk.
      const reopened=await readSavedBookRoute(saved,key,getAccessToken())
      if(disposed)return
      asset=saved;parts=reopened;dirty=false;editing=false;selected=null
      message.textContent='Saved and reopened successfully. This route is available to other authorised apps.'
      onSaved?.(saved)
      refresh()
    }catch(error){if(!disposed)message.textContent=error.message}
    finally{busy=false;if(!disposed)sync()}
  }
  if(asset)void reopen()
  else{message.textContent='No route mapped yet. Click the map to draw or import GPX / GeoJSON.';sync()}
  return {mayDiscard: confirmDiscard, isDirty:()=>dirty, dispose:()=>{disposed=true;request++;clearMarkers();map.remove()}}
}
