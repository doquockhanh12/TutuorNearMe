import { useEffect, useState } from 'react';
import {
 AlertTriangle,ArrowDownToLine,ArrowUpFromLine,Atom,Bell,BookOpen,
 BriefcaseBusiness,Calculator,CalendarDays,CircleCheck,CircleHelp,CircleX,
 ClipboardList,Code2,Crown,Dna,Dumbbell,FileText,FlaskConical,Handshake,
 Heart,Inbox,Languages,LayoutDashboard,MapPin,MessageCircle,Music2,
 Palette,RotateCcw,School,Search,SearchX,ShieldCheck,Siren,Target,UserRound,Users,Wallet
} from 'lucide-react';
import { getTNMIcon } from './iconRegistry.js';
import './iconAnimations.css';

// Explicit Lucide imports allow tree shaking.
const FALLBACKS={
 AlertTriangle,ArrowDownToLine,ArrowUpFromLine,Atom,Bell,BookOpen,
 BriefcaseBusiness,Calculator,CalendarDays,CircleCheck,CircleHelp,CircleX,
 ClipboardList,Code2,Crown,Dna,Dumbbell,FileText,FlaskConical,Handshake,
 Heart,Inbox,Languages,LayoutDashboard,MapPin,MessageCircle,Music2,
 Palette,RotateCcw,School,Search,SearchX,ShieldCheck,Siren,Target,UserRound,Users,Wallet
};

/**
 * Opt-in component. Does not affect any existing Learner/Tutor/Admin screen.
 * Only artwork marked "ready" can render; others use Lucide without broken URLs.
 * Pass decorative={false} for a meaningful icon; never use as the sole status cue.
 */
export default function TNMIcon({
 name,contextRole,size=64,animated=false,decorative=true,
 label,motion,className='',style,confirmed,...rest
}){
 const item=getTNMIcon(name);
 const [failed,setFailed]=useState(false);
 useEffect(()=>setFailed(false),[name]);
 if(!item || (contextRole && !item.roles.includes(contextRole)))return null;
 if(item.requiresConfirmedState && confirmed === false)return null;
 const Fallback=FALLBACKS[item.fallback]||CircleHelp;
 const available=item.assetStatus==='ready'&&!!item.staticSrc&&!failed;
 const dimension=typeof size==='number'?size+'px':size;
 return <span {...rest} className={['tnm-icon',className].filter(Boolean).join(' ')}
  style={{'--tnm-icon-size':dimension,...style}}
  data-motion={animated?(motion||item.motion):'none'}
  aria-hidden={decorative?'true':undefined}
  role={decorative?undefined:'img'}
  aria-label={decorative?undefined:(label||item.label)}>
  <span className="tnm-icon__visual" aria-hidden="true">
   {available?<img src={item.staticSrc} alt="" loading="lazy" decoding="async"
     onError={()=>setFailed(true)}/>:<Fallback size="65%" strokeWidth={1.8}/>}
  </span>
 </span>;
}
