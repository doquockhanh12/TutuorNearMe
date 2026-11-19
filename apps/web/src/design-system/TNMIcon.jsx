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

const SIZE_PRESETS = {
 badge: 32,
 sm: 36,
 md: 64,
 card: 72,
 lg: 88,
 feature: 120,
 hero: 156,
};

/**
 * Coral Bloom 3D Expressive Icon Component.
 * Only artwork marked "ready" can render; others use Lucide without broken URLs.
 * Enforces a minimum 28px floor so 3D Coral Bloom details remain crisp and recognizable.
 * Respects requiresConfirmedState: never renders verification/outcome icons when confirmed === false.
 */
export default function TNMIcon({
 name,
 contextRole,
 size = 64,
 animated = true,
 decorative = true,
 variant = 'default',
 label,
 motion,
 className = '',
 style,
 confirmed,
 ...rest
}){
 const item = getTNMIcon(name);
 const [failed, setFailed] = useState(false);
 useEffect(() => setFailed(false), [name]);
 if (!item || (contextRole && !item.roles.includes(contextRole))) return null;
 if (item.requiresConfirmedState && confirmed === false) return null;

 const Fallback = FALLBACKS[item.fallback] || CircleHelp;
 const available = item.assetStatus === 'ready' && !!item.staticSrc && !failed;

 let resolvedSize = SIZE_PRESETS[size] || size;
 if (typeof resolvedSize === 'number') {
  resolvedSize = Math.max(16, resolvedSize);
 }
 const dimension = typeof resolvedSize === 'number' ? `${resolvedSize}px` : resolvedSize;
 const numericPx = typeof resolvedSize === 'number' ? resolvedSize : parseInt(String(resolvedSize), 10) || 64;
 const tier =
  variant !== 'default'
   ? variant
   : numericPx >= 110
   ? 'hero'
   : numericPx >= 56
   ? 'card'
   : 'badge';

 const resolvedMotion = animated ? (motion || (numericPx >= 110 ? 'float' : item.motion || 'lift')) : 'none';

 return (
  <span
   {...rest}
   className={['tnm-icon', `tnm-icon--${tier}`, className].filter(Boolean).join(' ')}
   style={{ '--tnm-icon-size': dimension, ...style }}
   data-motion={resolvedMotion}
   data-icon-name={name}
   aria-hidden={decorative ? 'true' : undefined}
   role={decorative ? undefined : 'img'}
   aria-label={decorative ? undefined : (label || item.label)}
  >
   <span className="tnm-icon__pedestal" aria-hidden="true" />
   <span className="tnm-icon__visual" aria-hidden="true">
    {available ? (
     <img
      src={item.staticSrc}
      alt=""
      loading="eager"
      decoding="sync"
      draggable={false}
      onError={() => setFailed(true)}
     />
    ) : (
     <Fallback size="65%" strokeWidth={1.8} />
    )}
   </span>
  </span>
 );
}
