'use client';

import { useState } from 'react';
import type { BinAddress } from '@/lib/bins/types';

export default function CausewayPicker({choices, select}: {
  choices: BinAddress[];
  select: (option: BinAddress) => void;
}) {
  const [area, setArea] = useState('');
  const districts = [...new Set(choices.map(c => c.display.split(' · ')[0]))];
  return <div>
    <h2 className="k-section-title">{area ? 'Your usual collection day?' : 'Which collection area?'}</h2>
    <p>The council publishes black and blue bin weeks. Choose your former council area and usual weekday to work out the dates.</p>
    <div className="k-card k-addresses">
      {area ? choices.filter(c => c.display.startsWith(area+' · ')).map(c =>
        <button className="k-address" key={c.uprn} onClick={() => select(c)}>{c.display}</button>
      ) : districts.map(name =>
        <button className="k-address" key={name} onClick={() => setArea(name)}>{name}</button>
      )}
    </div>
    {area && <button className="k-link" onClick={() => setArea('')}>Change area</button>}
  </div>;
}
