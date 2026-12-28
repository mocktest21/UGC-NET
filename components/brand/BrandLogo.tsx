type Props={tone?:"light"|"dark"|"white";size?:"nav"|"wide"|"footer"|"mini"|"symbol";compact?:boolean;responsiveCompact?:boolean};
export default function BrandLogo({tone="light",size="nav",compact=false,responsiveCompact=false}:Props){
 const file=compact?"buddy-symbol":tone==="white"?"logo-horizontal-mono-white":"logo-horizontal-"+tone;
 return <picture className={"mb-official-brand mb-official-brand-"+size+(compact?" mb-official-brand-symbol":"")+(responsiveCompact?" mb-official-brand-responsive":"")}>{responsiveCompact&&<source media="(max-width: 900px)" srcSet="/brand/buddy-symbol.svg"/>}<img src={"/brand/"+file+".svg"} width={compact?160:351} height={compact?120:90} alt="Mock Buddy" decoding="async"/></picture>;
}
