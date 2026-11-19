import React from 'react';
import { createRoot } from 'react-dom/client';
import CredentialPreview from '../src/components/CredentialPreview.jsx';

window.showCredentialPreview = bytes => {
  const blob = new Blob([new Uint8Array(bytes)], { type: 'application/pdf' });
  const root = createRoot(document.getElementById('test-root'));
  root.render(<CredentialPreview blob={blob} fileName="synthetic.pdf" onClose={() => root.unmount()} />);
};
