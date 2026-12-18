import type { Detail } from '@/lib/bins/steps';

export default function CouncilDetail({ kind, council, postcode, onSubmit, onBack }: {
  kind: Detail; council: string; postcode: string;
  onSubmit: (value: string) => void; onBack: () => void;
}) {
  const label = { uprn: 'Unique Property Reference Number (UPRN)', street: 'Street name', house: 'House number or name' }[kind];
  return <div>
    <h2 className="k-section-title">{council}<small>{postcode}</small></h2>
    <form className="k-card k-search" onSubmit={e => {
      e.preventDefault();
      const value = String(new FormData(e.currentTarget).get('detail')).trim();
      if (value) onSubmit(value);
    }}>
      <label htmlFor="detail" className="k-label">{label}</label>
      <div className="k-search-row">
        <input className="k-input" id="detail" name="detail" required maxLength={kind === 'uprn' ? 12 : 70}
          inputMode={kind === 'uprn' ? 'numeric' : 'text'} pattern={kind === 'uprn' ? '[0-9]{1,12}' : '.*\\S.*'} />
        <button className="k-btn" type="submit">{kind === 'uprn' ? 'Continue' : 'Find matches'}</button>
      </div>
      {kind === 'uprn' && <p className="k-hint">This council needs your property number. <a href="https://www.findmyaddress.co.uk/" target="_blank" rel="noreferrer">Find your UPRN</a></p>}
    </form>
    <button className="k-link" onClick={onBack}>← Different postcode</button>
  </div>;
}
