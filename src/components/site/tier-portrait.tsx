export function TierPortrait({name,size=80}:{name:string;size?:number}) {
 const position=name==='Кочевник'?'100%':name==='Исследователь'?'50%':'0%';
 return <span aria-hidden="true" className="tier-portrait" style={{width:size,height:size,backgroundPosition:`${position} center`}}/>;
}
