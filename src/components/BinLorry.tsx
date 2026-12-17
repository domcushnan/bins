// A bin lorry that trundles along the kerb in the page hero. Decorative only.

export default function BinLorry() {
  return (
    <svg className="k-lorry" width="132" height="62" viewBox="0 0 132 62" aria-hidden>
      {/* Body */}
      <rect x="2" y="8" width="84" height="38" rx="5" fill="#E8E3D6" />
      <rect x="2" y="8" width="84" height="7" rx="3" fill="#CFC8B6" />
      <path d="M10 22h68M10 30h68M10 38h68" stroke="#D6D0C1" strokeWidth="2" />
      <rect x="0" y="20" width="6" height="22" rx="2" fill="#A39C8C" />
      {/* Hazard stripe */}
      <rect x="2" y="42" width="84" height="5" fill="#F2C14E" />
      {/* Cab */}
      <path d="M88 18h22c4 0 7 2 9 6l9 14v10H88z" fill="#F2C14E" />
      <path d="M93 22h16c2 0 3.5 1 4.5 3l6 10H93z" fill="#BFE3F2" />
      <rect x="88" y="42" width="40" height="6" fill="#D9A936" />
      {/* Beacon */}
      <rect className="k-lorry-beacon" x="100" y="13" width="6" height="5" rx="2" fill="#F28C28" />
      {/* Wheels */}
      <g className="k-lorry-wheel" style={{ transformOrigin: '22px 50px' }}>
        <circle cx="22" cy="50" r="9" fill="#262626" />
        <path d="M22 43v14M15 50h14" stroke="#8a8a8a" strokeWidth="2" />
      </g>
      <g className="k-lorry-wheel" style={{ transformOrigin: '66px 50px' }}>
        <circle cx="66" cy="50" r="9" fill="#262626" />
        <path d="M66 43v14M59 50h14" stroke="#8a8a8a" strokeWidth="2" />
      </g>
      <g className="k-lorry-wheel" style={{ transformOrigin: '110px 50px' }}>
        <circle cx="110" cy="50" r="9" fill="#262626" />
        <path d="M110 43v14M103 50h14" stroke="#8a8a8a" strokeWidth="2" />
      </g>
    </svg>
  );
}
