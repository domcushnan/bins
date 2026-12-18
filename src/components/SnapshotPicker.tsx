'use client';

import { useState } from 'react';
import { snapshot, type Snapshot } from '@/lib/bins/snapshot';

export default function SnapshotPicker({ onOpen }: { onOpen: (data:Snapshot) => void }) {
  const [error, setError] = useState(false);
  return <details className="k-hint">
    <summary style={{ cursor:'pointer' }}>Open saved bin dates</summary>
    <p>Choose a .bins.json file from your household refresh. It stays in this tab.</p>
    <input aria-label="Saved bin dates" type="file" accept=".json" onChange={async e => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      setError(false);
      try {
        if (file.size > 2000000) throw new Error('File too large');
        onOpen(snapshot.parse(JSON.parse(await file.text())));
      } catch { setError(true); }
    }} />
    {error && <p role="alert">Choose a valid Bins household file under 2 MB.</p>}
  </details>;
}
