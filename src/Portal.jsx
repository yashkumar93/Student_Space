'use client';

import { Analytics } from '@vercel/analytics/react';
import { SoundEffects } from '@/components/ui/sound';
import { Toasts } from '@/components/ui/toast';
import App from './App';

export default function Portal() {
  return <>
    <SoundEffects><App /><Toasts /></SoundEffects>
    <Analytics />
  </>;
}
