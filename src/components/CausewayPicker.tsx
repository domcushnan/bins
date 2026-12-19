'use client';

import WeekdayChoice from './WeekdayChoice';

import { useState } from 'react';
import type { BinAddress } from '@/lib/bins/types';

export default function CausewayPicker({choices, select}: {
  choices: BinAddress[];
  select: (option: BinAddress) => void;
}) {
  const suggested=choices.find(c=>c.suggestedDistrict)?.display.split(' · ')[0];
  const [area, setArea] = useState(suggested ?? '');
  const districts = [...new Set(choices.map(c => c.display.split(' · ')[0]))];
  return <div>
    <h2 className="k-section-title">{area ? 'Your usual collection day?' : 'Which collection area?'}</h2>
    {area && area===suggested
      ? <p><strong>{area}</strong> is suggested from your postcode’s former council district. Check the area and choose your usual weekday for black and blue bins. Your address has not been checked.</p>
      : <p>The council publishes black and blue bin weeks. Choose your former council area and usual weekday to work out the dates.</p>}
    {area && <button type="button" className="k-link" onClick={() => setArea('')}>Change area</button>}
    {area && choices.filter(c=>c.display.startsWith(area+' · ')).length<5 && <p>This timetable ends on 31 December 2027. If your weekday is missing, there are no more dates listed for it.</p>}
    <div className="k-card k-addresses">
      {area ? choices.filter(c => c.display.startsWith(area+' · ')).map(c =>
        <WeekdayChoice key={c.uprn} choice={c} label={c.display} select={select} />
      ) : districts.map(name =>
        <button className="k-address" key={name} onClick={() => setArea(name)}>{name}</button>
      )}
    </div>
  </div>;
}
