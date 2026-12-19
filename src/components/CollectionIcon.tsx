import type {BinCollection} from '@/lib/bins/types';
import {standardContainers,swatch,swatches} from '@/lib/bins/containers';
import WheelieBin from './WheelieBin';

export default function CollectionIcon({code,event,size}:{code:string;event:BinCollection;size:number}){
  const containers=standardContainers(code,event);
  const first=containers[0];
  const colour=first?.alternative?undefined:first?swatch(first.colour??''):swatch(event.colour);
  const props={className:'k-bin',width:size,height:size*1.25,viewBox:'0 0 40 50','aria-hidden':true,style:{flexShrink:0}};
  // Where either lid can be issued, show both options above one unfilled bin.
  if(first?.kind==='bin' && first.lid && !first.colour && first.alternative?.kind==='bin' &&
    first.alternative.lid && !first.alternative.colour)return (
    <svg {...props} data-container="alternative-lids">
      <path d="M6 15h28l-3 27H9z" stroke="currentColor" strokeWidth="2" fill="none"/>
      <rect x="3" y="2" width="34" height="5" rx="1" fill={swatches[first.lid]}/>
      <rect x="3" y="9" width="34" height="5" rx="1" fill={swatches[first.alternative.lid]}/>
      <circle cx="10" cy="44" r="4" fill="currentColor"/>
      <circle cx="30" cy="44" r="4" fill="currentColor"/>
    </svg>
  );
  // Only the lid colour is specified. Leave the body unfilled.
  if(first?.kind==='bin' && containers.length===1 && !first.alternative && !colour && first.lid)return (
    <svg {...props} data-container={first.lid+'-lid'}>
      <path d="M6 10h28l-3 32H9z" stroke="currentColor" strokeWidth="2" fill="none"/>
      <path d="M3 4h34v8H3z" fill={swatches[first.lid]}/>
      <circle cx="10" cy="44" r="4" fill="currentColor"/>
      <circle cx="30" cy="44" r="4" fill="currentColor"/>
    </svg>
  );
  if(first?.kind==='bin' && containers[1]?.kind==='box')return (
    <svg {...props} data-container="bin-and-box">
      <path d="M4 7h25l-2 34H7z" fill={colour??'none'} stroke={colour?undefined:'currentColor'} strokeWidth="2"/>
      <path d="M2 3h29v6H2z" fill={first.lid?swatches[first.lid]:colour}/>
      <circle cx="9" cy="43" r="4" fill={colour}/>
      <path d="M15 32h24l-2 14H17zM14 30h26v3H14z" stroke="#94a3b8" fill={swatch(containers[1].colour??'')}/>
    </svg>
  );
  if(first?.kind==='box' && containers.some(c=>c.kind==='sack'))return (
    <svg {...props} data-container="boxes-and-bags">
      {containers.map((item,i)=><g key={item.contents} transform={`translate(${i%2*20} ${Math.floor(i/2)*24})`} fill={swatch(item.colour??'')??'none'} stroke={item.colour?undefined:'currentColor'}>
        {item.kind==='box' ? <path d="M1 5h18l-2 15H3zM0 3h20v3H0z"/> :
          <path d="M2 6h16v17H2zM6 6V4a4 3 0 0 1 8 0v2" stroke="#475569" strokeWidth="1.5"/>}
      </g>)}
    </svg>
  );
  if(first?.kind==='box' && !first.alternative)return (
    <svg {...props} data-container="boxes">
      {containers.map((box,i)=><g key={box.contents} transform={`translate(0 ${3+i*15})`} fill={swatch(box.colour??'')??'none'} stroke={box.colour?undefined:'currentColor'}>
        <path d="M3 2h34l-3 11H6z"/><rect x="1" width="38" height="3" rx="1"/>
        <rect x="14" y="4" width="12" height="3" rx="1.5" fill="#0004"/>
      </g>)}
    </svg>
  );
  if(first?.kind==='sack' && containers.length===4 && containers[3].kind==='caddy')return (
    <svg {...props} data-container="bags-and-caddy">
      {containers.map((item,i)=><g key={item.contents} transform={`translate(${i%2*20} ${Math.floor(i/2)*24})`} fill={swatch(item.colour??'')}>
        {item.kind==='caddy' ? <>
          <path d="M3 9a7 7 0 0 1 14 0" fill="none" stroke="currentColor" strokeWidth="1.5"/>
          <path d="M2 9h16l-2 13H4zM1 7h18v3H1z"/>
        </> : <path d="M2 6h16v16H2zM6 6V4a4 3 0 0 1 8 0v2" stroke="#475569" strokeWidth="1.5"/>}
      </g>)}
    </svg>
  );
  if(first?.kind==='sack')return (
    <svg {...props} data-container="sack" fill={colour??'none'}
      stroke={!colour||first.colour==='white'?'currentColor':undefined} strokeWidth={2}>
      <path d="M15 12 10 3l9 2 10-2-5 9c3 5 14 14 14 26q0 10-18 10T2 38q0-13 13-26"/>
      <path d="M14 12h12" stroke="#fff" strokeWidth="2"/>
    </svg>
  );
  if(first?.kind==='caddy' && !first.alternative)return (
    <svg {...props} data-container="caddy" fill={colour??'none'} stroke={colour?undefined:'currentColor'} strokeWidth={2}>
      <path d="M5 18v-4a15 11 0 0 1 30 0v4" fill="none" stroke="currentColor" strokeWidth="3"/>
      <path d="M3 17h34l-4 29H7z"/><rect x="1" y="13" width="38" height="6" rx="2" fill={first.lid?swatches[first.lid]:undefined}/>
      <path d="M4 19h32" stroke="#0004" strokeWidth="2"/>
    </svg>
  );
  if(!colour)return (
    <svg {...props} data-container="unspecified" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round">
      <rect x="3" y="8" width="34" height="35" rx="5"/>
      <path d="M4 18h32M12 4v8M28 4v8M12 30l5 5 11-11"/>
    </svg>
  );
  return <WheelieBin colour={colour} lidColour={first?.lid && swatches[first.lid]} size={size}/>;
}
