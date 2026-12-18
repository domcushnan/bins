import type { BinAddress } from './types';

export type Detail = 'uprn' | 'street' | 'house';
export function nextStep(code: string, rows: BinAddress[]) {
  const choices = rows.filter(a => a.uprn?.trim() && a.display?.trim());
  if (choices.length) {
    const a = choices[0];
    if(code==='E07000202' && choices.length===1 && /^ip-[a-f0-9]{24}-all-[a-f0-9]{24}$/.test(a.uprn))
      return {kind:'direct',address:a} as const;
    const compact = (s: string) => s.replace(/\s/g, '').toUpperCase();
    if (choices.length === 1 && compact(a.display) === compact(a.postcode) &&
      compact(a.uprn) === compact(a.postcode)) {
      if (code === 'E06000045' || code === 'E08000017') return { kind: 'uprn' } as const;
      return { kind: 'direct', address: a } as const;
    }
    return { kind: 'choose', choices } as const;
  }
  // Legacy adapters return instructions as a single row with an empty ID.
  if (rows.length === 1 && !rows[0].uprn?.trim()) {
    if (code === 'E08000011' || code === 'E06000004') return { kind: 'unsupported' } as const;
    if (code === 'E06000053' || code === 'E07000069' || code === 'E09000033' || code === 'S12000036' || code === 'E08000013') return { kind: 'street' } as const;
    if (code === 'E06000003') return { kind: 'house' } as const;
    if (/enter your UPRN/i.test(rows[0].display)) return { kind: 'uprn' } as const;
  }
  return { kind: 'empty' } as const;
}
