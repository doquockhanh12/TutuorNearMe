import React from 'react';
import { LucianOrb } from './DayNightSwitch.jsx';

/** Vector twilight landscape synchronized with light/dark theme and shared Lucian #447 orb. */
export default function CinematicScene({ kind = 'home' }) {
  return (
    <div className={`nl-scene nl-scene--${kind}`} aria-hidden="true">
      <svg
        className="nl-scene__svg"
        viewBox="0 0 1600 850"
        preserveAspectRatio="xMidYMid slice"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <linearGradient id="nl-night-sky" x1="0" x2="0" y1="0" y2="1">
            <stop stopColor="#081526" />
            <stop offset=".44" stopColor="#163351" />
            <stop offset=".78" stopColor="#3A4967" />
            <stop offset="1" stopColor="#957275" />
          </linearGradient>
          <linearGradient id="nl-day-sky" x1="0" x2="0" y1="0" y2="1">
            <stop stopColor="#8EBDCE" />
            <stop offset=".48" stopColor="#B7D5D5" />
            <stop offset=".82" stopColor="#F5CBA9" />
            <stop offset="1" stopColor="#D99A81" />
          </linearGradient>
          <radialGradient id="nl-night-halo" cx="50%" cy="50%" r="50%">
            <stop stopColor="#F5A27B" stopOpacity=".56" />
            <stop offset=".25" stopColor="#CF7C7A" stopOpacity=".28" />
            <stop offset="1" stopColor="#EF8B73" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="nl-day-halo" cx="50%" cy="50%" r="50%">
            <stop stopColor="#FFF3CA" stopOpacity=".8" />
            <stop offset=".35" stopColor="#FFE1B9" stopOpacity=".36" />
            <stop offset="1" stopColor="#FFE4C8" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="nl-night-fog" x1="0" x2="0" y1="0" y2="1">
            <stop stopColor="#A86F85" stopOpacity=".0" />
            <stop offset="1" stopColor="#B18A99" stopOpacity=".36" />
          </linearGradient>
          <linearGradient id="nl-day-fog" x1="0" x2="0" y1="0" y2="1">
            <stop stopColor="#F7D9BF" stopOpacity="0" />
            <stop offset="1" stopColor="#E7C8B2" stopOpacity=".54" />
          </linearGradient>
          <filter id="nl-grain" x="0" y="0" width="100%" height="100%">
            <feTurbulence type="fractalNoise" baseFrequency=".34" numOctaves="3" seed="7" result="noise" />
            <feColorMatrix in="noise" type="saturate" values="0" />
            <feComponentTransfer>
              <feFuncA type="linear" slope=".14" />
            </feComponentTransfer>
          </filter>
        </defs>
        <g className="nl-scene__night">
          <path d="M0 0h1600v850H0z" fill="url(#nl-night-sky)" />
          <ellipse cx="810" cy="600" rx="580" ry="330" fill="url(#nl-night-halo)" />
          <g fill="#E4E6ED" opacity=".7">
            <circle cx="98" cy="116" r="1.1" />
            <circle cx="270" cy="87" r=".85" />
            <circle cx="430" cy="134" r="1.1" />
            <circle cx="715" cy="56" r=".8" />
            <circle cx="989" cy="140" r="1.2" />
            <circle cx="1150" cy="73" r="1.1" />
            <circle cx="1320" cy="143" r=".85" />
            <circle cx="1512" cy="100" r="1.2" />
            <circle cx="1392" cy="254" r=".7" />
            <circle cx="187" cy="310" r=".7" />
          </g>
          <path d="M0 612C150 552 227 546 346 585S532 594 684 554c161-43 249-1 381 25 157 31 314-29 535-77V850H0Z" fill="#31425B" />
          <path d="M0 661C198 581 306 614 482 645c197 35 282-67 437-52 202 19 335 85 681-8V850H0Z" fill="#26354B" />
          <path d="M0 714C216 665 356 705 506 721c158 16 287-76 478-61 206 15 371 66 616-27V850H0Z" fill="#18283A" />
          <path d="M0 643h1600v200H0z" fill="url(#nl-night-fog)" opacity=".45" />
        </g>
        <g className="nl-scene__day">
          <path d="M0 0h1600v850H0z" fill="url(#nl-day-sky)" />
          <ellipse cx="810" cy="590" rx="560" ry="340" fill="url(#nl-day-halo)" />
          <circle className="nl-scene__sun" cx="1240" cy="168" r="49" fill="#FFF3C4" opacity=".88" />
          <path d="M0 612C150 552 227 546 346 585S532 594 684 554c161-43 249-1 381 25 157 31 314-29 535-77V850H0Z" fill="#8DA1A3" />
          <path d="M0 661C198 581 306 614 482 645c197 35 282-67 437-52 202 19 335 85 681-8V850H0Z" fill="#687E87" />
          <path d="M0 714C216 665 356 705 506 721c158 16 287-76 478-61 206 15 371 66 616-27V850H0Z" fill="#364F60" />
          <path d="M0 650h1600v200H0z" fill="url(#nl-day-fog)" opacity=".43" />
        </g>
        <g className="nl-scene__foreground">
          <path d="M0 792C159 741 290 775 429 788c190 16 326-95 548-56 240 41 372 66 623-21V850H0Z" fill="#0D1A29" />
          <path d="M670 759c50-15 96-28 144-25l7 27z" fill="#14212D" />
          <g transform="translate(788 695)" fill="#101A26">
            <circle cx="0" cy="-27" r="6.8" />
            <path d="M-5 -19Q1-22 6-17l5 29-3 24H2l-2-20-5 20h-7l5-32-2-20Z" />
            <path d="M-7-10l-12 24 4 2L0 1M7-11l16 20-3 4-20-15" />
            <rect x="4" y="-13" width="15" height="17" rx="3" transform="rotate(-12 4 -13)" />
          </g>
          <path d="M0 826c95-8 163-21 229-8m111-6c95-19 152-1 213 6m486-12c139-25 212 6 280-1" stroke="#D2AC9E" strokeWidth="2" opacity=".12" strokeLinecap="round" />
        </g>
        <path d="M0 0h1600v850H0z" fill="#C6C3CE" opacity=".19" filter="url(#nl-grain)" />
      </svg>
      <LucianOrb className="nl-scene__moon" />
      <span className="nl-scene__vignette" />
      <span className="nl-scene__grain" />
    </div>
  );
}
