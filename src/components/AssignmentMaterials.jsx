import React, { useState } from 'react';
import { Download, ExternalLink } from 'lucide-react';
import { assignmentRpc, validLink } from '../lib/assignments';

function PdfDownload({ item, token }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function download() {
    setBusy(true);
    setError('');
    try {
      const file = await assignmentRpc('read_assignment_pdf', token, { id: item.id });
      const bytes = Uint8Array.from(atob(file.content), ch => ch.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = file.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (err) {
      setError(err.message || 'The PDF could not be downloaded.');
    } finally {
      setBusy(false);
    }
  }
  return <>
    <button className="assignment-material" type="button" onClick={download} disabled={busy}>
      <Download size={16} />{busy ? 'Downloading…' : item.name}
    </button>
    {error && <span role="alert">{error}</span>}
  </>;
}

export default function AssignmentMaterials({ items, fields, token }) {
  return <ul className="assignment-materials">{items.map((item, i) => item && (
    <li key={item.id || i}>
      {fields && <strong>{fields[i]?.label}</strong>}
      {item.kind === 'text' ? <p className="assignment-submitted-text">{item.text}</p> : item.kind === 'pdf' ? <PdfDownload item={item} token={token} /> :
        validLink(item.url) ? <a className="assignment-material" href={item.url} target="_blank" rel="noreferrer">
          <ExternalLink size={16} />{item.url}
        </a> : <span>Resource link unavailable</span>}
    </li>
  ))}</ul>;
}
