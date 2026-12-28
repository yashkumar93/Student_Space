import React from 'react';
import ReactDOM from 'react-dom/client';
import { Analytics } from '@vercel/analytics/react';
import { SoundEffects } from '@/components/ui/sound';
import { Toasts } from '@/components/ui/toast';
import App from './App.jsx';
import './index.css';
import './portal.css';
import './classroom.css';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <SoundEffects>
      <App />
      <Toasts />
    </SoundEffects>
    <Analytics />
  </React.StrictMode>
);
