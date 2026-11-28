export default function GiantToyGiftBox({ fundName = 'Quỹ Quyên Góp Trẻ Em Nghèo Học Tập' }) {
  return (
    <div className="chf-giftbox-wrap" data-testid="giant-toy-giftbox">
      <div className="chf-giftbox-canvas">
        <svg
          viewBox="0 0 720 470"
          className="chf-giftbox-svg"
          role="img"
          aria-label="Hộp quà khổng lồ mở nắp chứa đầy đồ chơi trẻ em: gấu bông, ô tô đỏ, tên lửa, khối gỗ ABC, vịt vàng, bóng cầu vồng, tàu hỏa gỗ, chong chóng, máy bay, bút sáp màu, robot, khủng long bông và đàn mộc cầm"
        >
          <defs>
            <radialGradient id="chfStageAura" cx="50%" cy="54%" r="50%">
              <stop offset="0%" stopColor="#fde68a" stopOpacity="0.62" />
              <stop offset="55%" stopColor="#fb7185" stopOpacity="0.18" />
              <stop offset="100%" stopColor="#fb7185" stopOpacity="0" />
            </radialGradient>
            <linearGradient id="chfBoxFront" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#f43f5e" />
              <stop offset="52%" stopColor="#e11d48" />
              <stop offset="100%" stopColor="#9f1239" />
            </linearGradient>
            <linearGradient id="chfBoxSide" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#be123c" />
              <stop offset="100%" stopColor="#881337" />
            </linearGradient>
            <linearGradient id="chfBoxInside" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#7f1d1d" />
              <stop offset="100%" stopColor="#450a0a" />
            </linearGradient>
            <linearGradient id="chfGoldRibbon" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#fef08a" />
              <stop offset="48%" stopColor="#f59e0b" />
              <stop offset="100%" stopColor="#d97706" />
            </linearGradient>
            <linearGradient id="chfLidGrad" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#fb7185" />
              <stop offset="50%" stopColor="#e11d48" />
              <stop offset="100%" stopColor="#be123c" />
            </linearGradient>
            <linearGradient id="chfRocketBody" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#f8fafc" />
              <stop offset="100%" stopColor="#cbd5e1" />
            </linearGradient>
            <filter id="chfSoftShadow" x="-15%" y="-15%" width="130%" height="130%">
              <feDropShadow dx="0" dy="8" stdDeviation="8" floodColor="#450a0a" floodOpacity="0.22" />
            </filter>
          </defs>

          {/* Soft ambient halo + floor grounding shadow */}
          <ellipse cx="360" cy="245" rx="310" ry="205" fill="url(#chfStageAura)" />
          <ellipse cx="360" cy="436" rx="228" ry="22" fill="#450a0a" opacity="0.22" />

          {/* Floating open lid with giant golden satin bow (positioned outer <g>, animated inner <g>) */}
          <g transform="translate(115, 18) rotate(-13 185 52)">
            <g className="chf-toy-lid">
              <path d="M168 38 C135 58, 126 76, 138 88 L166 56 Z" fill="#d97706" />
              <path d="M202 38 C236 58, 244 76, 232 88 L204 56 Z" fill="#d97706" />
              <path
                d="M174 36 C126 2, 92 24, 118 48 C132 60, 158 50, 174 42 Z"
                fill="url(#chfGoldRibbon)"
                stroke="#b45309"
                strokeWidth="2.2"
              />
              <path
                d="M196 36 C244 2, 278 24, 252 48 C238 60, 212 50, 196 42 Z"
                fill="url(#chfGoldRibbon)"
                stroke="#b45309"
                strokeWidth="2.2"
              />
              <rect
                x="22"
                y="40"
                width="326"
                height="44"
                rx="12"
                fill="url(#chfLidGrad)"
                stroke="#9f1239"
                strokeWidth="2.5"
                filter="url(#chfSoftShadow)"
              />
              <rect x="28" y="45" width="314" height="10" rx="5" fill="#fda4af" opacity="0.45" />
              <rect x="166" y="40" width="38" height="44" fill="url(#chfGoldRibbon)" />
              <ellipse
                cx="185"
                cy="38"
                rx="17"
                ry="13"
                fill="#fde047"
                stroke="#b45309"
                strokeWidth="2.5"
              />
            </g>
          </g>

          {/* Back interior rim of the giant gift box */}
          <path
            d="M136 226 L186 190 L534 190 L584 226 Z"
            fill="url(#chfBoxInside)"
            stroke="#9f1239"
            strokeWidth="3"
          />

          {/* ================= BACK ROW TOYS (Outer wrapper positions cleanly across rim!) ================= */}

          {/* 1. Pinwheel (Chong chóng cầu vồng) left */}
          <g transform="translate(174, 128)">
            <g className="chf-toy chf-toy--a">
              <rect x="33" y="40" width="6" height="92" rx="3" fill="#fde68a" />
              <g className="chf-pinwheel-blades">
                <path d="M36 36 L36 4 C54 4, 62 20, 36 36 Z" fill="#f43f5e" />
                <path d="M36 36 L68 36 C68 54, 52 62, 36 36 Z" fill="#3b82f6" />
                <path d="M36 36 L36 68 C18 68, 10 52, 36 36 Z" fill="#10b981" />
                <path d="M36 36 L4 36 C4 18, 20 10, 36 36 Z" fill="#facc15" />
              </g>
              <circle cx="36" cy="36" r="6" fill="#ffffff" stroke="#b45309" strokeWidth="2" />
            </g>
          </g>

          {/* 2. Space Rocket (Tên lửa mini) back-left center */}
          <g transform="translate(236, 106) rotate(-14 35 60)">
            <g className="chf-toy chf-toy--b">
              <path d="M18 82 L8 106 L28 96 Z" fill="#ef4444" />
              <path d="M52 82 L62 106 L42 96 Z" fill="#ef4444" />
              <path
                d="M35 8 C54 28, 56 64, 48 92 L22 92 C14 64, 16 28, 35 8 Z"
                fill="url(#chfRocketBody)"
                stroke="#64748b"
                strokeWidth="2.5"
              />
              <path d="M35 8 C44 18, 48 28, 49 36 L21 36 C22 28, 26 18, 35 8 Z" fill="#ef4444" />
              <circle cx="35" cy="56" r="12" fill="#38bdf8" stroke="#0284c7" strokeWidth="3" />
              <circle cx="32" cy="53" r="3.5" fill="#e0f2fe" />
            </g>
          </g>

          {/* 3. Large Teddy Bear (Gấu bông nâu) center back */}
          <g transform="translate(302, 102)">
            <g className="chf-toy chf-toy--c">
              <circle cx="24" cy="24" r="16" fill="#92400e" />
              <circle cx="24" cy="24" r="8" fill="#fde68a" />
              <circle cx="88" cy="24" r="16" fill="#92400e" />
              <circle cx="88" cy="24" r="8" fill="#fde68a" />
              <ellipse cx="14" cy="98" rx="14" ry="22" transform="rotate(-18 14 98)" fill="#b45309" />
              <ellipse cx="98" cy="98" rx="14" ry="22" transform="rotate(18 98 98)" fill="#b45309" />
              <ellipse cx="56" cy="108" rx="38" ry="40" fill="#b45309" />
              <ellipse cx="56" cy="112" rx="22" ry="25" fill="#fef3c7" />
              <circle cx="56" cy="48" r="36" fill="#b45309" />
              <ellipse cx="56" cy="57" rx="16" ry="13" fill="#fef3c7" />
              <circle cx="42" cy="41" r="4" fill="#1e293b" />
              <circle cx="70" cy="41" r="4" fill="#1e293b" />
              <circle cx="43.5" cy="39.5" r="1.4" fill="#ffffff" />
              <circle cx="71.5" cy="39.5" r="1.4" fill="#ffffff" />
              <ellipse cx="56" cy="52" rx="5.5" ry="4" fill="#451a03" />
              <path d="M50 61 Q56 67 62 61" fill="none" stroke="#451a03" strokeWidth="2.5" strokeLinecap="round" />
              <path d="M44 76 L56 82 L44 88 Z M68 76 L56 82 L68 88 Z" fill="#ef4444" />
              <circle cx="56" cy="82" r="4" fill="#fca5a5" />
            </g>
          </g>

          {/* 4. Mint-Teal Friendly Toy Robot center-right back */}
          <g transform="translate(414, 118) rotate(8 36 55)">
            <g className="chf-toy chf-toy--a">
              <line x1="36" y1="0" x2="36" y2="18" stroke="#64748b" strokeWidth="4" strokeLinecap="round" />
              <circle cx="36" cy="4" r="6" fill="#facc15" stroke="#ca8a04" strokeWidth="2" />
              <rect x="12" y="18" width="48" height="36" rx="10" fill="#14b8a6" stroke="#0f766e" strokeWidth="2.5" />
              <circle cx="26" cy="34" r="5" fill="#fef08a" />
              <circle cx="46" cy="34" r="5" fill="#fef08a" />
              <rect x="25" y="44" width="22" height="5" rx="2.5" fill="#0f766e" />
              <rect x="8" y="57" width="56" height="52" rx="10" fill="#2dd4bf" stroke="#0f766e" strokeWidth="2.5" />
              <rect x="20" y="68" width="32" height="22" rx="5" fill="#ecfeff" />
              <path d="M26 79 L32 84 L44 73" fill="none" stroke="#0d9488" strokeWidth="3" strokeLinecap="round" />
            </g>
          </g>

          {/* 5. Sky-blue Propeller Toy Airplane right back */}
          <g transform="translate(486, 134) rotate(12 42 36)">
            <g className="chf-toy chf-toy--b">
              <ellipse cx="44" cy="42" rx="34" ry="15" fill="#38bdf8" stroke="#0369a1" strokeWidth="2.5" />
              <path d="M30 28 L46 28 L56 42 L24 42 Z" fill="#bae6fd" stroke="#0369a1" strokeWidth="2" />
              <ellipse cx="42" cy="48" rx="18" ry="7" fill="#facc15" stroke="#b45309" strokeWidth="2" />
              <ellipse cx="78" cy="42" rx="5" ry="18" fill="#f8fafc" stroke="#0369a1" strokeWidth="2" />
              <circle cx="78" cy="42" r="4.5" fill="#ef4444" />
              <path d="M12 36 L4 20 L22 36 Z" fill="#0284c7" />
            </g>
          </g>

          {/* ================= FRONT & MID LAYER TOYS ================= */}

          {/* 6. Rainbow Xylophone left front */}
          <g transform="translate(152, 184) rotate(-14 45 30)">
            <g className="chf-toy chf-toy--b">
              <rect x="4" y="10" width="84" height="44" rx="8" fill="#d97706" stroke="#78350f" strokeWidth="2" />
              <rect x="10" y="14" width="11" height="36" rx="4" fill="#ef4444" />
              <rect x="24" y="15" width="11" height="34" rx="4" fill="#f97316" />
              <rect x="38" y="16" width="11" height="32" rx="4" fill="#facc15" />
              <rect x="52" y="17" width="11" height="30" rx="4" fill="#22c55e" />
              <rect x="66" y="18" width="11" height="28" rx="4" fill="#3b82f6" />
            </g>
          </g>

          {/* 7. Stacked Pastel Wooden Alphabet Blocks A - B - C */}
          <g transform="translate(216, 174)">
            <g className="chf-toy chf-toy--c">
              <rect x="0" y="28" width="34" height="34" rx="6" fill="#fde047" stroke="#b45309" strokeWidth="2.5" />
              <text x="17" y="51" textAnchor="middle" fontWeight="800" fontSize="18" fill="#78350f">A</text>
              <rect x="36" y="28" width="34" height="34" rx="6" fill="#60a5fa" stroke="#1d4ed8" strokeWidth="2.5" />
              <text x="53" y="51" textAnchor="middle" fontWeight="800" fontSize="18" fill="#ffffff">B</text>
              <rect x="18" y="-4" width="34" height="34" rx="6" fill="#fb7185" stroke="#be123c" strokeWidth="2.5" />
              <text x="35" y="19" textAnchor="middle" fontWeight="800" fontSize="18" fill="#ffffff">C</text>
            </g>
          </g>

          {/* 8. Striped Rainbow Play Ball */}
          <g transform="translate(284, 178)">
            <g className="chf-toy chf-toy--a">
              <circle cx="28" cy="28" r="27" fill="#fef08a" stroke="#ca8a04" strokeWidth="2.5" />
              <path d="M28 1 C14 14, 14 42, 28 55" fill="#ef4444" opacity="0.88" />
              <path d="M28 1 C42 14, 42 42, 28 55" fill="#3b82f6" opacity="0.88" />
              <circle cx="28" cy="28" r="7" fill="#ffffff" />
            </g>
          </g>

          {/* 9. Wooden Toy Train Locomotive */}
          <g transform="translate(340, 176)">
            <g className="chf-toy chf-toy--b">
              <rect x="12" y="8" width="28" height="38" rx="5" fill="#ef4444" stroke="#991b1b" strokeWidth="2" />
              <rect x="18" y="14" width="16" height="14" rx="3" fill="#fef08a" />
              <rect x="38" y="20" width="38" height="26" rx="5" fill="#2563eb" stroke="#1e40af" strokeWidth="2" />
              <rect x="58" y="8" width="12" height="14" rx="3" fill="#facc15" stroke="#b45309" strokeWidth="2" />
              <circle cx="24" cy="48" r="8" fill="#1e293b" stroke="#facc15" strokeWidth="2.5" />
              <circle cx="48" cy="48" r="8" fill="#1e293b" stroke="#facc15" strokeWidth="2.5" />
              <circle cx="68" cy="48" r="8" fill="#1e293b" stroke="#facc15" strokeWidth="2.5" />
            </g>
          </g>

          {/* 10. Yellow Rubber Ducky */}
          <g transform="translate(418, 180)">
            <g className="chf-toy chf-toy--c">
              <ellipse cx="26" cy="36" rx="22" ry="16" fill="#facc15" stroke="#b45309" strokeWidth="2" />
              <circle cx="34" cy="18" r="14" fill="#facc15" stroke="#b45309" strokeWidth="2" />
              <path d="M46 16 L58 20 L46 24 Z" fill="#f97316" />
              <circle cx="38" cy="15" r="2.6" fill="#1e293b" />
              <path d="M12 34 Q22 26 30 36" fill="#fde047" stroke="#ca8a04" strokeWidth="2" />
            </g>
          </g>

          {/* 11. Cute Green Plush Dino */}
          <g transform="translate(468, 168)">
            <g className="chf-toy chf-toy--a">
              <ellipse cx="26" cy="38" rx="18" ry="20" fill="#22c55e" stroke="#15803d" strokeWidth="2" />
              <circle cx="32" cy="18" r="14" fill="#4ade80" stroke="#15803d" strokeWidth="2" />
              <circle cx="36" cy="15" r="2.5" fill="#1e293b" />
              <path d="M16 14 L10 18 L15 24 L9 28 L14 34" fill="#fde047" />
            </g>
          </g>

          {/* 12. Classic Red Toy Car right */}
          <g transform="translate(494, 194) rotate(8 34 20)">
            <g className="chf-toy chf-toy--b">
              <path d="M12 18 L22 4 L48 4 L58 18 Z" fill="#60a5fa" stroke="#1d4ed8" strokeWidth="2" />
              <rect x="4" y="16" width="62" height="22" rx="8" fill="#ef4444" stroke="#991b1b" strokeWidth="2.2" />
              <circle cx="18" cy="38" r="8" fill="#1e293b" stroke="#e2e8f0" strokeWidth="2.5" />
              <circle cx="52" cy="38" r="8" fill="#1e293b" stroke="#e2e8f0" strokeWidth="2.5" />
              <circle cx="62" cy="24" r="3.5" fill="#fef08a" />
            </g>
          </g>

          {/* 13. Coloring Crayons & Study Notebook */}
          <g transform="translate(222, 196) rotate(-10 24 20)">
            <g className="chf-toy chf-toy--c">
              <rect x="0" y="6" width="10" height="38" rx="2" fill="#f97316" />
              <polygon points="0,6 5,-3 10,6" fill="#fed7aa" />
              <rect x="13" y="2" width="10" height="42" rx="2" fill="#a855f7" />
              <polygon points="13,2 18,-7 23,2" fill="#e9d5ff" />
              <rect x="26" y="8" width="28" height="36" rx="4" fill="#fef9c3" stroke="#ca8a04" strokeWidth="2" />
              <line x1="32" y1="18" x2="48" y2="18" stroke="#94a3b8" strokeWidth="2" />
              <line x1="32" y1="25" x2="48" y2="25" stroke="#94a3b8" strokeWidth="2" />
            </g>
          </g>

          {/* ================= FRONT BODY OF GIANT GIFT BOX ================= */}
          <g filter="url(#chfSoftShadow)">
            <polygon
              points="136,226 172,226 172,422 146,412"
              fill="url(#chfBoxSide)"
              stroke="#881337"
              strokeWidth="2.5"
            />
            <polygon
              points="584,226 548,226 548,422 574,412"
              fill="url(#chfBoxSide)"
              stroke="#881337"
              strokeWidth="2.5"
            />
            <rect
              x="162"
              y="224"
              width="396"
              height="208"
              rx="18"
              fill="url(#chfBoxFront)"
              stroke="#9f1239"
              strokeWidth="3"
            />
            <rect
              x="146"
              y="218"
              width="428"
              height="26"
              rx="10"
              fill="#fb7185"
              stroke="#9f1239"
              strokeWidth="2.5"
            />
            <rect x="162" y="308" width="396" height="34" fill="url(#chfGoldRibbon)" opacity="0.96" />
            <rect x="336" y="218" width="48" height="214" fill="url(#chfGoldRibbon)" />
            <rect x="336" y="218" width="48" height="214" fill="none" stroke="#b45309" strokeWidth="2" />
            <circle
              cx="360"
              cy="325"
              r="34"
              fill="#fffbeb"
              stroke="#d97706"
              strokeWidth="4"
            />
            <path
              d="M360 342 C360 342 340 330 340 317 C340 310 346 305 352 305 C356 305 359 307 360 310 C361 307 364 305 368 305 C374 305 380 310 380 317 C380 330 360 342 360 342 Z"
              fill="#e11d48"
            />
          </g>

          {/* 14. Plush Yellow Stars + Festive Confetti Sparkles (positioned outer <g>, twinkle inner <g>) */}
          <g transform="translate(96, 178)">
            <g className="chf-sparkle chf-sparkle--1">
              <path d="M18 0 L23 12 L36 13 L26 21 L29 34 L18 27 L7 34 L10 21 L0 13 L13 12 Z" fill="#facc15" />
            </g>
          </g>
          <g transform="translate(588, 166)">
            <g className="chf-sparkle chf-sparkle--2">
              <path d="M16 0 L20 10 L32 12 L23 19 L26 30 L16 24 L6 30 L9 19 L0 12 L12 10 Z" fill="#fde047" />
            </g>
          </g>
          <circle className="chf-sparkle chf-sparkle--3" cx="552" cy="108" r="7" fill="#fb7185" />
          <circle className="chf-sparkle chf-sparkle--1" cx="152" cy="116" r="6" fill="#38bdf8" />
          <circle className="chf-sparkle chf-sparkle--2" cx="468" cy="76" r="5" fill="#fde047" />
          <circle className="chf-sparkle chf-sparkle--3" cx="256" cy="78" r="5.5" fill="#4ade80" />
        </svg>
      </div>
    </div>
  );
}
