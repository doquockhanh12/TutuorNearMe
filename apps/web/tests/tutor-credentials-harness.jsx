import React from 'react';
import { createRoot } from 'react-dom/client';
import Panel from '../src/features/tutor/TutorCredentialsPanel.jsx';
createRoot(document.getElementById('test-root')).render(React.createElement(Panel, { enabled: true }));
